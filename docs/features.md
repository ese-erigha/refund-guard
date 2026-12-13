# Features: RefundGuard

This file lists each feature, its phase, and the checks that prove it. Each check becomes at least one test. A feature is done when its checks pass on staging.

- [prd.md](prd.md) owns the behavior and the policy rules.
- [architecture.md](architecture.md) owns the design.
- [tech-spec.md](tech-spec.md) owns the schemas, the contracts, and the algorithms.
- [delivery.md](delivery.md) owns the build order. It says which stage ships each feature.

## 1. Phase 1: Contracts and policy

- **F-1: Closed sets and constants.** `packages/domain` holds every set and constant in [tech-spec.md](tech-spec.md), section 3.
  - Check: a test rejects a string that is not a member of each set.
  - Check: no app source file contains a closed-set member as a string literal. A lint rule enforces it.
- **F-2: Policy engine.** `evaluatePolicy` follows the eight ordered rules, with evidence checked per item. The dollar limit, the delivery window, and the evidence rules come from the extracted policy, not from a hardcoded decision.
  - Check: one test per rule passes.
  - Check: $100.00 with evidence and `LOW` risk returns `AUTO_APPROVE`. $100.01 returns `REQUIRE_APPROVAL`.
  - Check: a `HIGH` risk claim delivered 14 days ago is not stale. 14 days plus 1 ms is stale.
  - Check: a case with no evidence returns `REQUIRE_APPROVAL`, never `AUTO_APPROVE`.
  - Check: two items, each with evidence from its own box, return `AUTO_APPROVE` when the total is $100.00 or less.
  - Check: two items where only one box backs its claim return `REQUIRE_APPROVAL` with reason `NO_EVIDENCE`.
- **F-3: Tool contracts.** Zod schemas for the dispute input, the model output, the brief, and each tool result.
  - Check: the model output schema has no amount field and no key field.
  - Check: a proposal with no items, or the same line twice, fails the schema or the guard.
  - Check: each result schema rejects a missing field and an extra closed-set value.
- **F-4: Policy PDF.** Sandbox creation renders the policy prose into a one-document PDF and stores the bytes.
  - Check: the PDF has a text layer. The prose sentences are present in that text.
  - Check: `GET /api/v1/policy` returns the document for the caller's sandbox only.
- **F-5: Policy extraction.** The extractor accepts PDF bytes only. It returns the structured policy and the clause each field came from.
  - Check: the scripted extractor, given the PDF bytes, returns the demo limit, the demo window, and the evidence rules.
  - Check: a PDF that omits the dollar limit returns `needs_review` and no guessed limit.
  - Check: the live extractor output is accepted only when it matches the scripted result. A mismatch leaves the policy in `needs_review`.
- **F-6: Clause citations.** A policy step and a reviewer brief name the clause id and the PDF page for each threshold they use.
  - Check: an automatic approval cites the limit clause and the evidence clause.
  - Check: a citation whose page does not contain the clause text is rejected.
- **F-7: Mock commerce service.** The commerce Worker serves orders, shipments, risk profiles, and 20 seeded scenarios through `CommerceService`.
  - Check: the seed covers normal, boundary ($100.00 and $100.01), high value ($450.00), fraud (`HIGH` risk, stale delivery), and malformed scenarios.
  - Check: the seed also covers an order with two items in two boxes and mixed claim types, and an order with two lines that fit one vague description.
  - Check: every line names its box. No order has more than 3 boxes.
  - Check: `seedSandbox` writes the 20 scenarios under one tenant id. `deleteTenant` removes them.
  - Check: the Worker has no public route.
- **F-8: Idempotent mutations.** `executeRefund` and `createReplacement` follow the algorithm in [tech-spec.md](tech-spec.md), section 5.5.
  - Check: the same key and the same request return the first receipt with `replayed` set to `true`.
  - Check: the same key and a different amount return `IDEMPOTENCY_KEY_REUSED`.
  - Check: two keys for one dispute leave one ledger row.
  - Check: a refund over the refundable balance returns `NOT_REFUNDABLE`.

## 2. Phase 2: Run engine

- **F-9: Sandboxes and the token.** `POST /api/v1/sandboxes` with `X-Eval-Token` creates and seeds a sandbox. Every other route needs the sandbox token. CORS allows the web origin only.
  - Check: a new sandbox holds the 20 scenarios and a confirmed policy document.
  - Check: a token for one sandbox gets `404` on a dispute of another sandbox.
  - Check: an expired or forged token returns `401`.
  - Check: a preflight from the web origin gets CORS headers without `Access-Control-Allow-Credentials`. Another origin gets none.
