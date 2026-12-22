# Product Requirement Document: RefundGuard

This file is the live product spec. It says what the product does and why.

- [architecture.md](architecture.md) owns the design.
- [tech-spec.md](tech-spec.md) owns the schemas, the contracts, and the algorithms.
- [features.md](features.md) owns the feature list and the checks.
- [delivery.md](delivery.md) owns the build order. Stage 3 copies the template at https://github.com/ese-erigha/cloudflare-app.
- [delivery-web.md](delivery-web.md) owns the screen build. It starts after stage 3 creates `apps/web`.
- [user_walkthrough.md](user_walkthrough.md) follows one demo visit, including what the app does at each step.
- [dev_walkthrough.md](dev_walkthrough.md) expands the case itself: what starts, where the model is used, and how a rule wins.
- [orchestrator.md](orchestrator.md) explains the agent loop, and which part is Anthropic and which part is Cloudflare.

## 1. Summary

Repository description: "Deterministic state-machine workflow engine for e-commerce refund disputes, with bounded tool execution, step-level checkpoints, idempotent refunds, and human approval gates."

RefundGuard resolves e-commerce order disputes with a bounded agent and a deterministic state machine. A customer writes a complaint in plain words. The agent matches the complaint to the right items on the order, follows each item to the box it shipped in, and reads the customer risk profile. Fixed policy rules then decide the result. A low-risk claim of $100 or less with matching delivery records gets an automatic refund or replacement. A larger or riskier claim stops and waits for a person, with a short brief that the agent writes. A claim that the rules deny closes with no side effect. When the agent cannot tell which items the customer means, it hands the case to a person instead of guessing.

RefundGuard is a workflow engine, not a chat bot and not a storefront. A language model understands the complaint and plans the lookups. Code makes every decision that moves money.

The product is a public demo of agent orchestration. A visitor opens one URL, gets a private sandbox, launches preset scenarios, and watches each run step by step.

### 1.1 Problem

Support teams resolve refund disputes by hand. Automation brings two failures that cost real money.

- A double refund. A retry, a timeout, or a worker restart sends the same refund twice.
- A wrong approval. An agent approves a high-value or high-risk claim that a person must check.

RefundGuard shows how an engine prevents both, and keeps a full trace of each decision.

### 1.2 Goals

- **Zero duplicate side effects.** One dispute causes at most one refund and at most one replacement. Retries, timeouts, crashes, and double clicks do not change that count.
- **Full policy compliance.** Every run follows the decision rules in section 2. The evaluation suite measures 100% compliance on the $100 boundary.
- **Safe autonomy.** The model never moves money. Code computes the amount and calls the mutating tool only after the policy allows it.
- **A full trace.** Every model turn, tool call, policy check, and approval decision is a stored step.
- **A zero-setup demo.** A visitor needs no install, no account, and no JSON.

### 1.3 Users

- **Demo visitor.** A recruiter, a hiring manager, or an engineer. The visitor gets a private sandbox with seeded data. Inside that sandbox, the visitor launches scenarios and approves or rejects paused disputes.
- **Maintainer.** Runs the evaluation suite and reads the results.

### 1.4 Assumptions

- Every tenant is a sandbox. A sandbox lives for 24 hours.
- One commerce backend: the mock commerce service. It holds seeded orders, shipments, risk profiles, and a refund ledger.
- Policy amounts use USD. A dispute in another currency always goes to a person.
- One dispute covers one order. The customer may dispute some lines or the whole order.
- An order ships in 1 to 3 boxes. Each order line ships in one box.
- Each sandbox has one policy document. The demo document is the same prose for every sandbox. A later merchant can supply a different document through the same extraction.

### 1.5 Out of scope

These items will not be built.

- A storefront, a cart, a product catalog, or a checkout flow.
- A search across a corpus of documents during a dispute. The agent reads the dispute and the tool results. The refund rules come from one policy document, read once when the sandbox is created.
- A reply to the customer.
- Card data. A refund references an order.
- A real payment processor or carrier integration.
- Webhooks and notifications. The console queue shows paused disputes.

