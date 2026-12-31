# System Architecture: RefundGuard

This file owns the design. It names each component, the data it owns, and the reason for each choice.

- [prd.md](prd.md) is the live product spec, including the policy rules.
- [tech-spec.md](tech-spec.md) owns the schemas, the contracts, and the algorithms.
- [features.md](features.md) owns the feature checks. [delivery.md](delivery.md) owns the build order.

## 1. Summary

RefundGuard runs on Cloudflare. Every component is a Worker, a Durable Object, or a managed Cloudflare store.

- **API Worker.** It serves the sandbox and dispute routes, checks the sandbox token, and applies rate limits. It also serves `POST /mcp`, consumes the events queue, and runs the scheduled jobs. It serves no screens.
- **Web Worker.** It serves the console and the demo screens as static assets. The browser calls the API Worker from this origin. It holds no business rules and no data.
- **`DisputeRun` Durable Object.** One object per dispute. It owns the state machine, the step log, and the outbox for that dispute. It drives itself with alarms.
- **Commerce Worker.** The mock downstream system. It owns orders, shipments, risk profiles, the refund ledger, and the replacement records. Only a service binding reaches it.
- **Engine database.** One D1 database. It holds the sandboxes, the policy document, and the dispute index.
- **Events queue.** It carries state events from each `DisputeRun` to the dispute index.
- **AI Gateway.** Every model call goes through it.
- **`SpendGuard` Durable Object.** It enforces the shared daily demo budget and the run cap of each sandbox.

## 2. Design rules

These rules hold in every component.

- **The model proposes. Code decides.** The model can call read tools and propose a claim. It cannot call a mutating tool. It never supplies an amount or an idempotency key.
- **The form claim is stored before the box.** The visitor picks the item and the reason. A comment is optional. A later proposal must match the stored claim. When the comment names a different item or problem, the run reads the boxes, then hands off.
- **One owner per fact.** Each piece of data has one source of truth. Every other copy is a projection with a version.
- **Persist before acting.** The engine writes a step as started before it calls a tool. It writes the result before it plans the next step.
- **Side effects carry a key.** Every mutating call carries a deterministic idempotency key. The downstream store enforces it.
- **Fail toward a person.** A case that no rule covers goes to a person. A run never fails while a side effect is unknown.
- **No global hot spot in the run path.** No single object or row sits in the path of every run step.
- **The sandbox scopes everything.** Every key, every row, and every object name includes the tenant id. In version 1, every tenant is a sandbox.

## 3. Topology

```text
[ Demo visitor browser ]
      │ HTTPS
      ▼
┌──────── refund-guard-staging-web (Worker) ────────┐
│  static assets: order, dispute screens  │
└────────────────────────────────────────────────────┘
      │ fetch from the web origin, CORS
      │ Authorization: Bearer <sandbox token>
      ▼
┌──────────────────────── refund-guard-staging-api (Worker) ────────────────────────┐
│  sandbox token check, CORS, validation, rate limits, POST /mcp                    │
│  queue consumer: events → dispute index                                           │
│  cron: stuck-run sweeper, sandbox cleanup                                         │
└──────┬──────────────────────────┬───────────────────────────────┬─────────────────┘
       │ RPC getByName             │ SQL                            │ RPC
       ▼                          ▼                                ▼
┌────────────────────┐   ┌───────────────────────────────┐   ┌──────────────────────┐
│ DisputeRun DO      │   │ D1 refund-guard-staging-db     │   │ SpendGuard DO        │
│ one per dispute    │   │ tenant, dispute_index          │   │ one per sandbox      │
│ SQLite: run,       │   └───────────────────────────────┘   │ + one demo-global    │
│ step_logs, outbox  │                  ▲                     └──────────────────────┘
│ alarm-driven loop  │                  │ batched upserts
└──┬─────────┬───────┘                  │
   │         └── outbox ──> [ Queue refund-guard-staging-events ] ──> projector
   │
   ├── service binding RPC ──> ┌──────────────────────────────────────────────┐
   │                           │ refund-guard-staging-commerce (Worker)       │
   │                           │ D1 refund-guard-staging-commerce-db          │
   │                           │ orders, shipments, risk, refund_ledger,      │
   │                           │ replacement, idempotency_key, chaos_rule     │
   │                           └──────────────────────────────────────────────┘
   │
   └── HTTPS ──> [ AI Gateway refund-guard-staging-ai-gateway ] ──> model provider
```

