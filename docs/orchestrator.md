# What an orchestrator is

This page explains the agent loop, who controls it, and which part comes from Anthropic and which part comes from Cloudflare. The "mug is cracked" run is in [dev_walkthrough.md](dev_walkthrough.md).

## The loop

An orchestrator is ordinary code wrapped around a model. The model does not run the app. The code calls the model, checks the answer, does the work, and calls the model again.

One turn looks like this.

1. The code sends a prompt. The prompt has the job, the allowed answers, and the facts so far.
2. The model returns one answer, such as "read the order" or "the mug is damaged."
3. The code accepts that answer only if it has the required shape. A bad answer is sent back once. A second bad answer stops the case.
4. If the answer is a read, the code does the read and writes the result into the case.
5. The code calls the model again with the same prompt and the new fact.

The loop stops when the answer is a label, such as "the mug is damaged," or when the model says it is not sure. The code then applies the policy. The model does not pick the rule and does not send the refund.

The code is in control. The model only answers the question it is asked.

## What Anthropic means

Anthropic calls this loop a harness. It is one model, one conversation, and tools the harness runs. The harness also sets the limits: how many turns, how much the calls may cost, and which answers are allowed to change anything.

Anthropic does not require a Durable Object. The same loop can run in a Python program or on a server. The model only sees the prompt and returns text. It does not know what program is calling it.

A subagent, in Anthropic's terms, is a second model call with its own prompt and its own notes. It is worth adding when the work needs different instructions, must not see the whole conversation, or can run beside other work. It is not worth adding when one short loop can do the job.

RefundGuard has one subagent. After a case pauses, the harness calls Haiku once more with a different prompt and only the finished facts. That call writes the reviewer note. It cannot read an order, and it cannot change the refund. The main loop and this note call both use `anthropic/claude-haiku-5.5`.

## What Cloudflare adds

The harness in this app lives inside a `DisputeRun` Durable Object. A Durable Object is a Cloudflare feature: one private place, with its own small database, for one name. Each complaint gets its own object. The class is written once. The objects do not share their notes.

Cloudflare gives the harness three things a plain function does not.

- **The work outlives the web request.** The API returns as soon as the complaint is saved. An alarm wakes the object and runs the loop.
- **A crash can resume.** Each step is saved in the object's database before the next model call. If the object stops, the alarm runs again from the last saved step.
- **One complaint cannot do two things at once.** A second click on Approve waits until the first click has finished, so the refund cannot be sent twice.

`SpendGuard` is a different Durable Object class. It counts the model budget. It is not the orchestrator.

The model call leaves Cloudflare through AI Gateway and then OpenRouter. The gateway logs the call. OpenRouter hosts Haiku. Neither of those is the orchestrator.

## How the pieces sit together

```text
Visitor submits the complaint
        |
        v
API Worker, returns immediately
        |
        v
DisputeRun Durable Object     <-- the orchestrator, Cloudflare
        |
        |  same prompt, plus the facts so far
        v
Haiku                         <-- the model, Anthropic, via OpenRouter
        |
        |  "read the order" or "the mug is damaged"
        v
Durable Object checks the answer, runs the read, saves it
        |
        +--> ask Haiku again, or stop and apply the policy
        |
        +--> if the case pauses, one extra Haiku call writes the note
```