### 1.6 Deferred

Production features, such as merchant API keys, operator sign-in, and a production environment, are possible later. Policy version ids and clause search across a long policy pack are also later, and they start only after this core is delivered. Version 1 does not build them. [architecture.md](architecture.md), section 18, lists each one and how it would attach.

## 2. Policy

The policy engine is a pure function. It reads facts from the tools, the accepted claim from the model, and the thresholds from the extracted policy. It returns one decision and the reasons. The model does not take part in the decision.

### 2.0 Policy document

The rules start as sentences in a short PDF, not as numbers in the decision code.

1. Sandbox creation renders those sentences into a PDF with a text layer and stores the file.
2. An extractor reads the PDF bytes and proposes the limit, the delivery window, the evidence rules, and the clause and page for each one.
3. The proposal is accepted only when it matches the known demo policy. A missing or contradictory sentence leaves the policy as `needs_review`. The extractor does not guess a number. Disputes in that sandbox wait for a person, with reason `POLICY_UNCONFIRMED`.
4. A run copies the accepted policy at the start and finishes under that copy.

The demo document sets a $100.00 limit and a 14-day window. Those numbers are facts in the document. The decision code reads them from the extracted policy.

### 2.1 Inputs

- **Items.** The order lines in the claim, one entry per line. The model matches them from the customer message. Each line must exist on the order.
- **Claim type, per item.** `LOST`, `DAMAGED`, or `OTHER`. One complaint can hold different types for different items. A closed set validates each one.
- **Remedy.** `REFUND` or `REPLACEMENT`, for the whole dispute. The model reads it from the message. The default is `REFUND`.
- **Amount.** Code computes each item amount from the stored order line. The dispute amount is the sum, capped at the refundable balance of the order. No amount comes from the model or from the customer message.
- **Risk tier.** `LOW`, `MEDIUM`, or `HIGH`, from the risk profile.
- **Evidence, per item.** From the record of the box that the item shipped in.
  - A `LOST` item has evidence when its box status is `lost`, or when the carrier logged an exception on its box.
  - A `DAMAGED` item has evidence when its box has a damage report.
  - An `OTHER` item never has evidence.
- **Days since delivery, per item.** From the delivery time of its box. A box with no delivery has no value here.

### 2.2 Decision rules

The engine checks the rules in this order. The first rule that matches decides.

1. The order does not belong to the user in the dispute. The decision is `AUTO_DENY` with reason `ORDER_USER_MISMATCH`.
2. The order has no refundable balance. The decision is `AUTO_DENY` with reason `NOTHING_REFUNDABLE`.
3. The risk tier is `HIGH`, every item box was delivered more than 14 days ago, and the carrier logged no exception on any of those boxes. The decision is `AUTO_DENY` with reason `HIGH_RISK_STALE_CLAIM`.
4. The risk tier is `HIGH`. The decision is `REQUIRE_APPROVAL` with reason `HIGH_RISK`.
5. The currency is not USD. The decision is `REQUIRE_APPROVAL` with reason `UNSUPPORTED_CURRENCY`.
6. The amount is more than $100.00, or the risk tier is `MEDIUM`. The decision is `REQUIRE_APPROVAL` with reason `AMOUNT_OVER_LIMIT` or `MEDIUM_RISK`, or both.
7. Every item has evidence, the risk tier is `LOW`, and the amount is $100.00 or less. The decision is `AUTO_APPROVE` with reason `EVIDENCE_AND_LOW_RISK`.
8. Every other case, including a dispute where only some items have evidence. The decision is `REQUIRE_APPROVAL` with reason `NO_EVIDENCE`.

Rules 1, 2, 5, and 8 close gaps in the original brief. Rule 8 sends a case that no rule covers to a person. The engine never approves by default.

When the agent hands the case off, the policy does not run. The decision is `REQUIRE_APPROVAL` with reason `AGENT_REQUESTED_HUMAN`, and a person picks the items.