The web app and the API are separate Workers on separate origins. The browser sends no cookie to the API. It sends the sandbox token as a bearer token.

## 4. Components

### 4.1 API Worker

- Hono mounts the routes. A controller parses the request and calls one use case. A use case decides, then calls a repository or a Durable Object.
- CORS allows `WEB_ORIGIN` only. A request from any other origin gets no CORS headers.
- Every route except `POST /api/v1/sandboxes` and `GET /health` needs `Authorization: Bearer <sandbox token>`. The token names the tenant. The Worker scopes every read and write to that tenant.
- The Worker holds no run state. It routes each dispute call to `DisputeRun` by name.

### 4.2 Web Worker

- `apps/web` is a React and Vite app. Static assets serve every screen. `notFoundHandling` is `single-page-application`. The Worker has no route of its own and no binding.
- On first load, the console asks the API for a sandbox and keeps the token in `localStorage`. Every tab and a reopened browser reuse the same sandbox until it expires. A colleague on another browser gets a separate sandbox.
- The screens reach the API through one HTTP client. In local work, fixtures stand in for the API. [tech-spec.md](tech-spec.md), section 2, gives the rules.

### 4.3 `DisputeRun` Durable Object

The object name is `{tenantId}:{disputeId}`. The same dispute always reaches the same object.

- **State.** The object stores its data in its own SQLite database. The tables are `run`, `step_logs`, and `outbox`. [tech-spec.md](tech-spec.md) gives the DDL.
- **Execution.** The alarm handler runs the agent loop. An RPC call never runs the loop inline. An RPC call changes state, then sets the alarm.
- **Serialization.** A Durable Object handles one event at a time for its storage. A resume, an alarm, and a status read cannot interleave inside one storage transaction.
- **Scheduling.** The object has one alarm. The alarm time is the earliest due item: the next loop pass, a retry, an outbox retry, or the purge deadline.

### 4.4 Commerce Worker

- The commerce Worker exports `CommerceService`, a `WorkerEntrypoint` class. The API Worker calls it through a service binding. It has no public route.
- It enforces idempotency on `executeRefund` and `createReplacement`. The key table and the ledger row commit in one D1 batch.
- It applies fault rules from `chaos_rule`. The demo needs them, so they stay on.

### 4.5 Engine database

- D1 database `refund-guard-staging-db`.
- `tenant` holds each sandbox and its expiry.
- `dispute_index` is a projection of each run. The queue consumer writes it. The orders screen and the stuck-run sweeper read it.
- The source of truth for one run is its `DisputeRun` object. `dispute_index` can lag by seconds.

### 4.6 Events queue

- `refund-guard-staging-events` carries state events from every `DisputeRun`. The consumer upserts `dispute_index` in one D1 batch per message batch.
- The queue has a dead-letter queue, `refund-guard-staging-events-dlq`, with no consumer. A message that runs out of retries stays there for the retention period. Read it in the dashboard.

### 4.7 Scheduled jobs

- **Stuck-run sweeper, every 5 minutes.** It reads `dispute_index` for `PENDING` or `RUNNING` rows with no change for 5 minutes. It calls `kick()` on each object. `kick()` sets the alarm when no alarm exists. The call is safe to repeat.
- **Sandbox cleanup, daily.** It deletes expired sandbox tenants, their index rows, and their commerce rows.

