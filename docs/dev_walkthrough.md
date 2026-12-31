# RefundGuard: how a case runs

This page expands section 4 of [user_walkthrough.md](user_walkthrough.md). It stays at one level: what starts, which model call does which job, where the policy lives, and how a rule wins. Names, tables, and schemas are in [tech-spec.md](tech-spec.md). What an orchestrator is, and how Anthropic's loop differs from a Cloudflare Durable Object, is in [orchestrator.md](orchestrator.md).

## The policy is ready before the complaint

Sandbox creation does this once, before any complaint.

1. Code renders the shop policy sentences into a short PDF.
2. Code reads the text layer of that PDF. The extractor is not given the original sentences. It only receives the text it read from the file.
3. A parser pulls out the dollar limit, the delivery window, the evidence rules, and the page of each clause.
4. The result is kept only when it matches the known demo policy. A missing or contradictory sentence is stored as `needs_review`, with no guessed number. Complaints in that sandbox wait for a person.

The PDF and the extracted policy sit in the engine database, one row per sandbox, in `policy_document`. A complaint copies that policy onto the case. Later edits to the file do not change a case that already started.

The demo parser is code, so tests do not need a model. A live model may propose the same fields. Its proposal is accepted only when it matches the code parser.

## What starts when the visitor clicks submit

The form sends the order id, the claimed items, the reasons, and the optional comment. The API accepts it and returns immediately. The decision is not made inside that request.

The API opens one coordinator for that complaint. The coordinator is a Durable Object named with the sandbox and the complaint id, so the same complaint always lands on the same object. It stores the complaint, copies the policy, marks the case `PENDING`, and sets an alarm for now.

The alarm runs the work. An alarm is retried if the object stops, which is why a crash does not lose the case. Each step is saved before the next one starts.

## Where a model is used

The model is `anthropic/claude-haiku-5.5` on OpenRouter. `AGENT_MODEL_ID` holds that slug. It is small, it follows a JSON schema, and it does not need to decide the refund. Every call goes through AI Gateway, then OpenRouter, at temperature 0 with thinking off. The gateway logs the calls and can switch to a fallback model if the first call fails.

The model is used in three places, and nowhere else.

- **The assistant, during the case.** Each turn receives one fixed LLM prompt plus the facts so far. It returns one of three answers: look something up, propose the items and the claim types, or hand the case to a person. This is the only open-ended reading. It understands "the blue mug arrived cracked." It does not set a price and it cannot call the refund. The example below shows that prompt.
- **The reviewer note, after a pause.** One extra call writes the short note. Each sentence must cite a step or a policy clause. Code checks those citations. A bad note is replaced by a plain summary built in code. This call does not count toward the step limit.
- **A live read of the policy PDF, at sandbox creation.** Optional. It proposes the same fields the code parser produces. It is kept only when the two agree.

Tests, and a demo that has spent the daily model budget, use a scripted planner. That planner is code with the same three answers. It makes no model call. The case page says so.

A case may take at most 8 assistant turns. That fits an order, up to three boxes, the customer check, and a final answer, with two turns left for a correction.

## How a turn stays safe

The coordinator checks every assistant answer before it acts.

- The answer must match the schema. A bad answer is sent back once, as a short error. A second bad answer fails the case.
- A lookup may name only this order, this customer, or a box that belongs to this order.
- A proposal may name only lines on this order, and only after those boxes and the customer have been read.
- A handoff needs the order read. It skips the rules. The visitor picks the lines.

The amount is `quantity × price` for the claimed lines, capped at what the order can still refund.

## How the rules match

`evaluatePolicy` is a pure function. It reads the copied policy, the claimed items, the box facts, and the trust rating. The first matching rule wins.