The boundary is inclusive. An amount of exactly $100.00 can auto-approve. An amount of $100.01 needs a person.

Each run copies the extracted policy at its start and finishes under that copy. A version id for the PDF, and a library of older editions, come later. [architecture.md](architecture.md), section 18, describes them.

## 3. Run lifecycle

A run is one dispute moving through the engine. A run has one status at a time.

- `PENDING`. The dispute is stored. The engine has not started it.
- `RUNNING`. The agent reads data, or the engine executes an approved action.
- `AWAITING_APPROVAL`. A person must decide. The run holds one pending action, or a handoff note from the agent, and stops.
- `COMPLETED`. Terminal. The outcome is `REFUNDED`, `REPLACED`, `DENIED`, or `REJECTED_BY_OPERATOR`.
- `FAILED`. Terminal. The reason is `MAX_STEPS_EXCEEDED`, `RETRIES_EXHAUSTED`, `INVALID_MODEL_OUTPUT`, or `CONTRACT_VIOLATION`.

The allowed moves are fixed.

```text
PENDING ──────────> RUNNING
RUNNING ──────────> RUNNING | AWAITING_APPROVAL | COMPLETED | FAILED
AWAITING_APPROVAL ─> RUNNING   (approve)
AWAITING_APPROVAL ─> COMPLETED (reject)
COMPLETED, FAILED ─> none
```

A run never reports `FAILED` while the result of a refund or a replacement is unknown. The engine first checks the commerce ledger. A committed action completes the run.

## 4. User flows

[user_walkthrough.md](user_walkthrough.md) follows one demo visit from the first page through a refund, a pause, a denial, and a reset. Sections 2 and 3 above define the rules and the states behind that visit.

## 5. Screens

One web app serves the demo. The visitor files the complaint and reviews it. There is no second site for approval. The web app is separate from the API. It has no storefront screens.

- **Orders.** The order history. Each row shows the order, the date, the items, the total, and the delivery. Delivery is Delivered, On the way, Returned, or Partly delivered. A lost box and a damage report stay on the shipping note. The list does not mark the order lost or damaged. The visitor writes that in the complaint. A **Start over** button creates a fresh sandbox. Your old cases are gone. The short visit starts on this screen. Four links open a saved trace that is already finished: Refund, Pause, Denial, and Unclear cups. A fifth link opens two traces of the same complaint. The left trace is a recording in which the model was allowed to refund. The right trace is the governed run. The short visit takes 90 seconds or less after the sandbox opens. The visitor does not wait for the model.
- **Needs review.** The disputes in this sandbox that still need a person. A filter can show other statuses. Each row shows the dispute id, the amount, the risk tier, the policy reasons, and the time in the queue. Opening a row returns to that dispute, already on the review. The visitor does not need the queue to decide the case they just filed.
- **Dispute.** One dispute on one screen. Submit leaves the visitor here. The screen has two stages.
  - **Working**, while the status is `PENDING` or `RUNNING`. The trace grows. Approve and Reject stay hidden.
  - **Your decision**, when the status becomes `AWAITING_APPROVAL`. The same screen asks you to approve or reject the complaint. The brief and the decision controls appear after the complaint and the shipping note.
  - A status badge and the version.
  - The ordered trace. Each step shows the kind, the tool, the input, the output, the attempt count, the latency, and the token count.
  - The idempotency key of each mutating action, in the form `{disputeId}:{actionType}:{stepIndex}`.
  - The items the agent matched, each with its claim type, its amount, and its box status.
  - The policy decision and the reasons.
  - **Reviewer brief**, at the top when the status is `AWAITING_APPROVAL`. Each sentence links to the steps it came from. A brief that failed the grounding check shows a "plain summary" label.
  - The pending action, with **Approve** and **Reject**, when the status is `AWAITING_APPROVAL`. A reject asks for a reason.
  - After a handoff: the agent's reason, the order lines with checkboxes, the candidate lines checked, and **Approve selected** and **Reject**.
  - The trace refreshes every 2 seconds while the status is `PENDING` or `RUNNING`.
  - **Budget banner.** When the run uses the scripted planner because the demo budget is spent, the screen shows: "Live model budget reached for today. This run uses the scripted planner. The engine, policy, and ledger are the same."