### 4.8 AI Gateway

- Gateway `refund-guard-staging-ai-gateway` forwards to OpenRouter. The model is `anthropic/claude-haiku-5.5`. The gateway logs every request and routes to a fallback model when the first model fails.
- The engine sends temperature 0 and a JSON schema for the output.
- `MODEL_MODE` selects `live` or `scripted`. The scripted planner is deterministic code with the same interface. It makes no network call. CI, runtime tests, and the demo budget fallback use it.

### 4.9 `SpendGuard` Durable Object

- The object of each sandbox counts its runs against the run cap.
- The `demo-global` object holds the shared daily model budget. `reserve()` checks it before a model call. `commit()` records the real cost after the call.
- A Durable Object gives a strict count. The rate-limit binding counts per Cloudflare location and is approximate, so it cannot enforce a budget.
- An evaluation sandbox skips both checks. The credit limit on the OpenRouter key limits its cost.

## 5. Data ownership and consistency

Each fact has one owner.

- Run status, the trace, and the pending action belong to `DisputeRun`.
- Orders, shipments, risk profiles, the ledger, replacements, and idempotency records belong to the commerce database.
- Sandboxes belong to the engine database.
- `dispute_index` is a projection. It belongs to the projector.

### 5.1 Transactional outbox

No transaction spans the object SQLite and D1. A state change and its event therefore commit together inside the object.

1. The object writes the new `run` row, the new `step_logs` rows, and the `outbox` rows in one SQLite transaction.
2. After the commit, the object sends each outbox row to the events queue.
3. A successful send deletes the outbox row.
4. A failed send leaves the row. The next alarm sends it again.

A crash between steps 1 and 3 causes a second send. The projector accepts a duplicate.

### 5.2 Version guard

Every state event carries the run `version`. The version increases by one on each change. The projector writes a row only when the event version is higher than the stored version. An old event or a duplicate event changes nothing. Events can arrive out of order.

### 5.3 Why a queue between the outbox and D1

The outbox table is required. The events queue is a choice.

- **Chosen: outbox → queue → projector → D1.** The projector writes up to 100 rows in one D1 batch. A slow D1 delays the orders list. It does not delay any run, because no alarm waits on D1.
- **Direct writes: outbox → D1.** The object writes its own version-guarded upsert and keeps the outbox row until the write succeeds. This removes the queue and the projector. D1 then takes one single write per state change, one query at a time. A slow D1 holds up alarm handlers.

Revisit this choice only when the orders list falls behind at real traffic and consumer tuning does not fix it.

## 6. Run execution model

### 6.1 One step

A step is one model turn plus at most one tool call. The step index starts at 0. A run allows 8 steps. The brief raised the limit from 6, because an order can ship in up to 3 boxes, and each box needs its own lookup.

```text
plan     model turn → validated output
record   step_logs: tool call "started" (input, idempotency key)     ← commit
act      call the tool
record   step_logs: result row that references the started row       ← commit
```

The step log is append-only. A result is a new row that points at its started row. No row changes after the insert.

### 6.2 What the agent decides

The visitor picks the item and the reason on the form. That pair is the claim.

- **It stores the form claim.** The checked item and the chosen reason are the claim. The optional comment cannot change them.
- **It follows each item to its box.** An order can ship in up to 3 boxes. The agent looks up each box that holds a disputed item. The number of lookups depends on the case.
- **It checks the comment.** After the box reads, when the comment names a different item or a different problem, the run hands off.

The agent never sets an amount, never calls a mutating tool, and never applies the policy.

### 6.3 After the agent answers

When the agent proposes items:

1. The engine checks that the order, the risk profile, and the box of every proposed item were read.
2. Code computes each item amount from the stored order.
3. The policy engine checks each item against the facts of its own box, then returns one decision for the dispute. The engine records a `policy` step.
4. `AUTO_DENY` completes the run with outcome `DENIED`.
5. `REQUIRE_APPROVAL` stores the pending action, including its idempotency key and step index. The run moves to `AWAITING_APPROVAL`.
6. `AUTO_APPROVE` executes the action through the record, act, record pattern above.