1. The order belongs to someone else. Deny.
2. Nothing is left to refund. Deny.
3. High risk, every box delivered past the policy window, no carrier exception. Deny.
4. High risk otherwise. Ask a person.
5. Not US dollars. Ask a person.
6. Over the policy limit, or medium risk. Ask a person.
7. Low risk, at or under the limit, and every item is backed by its own box. Refund or replace.
8. Anything else, including a mix of backed and unbacked items. Ask a person.

Evidence is per item. Lost is backed when that box is lost or the carrier logged an exception. Damaged is backed when that box has a damage report. Other is never backed.

The winning rule is stored on the case, with the clause ids it used. The case page can open the PDF on that page.

A handoff never reaches this function. The visitor's choice is the decision, and code still prices the lines they pick.

## Example: "mug is cracked"

The order is 100. It has one mug, $28, in box A. The carrier already reported damage. The customer is trusted. The copied policy says damaged items under $100 can be refunded.

The instructions below are the LLM prompt. Haiku is a black box, so this prompt is how the app tells it the job and the allowed answers. The same prompt goes to Haiku on every call. The object does not send a new prompt for each step. It adds the new facts under that prompt. The object still rejects an answer that does not match the required shape. A clear prompt makes a useful answer more likely. It does not guarantee one.

```text
You handle one refund complaint.
You may answer in only one of these ways:
- read the order
- read a box
- read the customer
- name the item and say lost, damaged, or other
- say you are not sure

Read the order first.
Then read the box for the item the customer named.
Then read the customer.
Then name the item.
Cracked means damaged.
Do not name a price.
```

1. The request arrives with order 100 and "mug is cracked." The API saves it and wakes the Durable Object for this complaint. The object copies the policy onto the case.
2. The object sends Haiku the instructions above, plus the complaint. Nothing has been read yet.
3. Haiku answers "read the order."
4. The object checks that the order is 100. It reads the order. The case now has "one mug, $28, box A."
5. The object calls Haiku again with the same instructions, the same complaint, and that new fact.
6. Haiku answers "read box A," because the order fact named box A.
7. The object reads box A. The case now also has "the carrier reported damage."
8. The object calls Haiku again with the same instructions, the complaint, and both facts.
9. Haiku answers "read the customer."
10. The object reads the customer. The case now also has "trusted."
11. The object calls Haiku again with the same instructions, the complaint, and all three facts.
12. Haiku answers "the mug is damaged." It does not name $28.
13. The object stops calling Haiku. That answer is a label, not another read.
14. The object uses the $28 from the order. It checks the policy. The customer is trusted, the box confirms the damage, and $28 is under $100. Rule 7 wins. The object refunds $28.
15. The case page shows those steps, then the refund. Approve and Reject stay hidden. The note writer does not run, because nobody has to decide.

## Example: the $450 lamp, and the note writer

This case pauses, so the object calls Haiku a second time with a different prompt. The model is still `anthropic/claude-haiku-5.5`. The two calls do not share a conversation. The note writer cannot ask for a read, and it cannot change the refund.

The order is 200. The lamp is $450. The box is marked lost. The customer is trusted. The policy limit is $100.

The assistant runs first, with the same prompt as the mug case. It reads the order, the box, and the customer, then answers "the lamp is lost." The object stops that loop.

The object checks the policy. $450 is over $100, so the case pauses. Only then does the object call the note writer, once, with this prompt and only the finished facts:

```text
The case is paused. Write a short note for the reviewer.
Use only the facts below.
Point each sentence at the fact it came from.
Do not look anything up.
Do not change the refund.

Facts:
- lamp, $450, box marked lost
- customer trusted
- policy limit $100
```

Haiku returns: "The lamp cost $450 and the box is marked lost. That is over the $100 limit. A person should decide."

The object checks that $450 and $100 appear in the facts. They do, so the note stays. The case page shows the complaint and the shipping note, then the note, then Approve and Reject.

If the note mentions a fact that is not in the list, the object throws the note away and shows a plain summary instead. The pause and the $450 refund amount do not change.