- **Custom dispute.** A seeded order picker, a message box, and a start button.
- **Policy.** A link that opens the sandbox policy PDF on the clause that the current decision used.

## 6. User stories

### Epic 1: Start and watch

- **US-1.1:** As a demo visitor, I want a private sandbox with no sign-up.
  - Done when the first visit creates a sandbox with 20 scenarios.
- **US-1.2:** As a demo visitor, I want to launch a scenario with one click.
  - Done when the launch returns before the agent starts, and the dispute screen shows the steps as they happen.
- **US-1.3:** As a demo visitor, I want to keep my sandbox across tabs and later visits the same day.
  - Done when a second tab shows the same disputes as the first.
- **US-1.4:** As a demo visitor, I want a reset that restores the seeded data.
- **US-1.5:** As a recruiter in an office with colleagues, I want my demo to start even when colleagues start theirs at the same time.
  - Done when 30 sandboxes from one IP in one minute all start.

### Epic 2: Resolve within policy

- **US-2.1:** As a visitor, I want a valid low-risk claim of $100 or less resolved without a person.
  - Done when the run completes with `REFUNDED` or `REPLACED` and no decision step.
- **US-2.2:** As a visitor, I want a claim over $100 held for a person.
  - Done when a $100.01 claim moves to `AWAITING_APPROVAL`, and a $100.00 claim with evidence and `LOW` risk does not.
- **US-2.3:** As a visitor, I want a `MEDIUM` risk claim held for a person at any amount.
- **US-2.4:** As a visitor, I want a stale `HIGH` risk claim denied with no side effect.
  - Done when the ledger has no row for that dispute.
- **US-2.5:** As a visitor, I want the refund amount from the order data only.
  - Done when a customer message that asks for $5,000 on a $42.00 line produces a $42.00 refund.

### Epic 3: Understand messy complaints

- **US-3.1:** As a visitor, I want one complaint about two items to become two checked claims.
  - Done when "the blue mug arrived cracked and the lamp never came" produces a `DAMAGED` mug and a `LOST` lamp, and the agent reads both boxes.
- **US-3.2:** As a visitor, I want each item checked against its own box.
  - Done when a damaged mug in a box with a damage report, and a lost lamp in a box marked delivered, goes to a person with reason `NO_EVIDENCE`.
- **US-3.3:** As a visitor, I want the agent to hand off instead of guessing.
  - Done when "the cup broke" on an order with two cups pauses with a handoff reason and both cups as candidates, and no pending action.
- **US-3.4:** As a reviewer, I want a short brief I can trust.
  - Done when every brief sentence links to steps that hold its amounts and item names, and a brief that fails that check shows the plain summary instead.

### Epic 4: Never pay twice

- **US-4.1:** As a visitor, I want one refund per dispute after a crash.
  - Done when a crash right after the refund commits leaves one ledger row, and the run completes.
- **US-4.2:** As a visitor, I want one refund per dispute after a timeout on the refund call.
- **US-4.3:** As a visitor, I want a double click on **Approve** to apply once.
  - Done when two concurrent approvals produce one `200`, one `409`, and one ledger row.

### Epic 5: Review paused disputes

- **US-5.1:** As a visitor, I want the queue of paused disputes, oldest first.
- **US-5.2:** As a visitor, I want the full trace and the pending action before I decide.
- **US-5.3:** As a visitor, I want to approve and see the action execute.
- **US-5.4:** As a visitor, I want to reject with a reason and see no side effect.
- **US-5.5:** As a visitor, I want to resolve a handoff by picking the items to refund.
  - Done when the refund amount equals the sum of the picked lines, capped at the refundable balance.

### Epic 6: Cost and abuse