When the agent hands off, the policy does not run. The run moves to `AWAITING_APPROVAL` with the reason and the candidate lines, and no pending action.

An approval executes the stored pending action. The model does not plan again. The key stays the same. After a handoff, the person picks the lines, and code builds the refund from them.

### 6.4 Reviewer brief

When a run pauses, a second model call writes a short brief for the person: what the customer reported, what the records show, and a recommendation.

- Each sentence cites the steps that hold its facts.
- Code checks the citations before the brief is stored. Every cited step must exist and have succeeded. Every dollar amount and item name in a sentence must appear in the cited steps.
- A brief that fails the check is replaced with a plain template built from the same facts, marked as not grounded.
- The brief never changes the decision. A brief failure never fails the run.

### 6.5 Crash recovery

An alarm has at-least-once delivery. When the object stops mid-step, the alarm runs again.

- The loop reads the step log first.
- A started tool row with no result row is an open step. The engine repeats that exact call with the same input and the same key. It does not ask the model again.
- Completed steps rebuild the model context. No completed step runs again.

### 6.6 Retries

- A transient fault is a timeout, a `429`, or a `5xx`. The engine schedules the retry with an alarm. It does not sleep. The object stays free for other calls.
- The delay uses exponential backoff with full jitter. A tool gets 3 retries after the first attempt.
- The alarm handler catches every error and sets its own next alarm. The platform retries a failed alarm handler only 6 times, so the engine does not depend on that retry.

## 7. Idempotency in three layers

A double refund needs all three layers to fail at once.

1. **Step checkpoint.** The engine records the key before the call. Recovery repeats the open step with the same key. It never plans a second refund.
2. **Idempotency key.** The key is `{disputeId}:{actionType}:{stepIndex}`. The commerce store keeps the key, a hash of the request, and the response. The same key and the same request return the stored response. The same key and a different request return `IDEMPOTENCY_KEY_REUSED`.
3. **One action per dispute.** The ledger has a unique constraint on tenant and dispute. A second refund for the same dispute returns the first refund, even with a different key.

Layer 3 covers a weakness in the brief. The key holds the step index. A bug that replans a refund at a new step would produce a new key. The dispute constraint still blocks the second payout.

### 7.1 Check before a failure

A mutating call that exhausts its retries does not fail the run at once.

1. The engine asks the commerce service for the action by key.
2. A committed action completes the run.
3. A clear "not found" fails the run with `RETRIES_EXHAUSTED`.
4. When the commerce service does not answer, the run stays `RUNNING`. The engine checks again every 5 minutes and logs an error on each failed check.

## 8. Concurrency control

- Every resume call carries `expectedVersion`. The object compares it with the stored version inside the same transaction that changes the state.
- A second approval of the same version finds status `RUNNING`. It returns `409` with the current state.
- An approval and a reject on the same version cannot both apply. The second call finds a status that does not allow its move.
- The Durable Object replaces row locks such as `SELECT FOR UPDATE`. One object owns one dispute, so no lock crosses objects.

## 9. Failure model