- **F-10: Dispute creation.** `POST /api/v1/disputes` and `POST /api/v1/scenarios/:scenarioId/runs`.
  - Check: a valid dispute returns `202` before the first model call.
  - Check: a repeat with the same body returns `200`. A repeat with a different body returns `409`.
  - Check: a message over 4,000 characters returns `400`.
- **F-11: Run state machine.** `DisputeRun` stores the run and allows only the moves in [prd.md](prd.md), section 3.
  - Check: every allowed move succeeds. Every other move throws.
  - Check: each move increases `version` by one.
- **F-12: Bounded agent loop with the scripted planner.** The alarm handler runs the loop. The scripted planner drives it first.
  - Check: the same input gives the same trace on every run.
  - Check: a scripted run on a one-box order reaches `COMPLETED` with three reads, one policy step, and one refund.
  - Check: a planner that never proposes fails with `MAX_STEPS_EXCEEDED` after 8 model steps.
  - Check: a planner that asks for another order records `CONTRACT_VIOLATION` and reads nothing.
- **F-13: Claims about several items in several boxes.** The agent proposes one entry per item, and reads the box of each one.
  - Check: a scripted run on a two-box order reads both boxes before it proposes.
  - Check: a proposal for a line whose box was not read records `CONTRACT_VIOLATION`.
  - Check: a lookup of a box that is not on the order records `CONTRACT_VIOLATION`.
  - Check: the policy step shows each item with the facts of its own box.
- **F-14: Step checkpoints.** The step log is append-only, and each result row points at its started row.
  - Check: the code has no `UPDATE` or `DELETE` on `step_logs`.
  - Check: `GET /api/v1/disputes/:id` returns the steps in order.
- **F-15: Outbox and dispute list.** State events reach `dispute_index` through the events queue. `GET /api/v1/disputes` reads it.
  - Check: a run that completes shows `COMPLETED` in the list.
  - Check: version 5 after version 7 leaves version 7.
  - Check: a failed queue send goes out on the next alarm.
- **F-16: Live model client.** The model client calls the provider through AI Gateway with the output schema.
  - Check: the AI Gateway log shows the call with temperature 0.
  - Check: an invalid output records an `error` step. Two in a row fail the run with `INVALID_MODEL_OUTPUT`.
  - Check: each model step records tokens, cost, and latency.

## 3. Phase 3: Idempotency and faults

- **F-17: Retry with backoff.** Transient tool and model faults retry through alarms, with full jitter, at most 3 times.
  - Check: two timeouts, then success, complete the run with three attempts in the trace.
  - Check: four `500` errors on a read fail the run with `RETRIES_EXHAUSTED` and no ledger row.
- **F-18: Fault injection.** `chaos_rule` drives `timeout`, `error_500`, `error_429`, and `schema_drift`. A run option drives `crashAfterCommit`.
  - Check: `schema_drift` on a read fails the run with `CONTRACT_VIOLATION`.
- **F-19: Crash recovery.** An open step runs again with the same input and key. The model is not asked again.
  - Check: a crash right after `executeRefund` commits ends with one ledger row and outcome `REFUNDED`.
  - Check: the trace shows the repeated call with `replayed` set to `true`.
- **F-20: Ledger check before a failure.** A mutating call that runs out of retries checks the ledger by key.
  - Check: a committed refund completes the run.
  - Check: an unreachable commerce service keeps the run `RUNNING` and logs an error on each check.

## 4. Phase 4: Approval and console

- **F-21: Approval gate.** `REQUIRE_APPROVAL` stores a complete pending action and pauses the run.
  - Check: a $450.00 claim moves to `AWAITING_APPROVAL` with reason `AMOUNT_OVER_LIMIT`, and the ledger has no row.
  - Check: the pending action shows the amount, the lines, and the idempotency key.
- **F-22: Resume.** `POST /api/v1/disputes/:id/resume` with `expectedVersion`.
  - Check: approve executes the stored action with the stored key. The model makes no new call.
  - Check: reject completes with `REJECTED_BY_OPERATOR` and no ledger row.
  - Check: two approvals at the same version give one `200`, one `409`, and one ledger row.
  - Check: a paused run stays `AWAITING_APPROVAL` with no alarm until a decision arrives.
  - Check: an approval after a reject returns `409`, and the outcome stays `REJECTED_BY_OPERATOR`.
  - Check: `lineIds` on a run with a pending action returns `400`.
- **F-23: Handoff when the agent is unsure.** The agent answers `request_human` with a reason and candidate lines. A person picks the lines.
  - Check: "the cup broke" on an order with two cups pauses with reason `AGENT_REQUESTED_HUMAN`, both cups as candidates, and no pending action.
  - Check: the policy does not run on a handoff.
  - Check: an approve after a handoff without `lineIds` returns `400`.
  - Check: an approve with `lineIds` refunds the sum of those lines, capped at the refundable balance, and the ledger holds one row.