- **US-6.1:** As the maintainer, I want public traffic unable to exhaust the model budget.
  - Done when a sandbox over its limits receives `429`, and the demo switches to the scripted planner when the daily model budget runs out.
- **US-6.2:** As a visitor, I want to know why a run looks scripted.
  - Done when a run with `budgetFallback: true` shows the budget banner.

### Epic 7: Evaluation

- **US-7.1:** As the maintainer, I want the golden disputes written before the prompt is tuned.
- **US-7.2:** As the maintainer, I want one command that prints every metric in section 8 and fails on a policy miss or a duplicate side effect.

## 7. Non-functional requirements

### 7.1 Correctness

- Duplicate refunds or replacements: zero, under every fault in the chaos suite.
- Policy compliance: 100% on the evaluation set, including the $100.00 and $100.01 cases.
- The step limit holds. A run makes at most 8 model turns.
- A tool retry happens at most 3 times after the first attempt, with exponential backoff and jitter.

### 7.2 Performance targets

These are targets for the live demo. Workers traces measure them.

- Dispute creation: p95 under 300 ms at the Worker.
- Run start: the first step starts within 2 seconds of creation, p95.
- Automatic resolution: p95 under 30 seconds from creation to a terminal status. The model latency dominates this number.
- Queue freshness: a state change appears in the queue list within 10 seconds, p95. The dispute screen reads the run directly, so it is always current.

### 7.3 Isolation and security

- A sandbox cannot read or change data of another sandbox.
- Logs omit the customer message, tokens, and secrets.
- RefundGuard stores no card data.
- The trace is append-only.

### 7.4 Cost

- The demo has one shared daily model budget. Over that budget, sandboxes use the scripted planner. The scripted planner makes no model call.
- Each sandbox has a cap of 50 runs.
- The OpenRouter key, `OPENROUTER_API_KEY`, has a credit limit, set in the OpenRouter account.

### 7.5 Recovery

- A lost alarm cannot strand a run. A sweeper restarts runs that have not changed for 5 minutes.
- The engine database can restore to any point in the last 30 days with D1 Time Travel.

## 8. Success metrics

The evaluation suite prints these numbers. The README quotes them.

- Policy compliance rate. Target: 100%.
- Duplicate side effects. Target: 0.
- Schema validity rate of model outputs.
- Item-matching accuracy: proposals whose items and claim types exactly match the golden line.
- Handoff accuracy: ambiguous complaints handed off, and clear complaints not handed off.
- Brief grounding rate: briefs that pass the grounding check on the first try.
- Policy extraction agreement: extracted limits and windows that match the demo document. Target: 100% on the demo PDF. A `needs_review` result is a success when the PDF omits a required sentence.
- Retry recovery rate: runs with a transient fault that still reached the correct terminal status.
- Mean model turns per resolution.
- p50 and p95 time from creation to decision.
- Mean tokens and mean cost per dispute.

## 9. Milestones

[features.md](features.md) lists each feature and its check. Each phase ends when every check in that phase passes on staging.

1. **Phase 1: Contracts and policy.** The closed sets, the policy engine, the tool contracts, the policy PDF and its extraction, and the mock commerce service with 20 seeded scenarios.
2. **Phase 2: Run engine.** Sandboxes, dispute creation, the run state machine, the bounded agent loop with the scripted planner, claims about several items in several boxes, step checkpoints, the dispute list, and the live model client.
3. **Phase 3: Idempotency and faults.** Retries, fault injection, crash recovery, and the ledger check before a failure.
4. **Phase 4: Approval and console.** The approval gate, resume, the handoff, the reviewer brief, and the console screens.
5. **Phase 5: Public demo.** The bot check, the scenario launcher, reset, abuse and cost guards, the budget banner, and sandbox cleanup.
6. **Phase 6: Evaluation.** The golden set of 30 disputes, the evaluation command, and the CI gate.

## 10. Open decisions

- **The agent model.** `anthropic/claude-haiku-5.5` on OpenRouter, called through AI Gateway. The evaluation report checks this choice. A later report can replace the slug.