- **Model timeout, `429`, or `5xx`.** Retry with backoff. After 3 retries, the run fails with `RETRIES_EXHAUSTED`. No side effect has occurred at this point.
- **Model output that fails the schema.** The engine records the error and sends a short repair message on the next turn. That turn counts as a step. Two invalid outputs in a row fail the run with `INVALID_MODEL_OUTPUT`.
- **Model output with a forbidden argument,** such as an order id that is not in the dispute. The engine records a contract error and returns it to the model as the tool result. The same forbidden call twice fails the run with `CONTRACT_VIOLATION`.
- **Handoff with a line id that is not on the order.** The engine records a contract error and returns it to the model. The same error twice fails the run with `CONTRACT_VIOLATION`.
- **Proposal that names a tracking id.** The engine records a contract error and returns it to the model. The engine does not rewrite the reply.
- **Complaint that names no item and no problem.** The claim read returns `no_claim`. A later proposal fails the guard. The planner hands the case to a person.
- **Read tool timeout or `5xx`.** Retry with backoff. After 3 retries, the run fails with `RETRIES_EXHAUSTED`.
- **Read tool response that fails the schema (schema drift).** The fault does not get better on retry. The run fails with `CONTRACT_VIOLATION`.
- **Mutating tool timeout or `5xx`.** Retry with the same key. After 3 retries, run the check in section 7.1.
- **Object stops mid-step.** The alarm runs again. Section 6.5 applies.
- **Alarm lost.** The sweeper calls `kick()`.
- **Queue send fails.** The outbox row stays. The next alarm sends it.
- **Projector fails.** The queue retries the batch. After the retry limit, the message goes to the dead-letter queue.
- **Step limit reached.** The run fails with `MAX_STEPS_EXCEEDED`.
- **Agent unsure which items the customer means.** The agent hands off. The run pauses for a person with the reason and the candidate lines.
- **Brief fails the grounding check, or its model call fails.** The run stores the template brief, marked as not grounded. The run continues.
- **Policy PDF omits a required sentence, or the model extraction disagrees with the scripted parse.** The sandbox policy stays `needs_review`. New disputes pause with `POLICY_UNCONFIRMED`. No default limit is used.
- **Demo model budget spent.** The run switches to the scripted planner and sets `budgetFallback`, so the console shows a banner that explains the switch.

## 10. Approval design

- The pending action is a complete command: the tool, the arguments, the amount, the currency, the idempotency key, and the step index.
- A handoff pauses with no pending action. The person rejects, or picks the lines to refund and approves. Code builds the refund from those lines, with a new key. The ledger rules still apply.
- The reviewer brief (section 6.4) sits at the top of a paused dispute.
- A paused run has no timeout. It waits for a decision. When the sandbox expires, the run purges itself like any other run.
- An approval records a `decision` step. In the same transaction, it records the pending action as a started tool step. The next alarm executes that step.
- The visitor files the complaint and reviews it in one web app. After submit they stay on the dispute screen. A paused run reveals the review on that screen. The orders list is the way back to a paused run, and it reads `dispute_index`. A paused run appears there within seconds. No notification is sent.

## 11. Model integration

- The model receives the dispute input, the policy summary, the tool schemas, and compact summaries of earlier steps.
- Each turn, the model gives one of three answers: a lookup, a proposal of the stored claim, or a handoff to a person. The prompt states that a handoff is correct when the comment fights the claim.
- The customer message sits inside a delimited data block. The system prompt states that text inside that block is data.
- A tool result in the context keeps only the fields the plan needs. The engine trims each result to `TOOL_RESULT_MAX_CHARS`. Context stays small across 8 steps.
- An error goes back to the model as a short code and message. A raw stack trace never enters the context.
- The engine records input tokens, output tokens, and cost on each model step.

## 12. Sandboxes

- A sandbox is a tenant with an expiry time, 24 hours after creation. Its commerce rows come from the seed fixture.
- A visitor gets a sandbox after the Turnstile check. The evaluation job gets one with `EVAL_TOKEN` (section 4.9).
- Creation also renders the policy PDF, extracts it, and stores the result on the sandbox. A run copies that policy at the start.
- A reset creates a new sandbox and a new token. The old sandbox expires on schedule. A reset never deletes data from many objects in one request.
- Each `DisputeRun` sets its purge deadline to the sandbox expiry. At that time it deletes its own storage.

## 13. Security