- **F-24: Reviewer brief.** A paused run gets a brief whose sentences cite their steps. Code checks the citations.
  - Check: a brief that cites a step that does not exist, or a failed step, is replaced with the template, marked as not grounded.
  - Check: a brief that states a dollar amount absent from its cited steps is replaced with the template.
  - Check: a failed brief call stores the template and the run stays `AWAITING_APPROVAL`.
  - Check: the brief call does not count toward `MAX_STEPS`.
  - Check: a scripted run stores the template brief.
  - Check: a brief that states the dollar limit cites the limit clause and its page.
- **F-25: Console.** `apps/web` is the only demo site. It serves the order page, the dispute screen, the queue, the brief, the approve and reject controls, and the handoff line picker.
  - Check: submit leaves the visitor on the dispute screen.
  - Check: while the run is working, Approve and Reject are hidden.
  - Check: when the run pauses, the same screen shows "Approve or reject this complaint." and the decision controls, without a navigation change.
  - Check: a completed refund or a denial hides those controls.
  - Check: the queue lists `AWAITING_APPROVAL` disputes, oldest first, and opening a row shows that dispute already in the review.
  - Check: the dispute screen refreshes every 2 seconds while the run is active and stops when it is terminal.
  - Check: the dispute screen shows each matched item with its claim type, amount, and box status.
  - Check: each brief sentence links to its cited steps. A template brief shows the "plain summary" label.
  - Check: after a handoff, the candidate lines start checked, and **Approve selected** stays disabled with no line checked.
  - Check: a reject without a reason stays disabled.
  - Check: a custom dispute that asks for $5,000 on a $42.00 line produces a $42.00 refund.
  - Check: Vite dev runs every screen from fixtures, with no call to staging.

## 5. Phase 5: Public demo

- **F-26: Public sandbox start and reset.** Turnstile on sandbox creation, the token in `localStorage`, and reset.
  - Check: a second tab, and the same browser after a restart, show the same sandbox.
  - Check: an expired stored token, or a `401` from the API, deletes the token and creates a new sandbox without an error screen.
  - Check: reset returns a new sandbox and replaces the stored token.
  - Check: 30 sandbox starts from one IP in one minute all return `201`.
  - Check: the demo works in a private browser window, which blocks third-party cookies.
- **F-27: Scenario launcher.** One button per preset scenario, with optional faults.
  - Check: the four headline scenarios end as expected: auto-approve, pause and resume, auto-deny, and crash recovery with one ledger row.
  - Check: the two-item scenario pauses with a brief, and the vague-description scenario hands off.
- **F-28: Abuse and cost guards.** Rate-limit bindings for bursts and `SpendGuard` for strict counts.
  - Check: a burst of 100 launches in one minute from one sandbox receives `429` responses. The binding is approximate, so the check does not assert the exact launch that fails.
  - Check: run 51 in one sandbox returns `429`. `SpendGuard` is strict, so this check asserts the exact run.
  - Check: with the demo budget spent, a new run uses the scripted planner, makes no model call, and has `budgetFallback: true`.
  - Check: the dispute screen shows the budget banner for that run. A live run shows no banner.
- **F-29: Sandbox cleanup.** Each `DisputeRun` purges at the sandbox expiry. The daily job deletes expired sandbox rows.
  - Check: with a short test expiry, the object storage is empty after the deadline.
  - Check: the daily job deletes expired rows in both databases.

## 6. Phase 6: Evaluation

- **F-30: Golden disputes and the evaluation command.** `apps/evals/disputes.jsonl` holds 30 disputes, written before the prompt is tuned.
  - Check: the set includes boundary, high-value, fraud, malformed, fault, and prompt-injection lines.
  - Check: the set includes multi-item, multi-box, and ambiguous lines, each with `expected.items` or `expected.handoff`.
  - Check: `pnpm --filter evals eval` prints every metric in [prd.md](prd.md), section 8, and follows the gate in [tech-spec.md](tech-spec.md), section 13.1.
  - Check: the evaluation sandbox uses the live model even when the demo budget is spent.
- **F-31: CI gate and nightly evaluation.** The runtime tests run the 30 disputes in scripted mode on every pull request. The nightly job runs the live model against staging.
  - Check: a policy change that breaks one golden line fails CI.
  - Check: the nightly job exits non-zero when compliance is below 1.0 or when a duplicate side effect exists.
  - Check: `AGENT_MODEL_ID` is `anthropic/claude-haiku-5.5`. The evaluation report records how that model scored.