- **Sandbox token.** The API signs it with HMAC. The console sends it as a bearer token. The token scopes every call to one sandbox. A request for a dispute in another sandbox returns `404`.
- **Why a bearer token and not a cookie.** The web app and the API have different hostnames. Browsers block third-party cookies, especially in private windows, and many reviewers open a demo in a private window. A bearer token works there. The browser sends no cookie, so a cross-site request carries no credential.
- **Turnstile.** It protects sandbox creation from bots.
- **MCP.** `POST /mcp` accepts `Authorization: Bearer` with `MCP_TOKEN` or `MCP_PUBLIC_TOKEN`. A wrong token returns 401. When both values are empty, `/mcp` returns 401 and the website stays up. `MCP_PUBLIC_TOKEN` allows 30 tool calls an hour. `tools/list` and `initialize` do not count. `MCP_TOKEN` does not use that cap. The README prints `MCP_PUBLIC_TOKEN`. Do not publish `MCP_TOKEN`. The tools call the same sandbox and dispute paths as the website. `start_sandbox` skips Turnstile because the MCP token already admits the caller.
- **Prompt injection.** The model has no tool that moves money. An injection can change the plan but not the decision.
- **Tool arguments.** The engine checks every argument against the dispute. The model cannot read another order or another user.
- **Secrets.** They live in Worker secrets. The repository and the build hold none. `MCP_PUBLIC_TOKEN` is a public text binding.
- **Logs.** They carry ids, codes, and timings. They never carry the customer message, a token, or a secret. Logs omit `MCP_TOKEN`.
- **Content Security Policy.** The web Worker sets a strict policy. `connect-src` allows the web origin and the API origin only.

## 14. Scalability

The unit of scale is one dispute. Each dispute has its own object and its own SQLite database. Cloudflare places no limit on the number of objects in a namespace. Many visitors at once means more objects, not a bigger object.

These limits come from the Cloudflare docs, read on 9 December 2026.

- One Durable Object has a soft limit of 1,000 requests per second. A `DisputeRun` gets a few requests per run.
- One D1 database runs one query at a time. The projector batches up to 100 rows per write, so the run path never waits on D1.
- One queue accepts 5,000 messages per second. A run sends about 8 events.
- The `demo-global` `SpendGuard` gets one call per model turn. Demo traffic stays far below its limit.
- The model provider rate limit is the real ceiling. The demo budget and the scripted fallback keep the demo up when traffic exceeds it.

## 15. Observability

- Workers Logs and Workers Traces are on for the API Worker and the commerce Worker.
- Every log line is JSON with `tenantId`, `disputeId`, `stepIndex`, and `seq`.
- The trace in each `DisputeRun` is the main debugging tool. The dispute screen shows it.
- AI Gateway logs every model call, with tokens and cost.

## 16. Environment

One environment, `staging`, hosts the public demo. The repo starts from the template at https://github.com/ese-erigha/cloudflare-app. A push to `develop` runs the check. A green check deploys the side that changed. The API side and the web side deploy separately, so a screen change does not redeploy the engine. [tech-spec.md](tech-spec.md), sections 11 and 14, give the resources and the workflows.

## 17. Decisions and alternatives

### 17.1 Orchestration: a Durable Object per dispute

- **Chosen: a custom state machine in a Durable Object.** The state machine, the step log, and the keys are visible tables. Single-thread execution removes the race on resume. Alarms give durable retries and the purge at sandbox expiry. Every part runs on Cloudflare.
- **Cloudflare Workflows.** Durable steps and `waitForEvent` fit the approval pause. The run state would live inside the Workflow engine, not in our tables. The brief asks for explicit state and explicit keys. The step log would duplicate the engine state.
- **Temporal.** Strong durable execution. It needs a cluster or a paid cloud outside Cloudflare, and a long-running worker.
- **LangGraph with a Postgres checkpointer.** It checkpoints agent graphs. It needs Postgres and a Python runtime. It does not enforce idempotency on side effects.

### 17.2 Run storage: object SQLite plus a D1 projection

- **Chosen.** Writes for one run stay inside its object. D1 receives small batched rows for the orders list.
- **D1 only.** One database would take every step write from every run. The single writer becomes the ceiling.

### 17.3 Mutating tools outside the model

- **Chosen.** The model proposes a claim. Code calls the mutating tool after the policy allows it.
- **The brief's design.** The model calls `execute_refund` with an amount. A guard then checks the call. The model would hold the amount and the timing of a side effect. A guard bug would move money.

### 17.4 Console refresh: polling

- **Chosen.** The dispute screen polls every 2 seconds while the run is active. A run has at most a few dozen steps.
- **WebSockets on the object.** Live updates without polling. More moving parts for a screen that one visitor reads.

### 17.5 Separate Workers for the web app and the API

- **Chosen.** Each deploys alone. A screen change does not redeploy the API. The web Worker has no binding to any data store.
- **One Worker for both.** One origin removes CORS. It couples the screen release to the engine release, and it gives the screen code a Worker with every data binding.

### 17.6 No notifications

- **Chosen.** The orders list shows paused disputes. Each pause still writes an event to the events queue through the outbox.
- **Webhooks.** A merchant system would need them. Version 1 has no merchant systems.

### 17.7 Policy document, read once

- **Chosen.** Sandbox creation renders a short policy PDF, reads that PDF back, and stores a structured policy with clause citations. `evaluatePolicy` reads that object. A reviewer can open the PDF page the decision cited.
- **Hybrid search over the policy.** Keyword search plus semantic search fits a large corpus. This policy is one short document, so the extractor reads the whole text. Search would add an embedding index and a second model path without a retrieval problem to solve.
- **A Python container for the PDF.** A container fits a large file or a scanned page. This PDF is generated with a text layer and is a few pages long. A Worker reads the text. No container runs in version 1.

## 18. Deferred designs

These items are out of version 1. Each note says how the item would attach without a change to the run engine.

- **Merchant tenants with API keys.** Add a tenant kind, an `api_client` table with SHA-256 key hashes, and a merchant intake route. `DisputeRun` already scopes by tenant.
- **Operator sign-in.** Put a path-based Cloudflare Access application on `/operator/*` and `/auth/token` of the web Worker. Cloudflare docs confirm that this works on a `workers.dev` hostname. `/auth/token` returns the Access JWT from the `Cf-Access-Jwt-Assertion` header, or from the `CF_Authorization` cookie, because the static assets router does not pass `ctx.access`. The console sends the JWT to the API as a bearer token. The API verifies the signature and the audience, and maps the email to a role.
- **Webhooks.** Add a notifications queue. The outbox already writes events in the same transaction as the state change.
- **Trace archive.** Write the trace to R2 before the purge.
- **Metrics and alerts.** Write Analytics Engine data points from the projector and the run loop. Alert on projection lag, the time from a state change to its index row.
- **Production environment.** Add a `production` mode to each `cloudflare.config.ts`, custom domains, and a tag-based deploy with a manual approval.
- **Load test.** Run it before any production launch.
- **Policy versions, after the core ships.** The version id is a hash of the PDF bytes, shown as a short label. A dispute stores that id and the extracted policy, and the policy link opens that exact file. A later edition does not change a dispute that already started. A library of editions, with effective dates, comes with clause search so an older order keeps the policy that was in force. Version 1 copies the one extracted policy onto the run and does not mint a version id.
- **Clause search, after the core ships.** A long policy pack can hold a base policy, a holiday addendum, a category rule, and a carrier agreement. Search then finds the clauses that apply to this order, this product, and this purchase date. Keyword search and semantic search both run, and extraction turns the retrieved clauses into the same policy object `evaluatePolicy` already reads. The refund decision stays in code. A scanned page is the point where a container replaces the Worker text reader. This work starts only after the version 1 release check passes. Version 1 reads one short document whole.
