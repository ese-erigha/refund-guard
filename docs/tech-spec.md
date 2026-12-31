# Tech Spec: RefundGuard

This file owns the implementation detail: the stack, the layout, the schemas, the contracts, the algorithms, the configuration, the tests, and the operations steps.

- [prd.md](prd.md) owns the behavior and the policy rules.
- [architecture.md](architecture.md) owns the design and the reasons.
- [features.md](features.md) owns the feature checks. [delivery.md](delivery.md) owns the build order.

When this file and the architecture disagree, fix one of them in the same pull request.

## 1. Stack and tooling

- **Language.** TypeScript in every package. One language keeps one toolchain.
- **Runtime.** Cloudflare Workers, Durable Objects with SQLite storage, D1, Queues, AI Gateway.
- **HTTP.** Hono.
- **Validation.** Zod 4.5 or later. Earlier Zod versions use much more memory per schema, and a Worker isolate has 128 MB.
- **D1 access.** Drizzle for the engine database and the commerce database. Raw `sql.exec` inside the Durable Object.
- **Screens.** React and Vite in `apps/web`, served by its own Worker as static assets. Vite dev answers `/api/v1` and `/mcp` from fixtures.
- **API.** `apps/api` is its own Worker. It serves no screens.
- **Workspace.** pnpm and Turborepo, copied from https://github.com/ese-erigha/cloudflare-app in stage 3 of [delivery.md](delivery.md). Never npm or yarn. Do not add a second workspace by hand.
- **Lint and types.** oxlint and `tsc --noEmit`.
- **Tests.** Vitest. Runtime tests use `@cloudflare/vitest-pool-workers`, so Durable Objects, D1, and queues run in `workerd`.
- **Deploy.** The `cf` CLI with one `cloudflare.config.ts` per Worker. Do not add a Wrangler configuration file.
- **Node.js.** 22.18 or later. `cf` needs it.

## 2. Repository layout

```text
refund-guard/
  apps/
    api/                          API Worker, no screens
      cloudflare.config.ts
      src/
        index.ts                  fetch, queue, scheduled handlers, exports
        app.ts                    Hono routes, CORS, no business rules
        domain/<group>/
          <group>.controller.ts
          usecases/<action>.usecase.ts
        dispute-run/              DisputeRun Durable Object
          dispute-run.ts
          run-loop.ts
          step-log.ts
          outbox.ts
          schema.ts               object SQLite migrations
        model/                    live client, scripted planner, prompt
        spend-guard.ts            SpendGuard Durable Object
        consumers/projector.ts    events queue → dispute_index
        auth/                     sandbox token, eval token, Turnstile
    web/                          web Worker: static assets only
      cloudflare.config.ts
      index.html
      fixtures/                   Vite dev answers /api/v1 from these
      src/
        screens/                  scenarios, queue, dispute, custom dispute
        trace/                    step list and step detail
        approval/                 pending action, approve, reject
        demo/                     sandbox start, reset, budget banner
        auth/sandbox-token.ts     localStorage read, write, expiry
        config/public-config.ts   API origin, Turnstile site key
        services/api/
          http-client.ts          the only file that calls fetch
          disputes.service.ts
          sandboxes.service.ts
    commerce/                     mock commerce Worker
      cloudflare.config.ts
      src/
        commerce-service.ts       WorkerEntrypoint
        repositories/
        chaos.ts
        seed/scenarios.ts         20 seeded scenarios
    evals/
      disputes.jsonl              32 golden disputes
      baseline.json
      src/run-eval.ts
  packages/
    domain/                       closed sets, constants, schemas, policy engine
    db/                           Drizzle tables and repositories for the engine database
  infra/
    migrations/engine/            SQL for the engine database refund-guard-staging-db
    migrations/commerce/          SQL for refund-guard-staging-commerce-db
  docs/
```

Rules for the layout:

- `app.ts` mounts routes and middleware. It holds no rules.
- A controller parses the request and calls one use case. A controller does not query a store.
- `packages/domain` owns every closed set and constant. An app imports the const object. An app never writes a member as a string literal.
- `packages/domain` has no runtime dependency on Cloudflare. The policy engine and the transition table are pure functions.
- `apps/web` calls `fetch` only in `src/services/api/http-client.ts`. It imports types and closed sets from `packages/domain`, never from `apps/api`.
- `apps/web` has no binding to D1, a queue, a Durable Object, or any other store.
- Vite dev keeps the fixture routes. The deployed app calls the API origin from the public config.

## 3. Closed sets and constants

`packages/domain` exports each set as a const object, and a type from that object. No TypeScript `enum`.

### 3.1 Closed sets

- `RUN_STATUS`: `PENDING`, `RUNNING`, `AWAITING_APPROVAL`, `COMPLETED`, `FAILED`.
- `OUTCOME`: `REFUNDED`, `REPLACED`, `DENIED`, `REJECTED_BY_OPERATOR`.
- `FAILURE_REASON`: `MAX_STEPS_EXCEEDED`, `RETRIES_EXHAUSTED`, `INVALID_MODEL_OUTPUT`, `CONTRACT_VIOLATION`.
- `CLAIM_TYPE`: `LOST`, `DAMAGED`, `OTHER`.
- `REMEDY`: `REFUND`, `REPLACEMENT`.
- `RISK_TIER`: `LOW`, `MEDIUM`, `HIGH`.
- `POLICY_DECISION`: `AUTO_APPROVE`, `REQUIRE_APPROVAL`, `AUTO_DENY`.
- `POLICY_REASON`: `ORDER_USER_MISMATCH`, `NOTHING_REFUNDABLE`, `HIGH_RISK_STALE_CLAIM`, `HIGH_RISK`, `UNSUPPORTED_CURRENCY`, `AMOUNT_OVER_LIMIT`, `MEDIUM_RISK`, `NO_EVIDENCE`, `EVIDENCE_AND_LOW_RISK`, `AGENT_REQUESTED_HUMAN`, `POLICY_UNCONFIRMED`.
- `RECOMMENDATION`: `approve`, `reject`, `unsure`.
- `READ_TOOL`: `get_order`, `get_shipment_tracking`, `get_user_risk_profile`.
- `CLAIM_READ`: `claim`, `no_claim`.
- `ACTION_TYPE`: `refund`, `replacement`.
- `MODEL_ANSWER`: `call_tool`, `propose_resolution`, `request_human`, `invalid`.
- `STEP_KIND`: `model`, `tool`, `policy`, `brief`, `decision`, `transition`, `error`.
- `STEP_STATUS`: `started`, `succeeded`, `failed`.
- `STEP_ACTOR`: `model`, `system`, `visitor`.
- `STEP_NAME`: `model`, `guard`, `crash`, `evaluate`, `handoff`, `template`, `policy`, `get_action_by_key`.
- `OPERATOR_DECISION`: `approve`, `reject`.
- `MODEL_MODE`: `live`, `scripted`.
- `TOOL_ERROR_CODE`: `TIMEOUT`, `UPSTREAM_ERROR`, `RATE_LIMITED`, `NOT_FOUND`, `IDEMPOTENCY_KEY_REUSED`, `NOT_REFUNDABLE`.
- `CHAOS_MODE`: `timeout`, `error_500`, `error_429`, `schema_drift`.
- `SHIPMENT_STATUS`: `in_transit`, `delivered`, `lost`, `returned`.
- `SHIPMENT_EVENT`: `scan`, `delay`, `exception`, `damage`, `delivered`.
- `POLICY_CLAUSE_ID`: `limit`, `window`, `evidence-lost`, `evidence-damaged`, `evidence-other`.
- `POLICY_STATUS`: `confirmed`, `needs_review`.
- `MESSAGE_ROLE`: `system`, `user`.
- `HTTP_METHOD`: `GET`, `HEAD`, `POST`, `OPTIONS`.
- `ERROR_CODE`: `not_found`, `unauthorized`, `rate_limited`, `bad_request`, `validation_error`, `VERSION_CONFLICT`, `NOT_AWAITING_APPROVAL`, `LINE_IDS`, `DISPUTE_ID_CONFLICT`, `conflict`, `policy`, `error`.

### 3.2 Constants

Money is an integer in minor units. USD cents for version 1. Never a float.

```ts
export const MAX_STEPS = 9                            // fits 1 order + 1 claim + 3 boxes + 1 risk + 1 answer, with 2 turns spare
export const DEMO_AUTO_APPROVE_MAX_MINOR = 10_000    // the value the demo PDF states
export const DEMO_STALE_DELIVERY_DAYS = 14            // the value the demo PDF states
export const POLICY_CURRENCY = 'USD'
export const TOOL_MAX_RETRIES = 3                     // after the first attempt
export const MODEL_MAX_RETRIES = 3
export const MAX_CONSECUTIVE_INVALID_OUTPUTS = 2
export const BACKOFF_BASE_MS = 500
export const BACKOFF_MAX_MS = 8_000
export const BACKOFF_MIN_MS = 100
export const TOOL_TIMEOUT_MS = 5_000
export const MODEL_TIMEOUT_MS = 30_000
export const MODEL_MAX_OUTPUT_TOKENS = 512
export const TOOL_RESULT_MAX_CHARS = 2_000
export const CUSTOMER_MESSAGE_MAX_CHARS = 4_000
export const DISPUTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
export const RECONCILE_INTERVAL_MS = 5 * 60_000
export const STUCK_RUN_AFTER_MS = 5 * 60_000
export const SANDBOX_TTL_HOURS = 24
export const SANDBOX_MAX_RUNS = 50
export const CONSOLE_POLL_MS = 2_000
export const MAX_CLAIM_ITEMS = 20
export const HANDOFF_REASON_MAX_CHARS = 300
export const BRIEF_MAX_SENTENCES = 6
export const BRIEF_SENTENCE_MAX_CHARS = 300
```

Timestamps are integers in epoch milliseconds. The caller sets them. No SQL default sets a time.

## 4. Data schemas

### 4.1 Engine database: `refund-guard-staging-db`

```sql
CREATE TABLE tenant (
  id          TEXT PRIMARY KEY,
  is_eval     INTEGER NOT NULL CHECK (is_eval IN (0, 1)),
  expires_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  run_count   INTEGER NOT NULL
);
CREATE INDEX tenant_expiry ON tenant (expires_at);

CREATE TABLE policy_document (
  tenant_id     TEXT PRIMARY KEY REFERENCES tenant (id),
  pdf           BLOB NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('confirmed', 'needs_review')),
  policy_json   TEXT,                       -- null while needs_review
  review_reason TEXT,
  created_at    INTEGER NOT NULL
);

CREATE TABLE dispute_index (
  tenant_id        TEXT NOT NULL,
  dispute_id       TEXT NOT NULL,
  status           TEXT NOT NULL,
  outcome          TEXT,
  failure_reason   TEXT,
  policy_decision  TEXT,
  policy_reasons   TEXT,                  -- JSON array of POLICY_REASON
  amount_minor     INTEGER,
  currency         TEXT,
  risk_tier        TEXT,
  step_count       INTEGER NOT NULL,
  version          INTEGER NOT NULL,
  awaiting_since   INTEGER,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, dispute_id)
);
CREATE INDEX dispute_index_queue ON dispute_index (tenant_id, status, updated_at);
CREATE INDEX dispute_index_stuck ON dispute_index (status, updated_at);
```

The projector writes `dispute_index` with a version guard:

```sql
INSERT INTO dispute_index (tenant_id, dispute_id, status, /* … */ version, updated_at)
VALUES (?, ?, ?, /* … */ ?, ?)
ON CONFLICT (tenant_id, dispute_id) DO UPDATE SET
  status = excluded.status,
  /* … every projected column … */
  version = excluded.version,
  updated_at = excluded.updated_at
WHERE excluded.version > dispute_index.version;
```

### 4.2 Commerce database: `refund-guard-staging-commerce-db`

Every table starts its key with `tenant_id`. A sandbox never sees another sandbox.

```sql
CREATE TABLE customer_order (
  tenant_id    TEXT NOT NULL,
  id           TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  currency     TEXT NOT NULL,
  total_minor  INTEGER NOT NULL CHECK (total_minor >= 0),
  placed_at    INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE order_line (
  tenant_id         TEXT NOT NULL,
  order_id          TEXT NOT NULL,
  id                TEXT NOT NULL,
  sku               TEXT NOT NULL,
  description       TEXT NOT NULL,           -- what a customer would call it, such as 'Blue ceramic mug'
  quantity          INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_minor  INTEGER NOT NULL CHECK (unit_price_minor >= 0),
  tracking_id       TEXT NOT NULL,           -- the box this line shipped in
  PRIMARY KEY (tenant_id, order_id, id)
);

CREATE TABLE shipment (
  tenant_id        TEXT NOT NULL,
  tracking_id      TEXT NOT NULL,
  order_id         TEXT NOT NULL,
  carrier          TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('in_transit', 'delivered', 'lost', 'returned')),
  delivered_at     INTEGER,
  damage_reported  INTEGER NOT NULL CHECK (damage_reported IN (0, 1)),
  PRIMARY KEY (tenant_id, tracking_id)
);

CREATE TABLE shipment_event (
  tenant_id    TEXT NOT NULL,
  tracking_id  TEXT NOT NULL,
  seq          INTEGER NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('scan', 'delay', 'exception', 'damage', 'delivered')),
  occurred_at  INTEGER NOT NULL,
  detail       TEXT,
  PRIMARY KEY (tenant_id, tracking_id, seq)
);

CREATE TABLE user_risk_profile (
  tenant_id            TEXT NOT NULL,
  user_id              TEXT NOT NULL,
  account_created_at   INTEGER NOT NULL,
  returns_last_30_days INTEGER NOT NULL,
  risk_tier            TEXT NOT NULL CHECK (risk_tier IN ('LOW', 'MEDIUM', 'HIGH')),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE refund_ledger (
  tenant_id        TEXT NOT NULL,
  id               TEXT NOT NULL,
  order_id         TEXT NOT NULL,
  dispute_id       TEXT NOT NULL,
  amount_minor     INTEGER NOT NULL CHECK (amount_minor > 0),
  currency         TEXT NOT NULL,
  idempotency_key  TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, idempotency_key),
  UNIQUE (tenant_id, dispute_id)
);

CREATE TABLE replacement (
  tenant_id        TEXT NOT NULL,
  id               TEXT NOT NULL,
  order_id         TEXT NOT NULL,
  dispute_id       TEXT NOT NULL,
  line_ids         TEXT NOT NULL,          -- JSON array
  idempotency_key  TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, idempotency_key),
  UNIQUE (tenant_id, dispute_id)
);

CREATE TABLE idempotency_key (
  tenant_id      TEXT NOT NULL,
  key            TEXT NOT NULL,
  action_type    TEXT NOT NULL CHECK (action_type IN ('refund', 'replacement')),
  request_hash   TEXT NOT NULL,
  response_json  TEXT NOT NULL,
  created_at     INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE chaos_rule (
  tenant_id  TEXT NOT NULL,
  tool       TEXT NOT NULL,
  mode       TEXT NOT NULL CHECK (mode IN ('timeout', 'error_500', 'error_429', 'schema_drift')),
  remaining  INTEGER NOT NULL CHECK (remaining >= 0),
  PRIMARY KEY (tenant_id, tool)
);
```

### 4.3 `DisputeRun` object SQLite

The constructor applies migrations inside `blockConcurrencyWhile()`. `schema_version` holds the applied version. Migrations only move forward.

```sql
CREATE TABLE schema_version (version INTEGER NOT NULL);

CREATE TABLE run (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  tenant_id             TEXT NOT NULL,
  dispute_id            TEXT NOT NULL,
  status                TEXT NOT NULL,
  version               INTEGER NOT NULL,
  step_count            INTEGER NOT NULL,
  invalid_output_streak INTEGER NOT NULL,
  policy_json           TEXT NOT NULL,          -- the copy captured at run start
  model_mode            TEXT NOT NULL,
  budget_fallback       INTEGER NOT NULL CHECK (budget_fallback IN (0, 1)),
  is_eval               INTEGER NOT NULL CHECK (is_eval IN (0, 1)),
  request_hash          TEXT NOT NULL,
  input_json            TEXT NOT NULL,
  claim_json            TEXT,
  amount_minor          INTEGER,
  currency              TEXT,
  risk_tier             TEXT,
  policy_decision       TEXT,
  policy_reasons_json   TEXT,
  pending_action_json   TEXT,               -- null for a handoff
  handoff_json          TEXT,               -- reason and candidate lines, when the agent asked for a person
  brief_json            TEXT,               -- the reviewer brief, when the run paused
  outcome               TEXT,
  failure_reason        TEXT,
  next_attempt_at       INTEGER,
  purge_due_at          INTEGER NOT NULL,   -- the sandbox expiry
  chaos_json            TEXT,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
);

CREATE TABLE step_logs (
  seq              INTEGER PRIMARY KEY AUTOINCREMENT,
  ref_seq          INTEGER REFERENCES step_logs (seq),  -- a result row points at its started row
  step_index       INTEGER NOT NULL,
  kind             TEXT NOT NULL,
  name             TEXT,
  status           TEXT NOT NULL,
  attempt          INTEGER NOT NULL,
  idempotency_key  TEXT,
  input_json       TEXT,
  output_json      TEXT,
  error_code       TEXT,
  error_message    TEXT,
  latency_ms       INTEGER,
  input_tokens     INTEGER,
  output_tokens    INTEGER,
  cost_micros      INTEGER,
  actor            TEXT NOT NULL,           -- system | model | visitor
  created_at       INTEGER NOT NULL
);
CREATE INDEX step_logs_open ON step_logs (kind, status, ref_seq);

CREATE TABLE outbox (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  body_json   TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
```

`step_logs` is append-only. The code has no `UPDATE` or `DELETE` statement for it, except the purge, which deletes the whole object storage.

An open step is a `tool` row with status `started` and no row whose `ref_seq` points at it.

## 5. Contracts

### 5.1 Dispute input

```ts
export const DisputeInput = z.object({
  disputeId: z.string().regex(DISPUTE_ID_PATTERN),
  orderId: z.string().min(1).max(64),
  userId: z.string().min(1).max(64),
  customerMessage: z.string().max(CUSTOMER_MESSAGE_MAX_CHARS),
  claim: z
    .object({
      remedy: z.enum(REMEDIES).optional(),
      items: z
        .array(z.object({ lineId: z.string().max(64), claimType: z.enum(CLAIM_TYPES) }))
        .min(1)
        .max(MAX_CLAIM_ITEMS)
        .optional(),
      handoffReason: z.string().max(HANDOFF_REASON_MAX_CHARS).optional(),
    })
    .optional(),
})
```

`request_hash` is the SHA-256 of the canonical JSON of this object, with sorted keys.

A scenario launch builds this object from the scenario fixture. A custom dispute takes `claim.items` from the form. `customerMessage` is the optional comment. The form claim is stored before the box is read.

### 5.2 Model output

The model returns exactly one of these shapes. The engine derives the JSON schema for the provider from the Zod schema.

```ts
const CallGetOrder = z.object({
  type: z.literal('call_tool'),
  tool: z.literal(READ_TOOL.GET_ORDER),
  args: z.object({ orderId: z.string() }),
})
const CallGetShipment = z.object({
  type: z.literal('call_tool'),
  tool: z.literal(READ_TOOL.GET_SHIPMENT_TRACKING),
  args: z.object({ trackingId: z.string() }),
})
const CallGetRisk = z.object({
  type: z.literal('call_tool'),
  tool: z.literal(READ_TOOL.GET_USER_RISK_PROFILE),
  args: z.object({ userId: z.string() }),
})
const ProposeResolution = z.object({
  type: z.literal('propose_resolution'),
  remedy: z.enum(REMEDIES),
  items: z
    .array(z.object({ lineId: z.string(), claimType: z.enum(CLAIM_TYPES) }))
    .min(1)
    .max(MAX_CLAIM_ITEMS),
  rationale: z.string().max(500),
})
const RequestHuman = z.object({
  type: z.literal('request_human'),
  reason: z.string().min(1).max(HANDOFF_REASON_MAX_CHARS),
  candidateLineIds: z.array(z.string()).min(1).max(MAX_CLAIM_ITEMS),
})
export const ModelOutput = z.union([CallGetOrder, CallGetShipment, CallGetRisk, ProposeResolution, RequestHuman])
```

The model has no mutating tool. The schema has no amount field and no key field.

The model answers `request_human` when the comment names a different item or a different problem. The prompt states that a handoff is a correct answer, and that a guess is not.

### 5.2b Claim read

After the order read, the run stores the form claim. The run then reads each claimed box and the customer. When the comment is present, a live run then checks that comment against the stored claim. That check does not see a shipping note. A conflict hands off after those reads, so the review can show the shipping note.

```ts
const ClaimFound = z.object({
  type: z.literal(CLAIM_READ.CLAIM),
  remedy: z.enum(REMEDIES),
  items: z.array(z.object({ lineId: z.string(), claimType: z.enum(CLAIM_TYPES) })).min(1).max(MAX_CLAIM_ITEMS),
})
const NoClaim = z.object({
  type: z.literal(CLAIM_READ.NO_CLAIM),
  reason: z.string().min(1).max(HANDOFF_REASON_MAX_CHARS),
})
export const ClaimRead = z.union([ClaimFound, NoClaim])
```

The engine stores that answer. A later proposal must match the stored claim. When the claim read is `no_claim`, a proposal fails the guard.

### 5.2a Reviewer brief

A second model call writes the brief after a run pauses. It is not a step of the agent loop.

```ts
const BriefSentence = z.object({
  text: z.string().min(1).max(BRIEF_SENTENCE_MAX_CHARS),
  sourceSeqs: z.array(z.number().int()).min(1),   // step_logs.seq values that hold the facts
})
export const Brief = z.object({
  sentences: z.array(BriefSentence).min(1).max(BRIEF_MAX_SENTENCES),
  recommendation: z.enum(RECOMMENDATIONS),
  recommendationReason: BriefSentence,
})
```

The input holds the dispute, the result rows of the succeeded tool steps, and the policy step, each with its `seq`. [Section 6.8](#68-reviewer-brief) gives the grounding check.

### 5.3 Argument guards

The engine checks each valid output against the dispute before it runs a tool.

- `get_order.orderId` equals the dispute `orderId`.
- `get_user_risk_profile.userId` equals the dispute `userId`.
- `get_shipment_tracking.trackingId` is the tracking id of a line on the order result. An order can have several.
- `propose_resolution` needs a succeeded order read, a succeeded risk read, and a succeeded shipment read for the box of every proposed line.
- Each item `lineId` is a line on the order, and appears once. A tracking id is not a line id.
- In live mode, `propose_resolution` needs a stored claim. The items and the remedy match that claim. A `no_claim` result refuses the proposal.
- `request_human` needs a succeeded order read. `candidateLineIds` holds at least one id. Each id is a line on the order, and appears once.
- The handoff reason does not contain the order id or a tracking id.

A failed guard records an `error` step with code `CONTRACT_VIOLATION`. The engine stores the model reply as written. The engine sends the code and a one-line message to the model as the tool result. The same failed call twice in one run fails the run with `CONTRACT_VIOLATION`.

### 5.4 Commerce service

```ts
export type ToolResult =
  | { ok: true; data: unknown; replayed?: boolean }
  | { ok: false; error: { code: ToolErrorCode; retryable: boolean; message: string } }

export interface CommerceContract {
  getOrder(input: { tenantId: string; orderId: string }): Promise<ToolResult>
  getShipmentTracking(input: { tenantId: string; trackingId: string }): Promise<ToolResult>
  getUserRiskProfile(input: { tenantId: string; userId: string }): Promise<ToolResult>
  executeRefund(input: {
    tenantId: string
    orderId: string
    disputeId: string
    amountMinor: number
    currency: string
    idempotencyKey: string
  }): Promise<ToolResult>
  createReplacement(input: {
    tenantId: string
    orderId: string
    disputeId: string
    lineIds: string[]
    idempotencyKey: string
  }): Promise<ToolResult>
  getActionByKey(input: { tenantId: string; idempotencyKey: string }): Promise<ToolResult>
  seedSandbox(input: { tenantId: string }): Promise<void>
  deleteTenant(input: { tenantId: string }): Promise<void>
  setChaosRule(input: { tenantId: string; tool: string; mode: ChaosMode; remaining: number }): Promise<void>
}
```

`data` is `unknown` on purpose. The engine parses it with the result schema of that tool. A shape that does not parse is schema drift.

Result schemas:

- **Order.** `orderId`, `userId`, `currency`, `placedAt`, `totalMinor`, `refundedMinor`, and `lines`. Each line has `lineId`, `sku`, `description`, `quantity`, `unitPriceMinor`, and `trackingId`.
- **Shipment.** `trackingId`, `orderId`, `carrier`, `status`, `deliveredAt` or `null`, `damageReported`, and `events`. Each event has `kind` and `occurredAt`.
- **Risk profile.** `userId`, `accountCreatedAt`, `returnsLast30Days`, and `riskTier`.
- **Refund receipt.** `refundId`, `amountMinor`, `currency`, `idempotencyKey`, and `createdAt`.
- **Replacement receipt.** `replacementId`, `lineIds`, `idempotencyKey`, and `createdAt`.
- **Action lookup.** `found`. When `found` is `true`, also the receipt.

### 5.5 `executeRefund` algorithm

```text
1. hash = sha256(canonical(tenantId, orderId, disputeId, amountMinor, currency, actionType))
2. row = SELECT idempotency_key WHERE tenant_id = ? AND key = ?
   - row with the same hash      → return row.response_json, replayed = true
   - row with a different hash   → return error IDEMPOTENCY_KEY_REUSED, retryable = false
3. apply the chaos rule for this tool, when one exists
4. db.batch([
     INSERT INTO refund_ledger (…)
       SELECT … WHERE (SELECT COALESCE(SUM(amount_minor), 0) FROM refund_ledger
                       WHERE tenant_id = ? AND order_id = ?) + ? <= (SELECT total_minor …),
     INSERT INTO idempotency_key (…, response_json)
   ])
   - D1 runs a batch as one transaction. Both rows commit, or neither commits.
5. no ledger row inserted, because of the balance check → return error NOT_REFUNDABLE
6. unique violation on (tenant_id, dispute_id) → read the existing refund for the dispute,
   return it with replayed = true
7. unique violation on the key → a parallel call won. Go to step 2.
```

`createReplacement` follows the same steps without the balance check.

### 5.6 Policy engine

```ts
export type ShipmentFacts = {
  status: ShipmentStatus
  deliveredAt: number | null
  damageReported: boolean
  hasCarrierException: boolean
}
export type PolicyItem = { lineId: string; claimType: ClaimType; amountMinor: number; shipment: ShipmentFacts }
export type PolicyInput = {
  orderUserId: string
  disputeUserId: string
  refundableMinor: number
  amountMinor: number              // sum of the item amounts, capped at refundableMinor
  currency: string
  riskTier: RiskTier
  items: PolicyItem[]              // each item carries the facts of its own box
  now: number
}
export type PolicyResult = { decision: PolicyDecision; reasons: PolicyReason[]; policyVersion: string }
export function evaluatePolicy(input: PolicyInput): PolicyResult
```

The function follows the ordered rules in [prd.md](prd.md), section 2.2. It reads no clock. The caller passes `now`.

An item amount is `quantity × unitPriceMinor` of its line. The dispute amount is the sum of the item amounts, capped at `totalMinor − refundedMinor`.

The limit and the stale-delivery window come from `policy_json` on the run. `DEMO_AUTO_APPROVE_MAX_MINOR` and `DEMO_STALE_DELIVERY_DAYS` are the values the demo PDF states. Tests compare an extraction to them. The decision path does not read them.

### 5.7 Policy extraction

```ts
export type PolicyClause = { id: string; page: number; text: string }
export type ExtractedPolicy = {
  currency: 'USD'
  autoApproveMaxMinor: number
  staleDeliveryDays: number
  clauses: PolicyClause[]
}
export type PolicyExtraction =
  | { status: 'confirmed'; policy: ExtractedPolicy }
  | { status: 'needs_review'; reason: string }
```

The functions stay separate.

1. `renderPolicyPdf(prose)` returns PDF bytes. The prose fixture is the shop policy in sentences.
2. `readPolicyText(bytes)` returns the text layer. This is the only reader the extractor may use. A test renders the PDF and asserts that the fixture sentences are in the text.
3. `extractPolicy(text)` returns a `PolicyExtraction`. The scripted extractor parses the known sentences. The live extractor asks the model for `ExtractedPolicy`. A result is `confirmed` only when the numbers and the clause texts match the scripted parse of the same text. Any other result is `needs_review`.
4. A missing limit, a missing window, or two limits is `needs_review`. The function returns no default number.

Sandbox creation stores the PDF, the status, and, when confirmed, `policy_json`. A new dispute in a `needs_review` sandbox pauses immediately with reason `POLICY_UNCONFIRMED` and does not call the agent.

`GET /api/v1/policy` returns `{ status, policy }`. `GET /api/v1/policy/document` returns the PDF bytes. Both are scoped to the sandbox token.

A policy step stores the clause ids it used. The brief may cite a clause id and a page. The citation check rejects a page that does not contain that clause text.

## 6. Run loop

### 6.1 Entry points on `DisputeRun`

- `start(input, tenant, modelMode, chaos)`. It creates the run when none exists. It compares `request_hash` when a run exists. It moves `PENDING`, writes the outbox, and sets the alarm to now.
- `resume(decision, expectedVersion, reason, lineIds)`. It checks the status and the version, then writes one transaction.
  - Approve: a `decision` step, the move to `RUNNING`, and a `started` row for the pending mutating action with its stored key. The next alarm finds that open step and runs it.
  - Approve after a handoff: the run has no pending action, so `lineIds` is required. Code builds a refund of those lines: the amount from the order, capped at the refundable balance, and the key `${disputeId}:refund:${step_count}`. The policy does not run, because the person decided. Then the same `decision` step, move, and `started` row follow.
  - `lineIds` on a run with a pending action is a `400`. The person approves the stored action or rejects it.
  - Reject: a `decision` step and the move to `COMPLETED` with `REJECTED_BY_OPERATOR`.
  - Both write an outbox row and set the alarm.
- `getSummary()` and `getTrace()`. Reads only.
- `kick()`. It sets the alarm to now when no alarm exists and the run is not terminal.

### 6.2 Alarm handler

```text
alarm():
  try:
    flushOutbox()
    run = loadRun()
    if now >= run.purge_due_at: purge(); return
    if run is terminal or run.status == AWAITING_APPROVAL: return scheduleNext(run)
    if run.status == PENDING: transition(RUNNING)
    while run.status == RUNNING:
      open = findOpenToolStep()
      if open:
        runTool(open)                         # a mutating success completes the run
        continue
      if run.step_count >= MAX_STEPS:
        fail(MAX_STEPS_EXCEEDED)
        continue
      output = planNextStep()                 # model turn, validated, guarded
      if output is call_tool: recordStarted(output)
      else if output is request_human: handOff(output)
      else: decide(output)                    # deny, pause, or record the mutating call
    if run.status == AWAITING_APPROVAL and run has no brief: writeBrief()
  catch RetryLater(at):
    run.next_attempt_at = at
  catch error:
    recordError(error)
    run.next_attempt_at = now + backoff(1)
  finally:
    flushOutbox()
    scheduleNext(run)
```

- Each `record…`, `transition`, `complete`, and `fail` call writes its rows and its outbox row in one `transactionSync()` block.
- `scheduleNext` sets the alarm to the earliest of `next_attempt_at`, the next outbox retry, and `purge_due_at`.
- The handler never lets an error escape. The platform retries an escaped error only 6 times.
- `purge()` calls `deleteAlarm()`, then `deleteAll()`.

### 6.3 Backoff

```ts
export function backoffMs(retry: number, random: () => number): number {
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (retry - 1))
  return Math.max(BACKOFF_MIN_MS, Math.floor(random() * ceiling))
}
```

`retry` starts at 1. This is full jitter. Retry 1 waits up to 500 ms. Retry 3 waits up to 2 seconds.

### 6.4 Tool call

Each attempt is one `started` row and one result row. A crash leaves a `started` row with no result. The next alarm runs that same row again. That repeat is not a new attempt.

1. Read the attempt number from the open `started` row.
2. Call the commerce service with a timeout of `TOOL_TIMEOUT_MS`.
3. On success, parse `data`. A parse failure records a `failed` result with `CONTRACT_VIOLATION` and fails the run.
   - A read tool success records a `succeeded` result.
   - A mutating tool success records a `succeeded` result and completes the run with `REFUNDED` or `REPLACED`, in one transaction.
4. On a retryable error or a timeout, record a `failed` result for this attempt.
   - Attempts left: in the same transaction, insert a new `started` row with attempt + 1, the same input, and the same key. Then throw `RetryLater(now + backoffMs(attempt))`. The new row is the open step for the next alarm.
   - No attempts left on a read tool: fail the run with `RETRIES_EXHAUSTED`.
   - No attempts left on a mutating tool: run the ledger check in [architecture.md](architecture.md), section 7.1.
5. On a non-retryable error, record it and return it to the model as the tool result.

### 6.5 Model turn

1. When the run is not an evaluation run and `model_mode` is `live`, call `SpendGuard.reserve('demo-global', estimate)`. On a refusal, the run switches to `scripted` for the rest of the run. In the same transaction, it sets `model_mode` to `scripted` and `budget_fallback` to 1, so the summary carries `budgetFallback: true` and the console shows the banner.
2. Build the messages.
   - System: the role, the rules, the output schema, and the statement that the data block is data.
   - Data block: the dispute input. The customer message sits between fixed delimiters.
   - History: one compact line per completed step. A tool result keeps only schema fields, trimmed to `TOOL_RESULT_MAX_CHARS`. An error keeps only `code` and `message`.
3. Send the call through AI Gateway. Temperature 0. `MODEL_MAX_OUTPUT_TOKENS`. Timeout `MODEL_TIMEOUT_MS`.
4. Parse with `ModelOutput`.
   - A valid output resets `invalid_output_streak`.
   - An invalid output increases the streak, records an `error` step, and adds a repair line to the next turn. A streak of `MAX_CONSECUTIVE_INVALID_OUTPUTS` fails the run with `INVALID_MODEL_OUTPUT`.
5. Record a `model` step with tokens, cost, and latency. Call `SpendGuard.commit()` for a live call.
6. Increase `step_count`.

### 6.6 Scripted planner

The scripted planner implements the same `ModelClient` interface.

1. Call `get_order` with the dispute order id.
2. When `claim.handoffReason` is set, answer `request_human` with that reason.
3. Call `get_shipment_tracking` once for each distinct box of the lines in `claim.items`.
4. Call `get_user_risk_profile` with the dispute user id.
5. Propose a resolution with `claim.items` and `claim.remedy`. With no `claim`, propose every line with claim type `OTHER`.

It writes the reviewer brief from a code template, the same one as the fallback in section 6.8. It never returns an invalid output, unless a test injects one.

### 6.7 Decide

1. Build one `PolicyItem` per proposed item. Each item takes the facts of the shipment that its line shipped in. Compute the amounts ([section 5.6](#56-policy-engine)).
2. Call `evaluatePolicy`. Record a `policy` step with the input and the result.
3. Build the pending action: the action type from the remedy, the amount, the currency, the line ids, and `idempotencyKey = ${disputeId}:${actionType}:${stepIndex}`.
4. `AUTO_DENY`: complete with `DENIED`.
5. `REQUIRE_APPROVAL`: store the pending action and move to `AWAITING_APPROVAL`. The run has no approval timeout.
6. `AUTO_APPROVE`: record the mutating tool as `started` and run it like any tool call.

`handOff(output)` stores `{ reason, candidateLineIds }` in `handoff_json`, records a `policy` step with decision `REQUIRE_APPROVAL` and reason `AGENT_REQUESTED_HUMAN`, and moves to `AWAITING_APPROVAL` with no pending action.

### 6.8 Reviewer brief

`writeBrief()` runs once, after the run enters `AWAITING_APPROVAL`, in the same alarm.

1. In `live` mode, call the model with the `Brief` schema ([section 5.2a](#52a-reviewer-brief)). This call checks `SpendGuard` like a model turn. It does not count toward `MAX_STEPS`.
2. Run the grounding check on the result:
   - Every `sourceSeqs` value is the `seq` of a succeeded tool result, or of the policy step, in this run.
   - Every dollar amount in a sentence, written as `$12.34`, equals an amount in one of its cited rows, formatted from minor units.
   - Every line description quoted in a sentence appears in a cited order row.
3. A brief that passes is stored in `brief_json` with `grounded: true`.
4. A brief that fails the check, an invalid output, or a failed call stores the template brief with `grounded: false`, and records the reason in a `brief` step. The template lists each item with its amount and box status, the total, the risk tier, and the policy reasons. It makes no recommendation.
5. In `scripted` mode, store the template brief.

A brief failure never fails the run. The brief helps the reviewer. It does not change the decision.

## 7. HTTP API

The prefix is `/api/v1`. `GET /health` stays at the root. JSON fields are camelCase. An error body is `{ "error": { "code": "…", "message": "…" } }`.

Every route except `POST /api/v1/sandboxes` and `GET /health` needs `Authorization: Bearer <sandbox token>`. The token names the sandbox. Every route reads and writes that sandbox only.

### 7.1 Sandbox routes

- `POST /api/v1/sandboxes`. Body: `{ "turnstileToken" }`, or the header `X-Eval-Token` for the evaluation job. `201` with `{ "sandboxToken", "expiresAt" }`. The call seeds the 20 scenarios.
- `POST /api/v1/sandboxes/reset`. `201` with a new `sandboxToken` for a new sandbox.
- `GET /api/v1/policy/document`. The demo policy PDF. No token.

### 7.2 Order routes

- `GET /api/v1/orders`. The visitor orders in the sandbox. Each order includes the lines and the box status.
- `GET /api/v1/orders/:orderId`. One visitor order. An unknown order returns `404`.

### 7.3 Scenario routes

- `GET /api/v1/scenarios`. The preset list: id, title, description, and the fault toggles it supports.
- `POST /api/v1/scenarios/:scenarioId/runs`. Body: `{ "chaos"?: { "tool", "mode", "count" } | { "crashAfterCommit": true } }`. `202` with `{ "disputeId" }`.

### 7.4 Dispute routes

- `POST /api/v1/disputes`. Body: `DisputeInput`. The custom dispute form and the evaluation job use it.
  - `202` for a new run: `{ "disputeId", "status": "PENDING", "version": 1 }`. The object saves the run, sets the alarm, and returns. The alarm runs the loop.
  - `200` for a repeat with the same body: the current summary.
  - `409` with code `DISPUTE_ID_CONFLICT` for a repeat with a different body.
- `GET /api/v1/disputes?status=&cursor=&limit=`. Reads `dispute_index`, then adds `orderId`, `itemLabel`, and `complaint` from the object. `limit` is at most 100. The cursor is the last `updated_at` and `dispute_id`.
- `GET /api/v1/disputes/:disputeId`. The summary plus `steps` and `customerMessage`, read from the object.
- `POST /api/v1/disputes/:disputeId/resume`. Body: `{ "decision": "approve" | "reject", "expectedVersion": 7, "reason": "…", "lineIds": ["l_1"] }`. A reject needs a reason. An approve after a handoff needs `lineIds`. Any other approve must omit it, or the call returns `400`.
  - `200` with the new summary.
  - `409` with code `VERSION_CONFLICT` or `NOT_AWAITING_APPROVAL`, with the current summary.

Summary shape:

```json
{
  "disputeId": "d_1042",
  "status": "AWAITING_APPROVAL",
  "version": 7,
  "outcome": null,
  "failureReason": null,
  "policyDecision": "REQUIRE_APPROVAL",
  "policyReasons": ["AMOUNT_OVER_LIMIT"],
  "amountMinor": 45000,
  "currency": "USD",
  "modelMode": "live",
  "budgetFallback": false,
  "pendingAction": {
    "actionType": "refund",
    "amountMinor": 45000,
    "currency": "USD",
    "lineIds": ["l_1"],
    "idempotencyKey": "d_1042:refund:3"
  },
  "handoff": null,
  "brief": {
    "grounded": true,
    "sentences": [{ "text": "The shipping note for the lamp ($450.00) says lost.", "sourceSeqs": [6] }],
    "recommendation": "approve",
    "recommendationReason": { "text": "The delivery company recorded the box as lost.", "sourceSeqs": [6] }
  },
  "createdAt": 1765324800000,
  "updatedAt": 1765324812000
}
```

### 7.5 Status codes

- `200` read, repeat, or resume.
- `201` sandbox created.
- `202` dispute accepted.
- `400` validation error. The message names the field.
- `401` missing, invalid, or expired token.
- `404` unknown dispute, scenario, or route, or a dispute in another sandbox.
- `409` conflict, as listed above.
- `429` rate limit or sandbox cap. The `Retry-After` header is set.
- `500` unexpected failure. The body holds a request id and no internal detail.

## 8. Events queue

Each outbox row becomes one message:

```json
{
  "id": "t_9f2c:d_1042:7",
  "tenantId": "t_9f2c",
  "disputeId": "d_1042",
  "version": 7,
  "occurredAt": 1765324812000,
  "summary": { "…": "the summary shape in section 7.3" }
}
```

`id` is `${tenantId}:${disputeId}:${version}`. It is the same on every resend. The projector writes the summary fields into `dispute_index` with the version guard in section 4.1.

## 9. Authentication

- **Sandbox token.** Value `<tenantId>.<expiresAt>.<hmac>`, where `hmac` is HMAC-SHA256 over the first two parts with `SESSION_SIGNING_KEY`. The API rejects a bad signature or a past `expiresAt` with `401`.
- **MCP token.** `POST /mcp` accepts `MCP_TOKEN` or `MCP_PUBLIC_TOKEN` as a bearer token. The public token shares 30 tool calls an hour.
- **Sandbox token in the console.** The console keeps it in `localStorage` under the key `rg_sandbox_token`, with `expiresAt`. Every tab and a reopened browser reuse the same sandbox until it expires.
  - On load, the console reads the stored token. When `expiresAt` has passed, or the API returns `401`, it deletes the token and creates a new sandbox.
  - **Reset** replaces the stored token with the new one.
  - `localStorage` is acceptable here. The token only unlocks seeded demo data in one sandbox for 24 hours.
- **Turnstile.** Verify the token on the server with the Siteverify API and `TURNSTILE_SECRET_KEY` before the sandbox exists.
- **Evaluation token.** `X-Eval-Token` equal to `EVAL_TOKEN` replaces Turnstile and creates a sandbox with `is_eval = 1`. That sandbox skips the demo budget, the run cap, and the rate limits.
- **Comparisons.** Compare an HMAC or a token with a constant-time comparison from Web Crypto. Never with `===`.
- **CORS.** The API answers a preflight from `WEB_ORIGIN` with `Access-Control-Allow-Origin: <WEB_ORIGIN>`, methods `GET` and `POST`, headers `Authorization` and `Content-Type`, and `Vary: Origin`. It never sends `Access-Control-Allow-Credentials`. Any other origin gets no CORS headers.

## 10. Rate limits and budgets

- `SANDBOX_CREATE_LIMITER`: rate-limit binding, key = client IP, 30 per 60 seconds. Turnstile is the main guard. This limit only stops a scripted flood. Recruiters in one office or on one VPN share an IP, so the limit stays loose.
- `SANDBOX_LIMITER`: rate-limit binding, key = sandbox tenant id, 20 run starts per 60 seconds. A scenario launch and a custom dispute both count.
- `SpendGuard`:
  - The object of each sandbox counts its runs against `SANDBOX_MAX_RUNS`. Run 51 returns `429`.
  - The `demo-global` object holds the shared daily budget, `MODEL_DAILY_BUDGET_MICROS_DEMO`, in micro-dollars. It resets at 00:00 UTC.

The rate-limit bindings are approximate and count per location. They stop bursts. `SpendGuard` is the only strict limit.

## 11. Configuration

### 11.1 Resources

One environment, `staging`. It hosts the public demo.

- Workers: `refund-guard-staging-api`, `refund-guard-staging-web`, `refund-guard-staging-commerce`.
- D1 engine database: `refund-guard-staging-db` (`4e4372af-f7a6-42f0-9e24-45d11536afed`). D1 shop database: `refund-guard-staging-commerce-db` (`46ac473c-a1ea-468a-a421-8513767c0b1f`). Both exist. Do not create them again.
- Queues: `refund-guard-staging-events`, `refund-guard-staging-events-dlq`. `scripts/ensure-resources-staging.sh` creates a missing queue on the stage 10 deploy. It matches `queue_name` from `cf queues list`. It creates the dead-letter queue first.
- AI Gateway: `refund-guard-staging-ai-gateway`, with authentication on. It already exists. The stage 11 script leaves it in place. When `cf ai-gateway gateways get` returns `404 Not Found`, the script creates it. Logs stay on. The cache and the gateway rate limit stay off.
- Turnstile widget: one, for the web hostname.

### 11.2 API Worker config sketch

`cf` is in beta. Check each builder name against the installed `@cloudflare/config` types against the copy from stage 3 of [delivery.md](delivery.md). The template already includes both Worker configs.

```ts
import { bindings, defineConfig, exports, triggers } from 'cf/config'
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

const WEB_ORIGIN = 'https://refund-guard-staging-web.<subdomain>.workers.dev'
const API_WORKER = 'refund-guard-staging-api'

const eventsConsumer = {
  name: 'refund-guard-staging-events',
  deadLetterQueue: 'refund-guard-staging-events-dlq',
  maxBatchSize: 100,
  maxBatchTimeout: 2,
}
const sweeper = { schedule: '*/5 * * * *' }
const cleanup = { schedule: '0 3 * * *' }

const config = {
  worker: {
    name: API_WORKER,
    entrypoint,
    compatibilityDate: '2026-12-09',
    observability: { enabled: true, traces: { enabled: true } },
    triggers: [triggers.queue(eventsConsumer), triggers.scheduled(sweeper), triggers.scheduled(cleanup)],
    exports: {
      DisputeRun: exports.durableObject({ storage: 'sqlite' }),
      SpendGuard: exports.durableObject({ storage: 'sqlite' }),
    },
    env: {
      DB: bindings.d1({ name: 'refund-guard-staging-db', id: '4e4372af-f7a6-42f0-9e24-45d11536afed' }),
      COMMERCE: bindings.worker({ worker: 'refund-guard-staging-commerce', exportName: 'CommerceService' }),
      DISPUTE_RUN: bindings.durableObject({ worker: API_WORKER, exportName: 'DisputeRun' }),
      SPEND_GUARD: bindings.durableObject({ worker: API_WORKER, exportName: 'SpendGuard' }),
      EVENTS: bindings.queue({ name: 'refund-guard-staging-events' }),
      SANDBOX_CREATE_LIMITER: bindings.rateLimit({ namespace: '1001', simple: { limit: 30, period: 60 } }),
      SANDBOX_LIMITER: bindings.rateLimit({ namespace: '1002', simple: { limit: 20, period: 60 } }),
      WEB_ORIGIN: bindings.text(WEB_ORIGIN),
      MODEL_MODE: bindings.text('live'),
      AGENT_MODEL_ID: bindings.text('anthropic/claude-haiku-5.5'),
      AI_GATEWAY_ID: bindings.text('refund-guard-staging-ai-gateway'),
      MODEL_DAILY_BUDGET_MICROS_DEMO: bindings.text('<set before phase 5>'),
      OPENROUTER_API_KEY: bindings.secret(),
      AI_GATEWAY_TOKEN: bindings.secret(),
      SESSION_SIGNING_KEY: bindings.secret(),
      TURNSTILE_SECRET_KEY: bindings.secret(),
      EVAL_TOKEN: bindings.secret(),
      MCP_TOKEN: bindings.secret(),
      MCP_PUBLIC_TOKEN: bindings.secret(),
    },
  },
}

export default defineConfig(config)
```

The dead-letter queue has no consumer. A message there stays for the retention period.

### 11.3 Web Worker config sketch

The web Worker serves static assets only. Vite builds them. The public config holds the API origin and the Turnstile site key.

```ts
import { defineConfig } from 'cf/config'

const config = {
  worker: {
    name: 'refund-guard-staging-web',
    compatibilityDate: '2026-12-09',
    assets: { notFoundHandling: 'single-page-application' as const },
  },
}

export default defineConfig(config)
```

The Content Security Policy goes in a `_headers` file in the Vite `public` directory. `connect-src` lists the web origin and the API origin. `script-src` is `'self'` plus the Turnstile script origin.

### 11.4 Commerce Worker config

- Name `refund-guard-staging-commerce`. No public route.
- Export `CommerceService` as a `WorkerEntrypoint`.
- `DB`: `refund-guard-staging-commerce-db`, id `46ac473c-a1ea-468a-a421-8513767c0b1f`.

### 11.5 Secrets

Set each secret on the API Worker. Never commit one. Never log one.

- `OPENROUTER_API_KEY`: the OpenRouter key that AI Gateway forwards. The key `refund-guard-staging-openrouter` already exists. `.env.var` holds the value. Stage 11 sets it on the API Worker. Do not print that file.
- `AI_GATEWAY_TOKEN`: the gateway authentication token. The dashboard token `refund-guard-staging-ai-gateway-token` already exists. `.env.var` holds the value. Stage 11 sets it on the API Worker. The request sends it in `cf-aig-authorization` as `Bearer <token>`. Do not print that file.
- `SESSION_SIGNING_KEY`: 32 random bytes. Stage 7 sets it.
- `TURNSTILE_SECRET_KEY`: from the Turnstile widget.
- `EVAL_TOKEN`: 32 random bytes. Stage 7 sets it on the API Worker. Stage 21 also adds it as a GitHub Actions secret for `eval.yml`.
- `MCP_TOKEN`: 32 random bytes. Set it on the API Worker. Do not publish it.
- `MCP_PUBLIC_TOKEN`: the public bearer in the README. Set the same value as a secret on the API Worker. Do not put the value in `cloudflare.config.ts`.

`cf` cannot set a single secret yet. Use `npx wrangler secret put <NAME> --name refund-guard-staging-api`, or pass `--secrets-file` to `cf deploy`.

## 12. Observability

One JSON object per log line. Allowed fields:

- `ts`, `level`, `msg`, `requestId`.
- `tenantId`, `disputeId`, `stepIndex`, `seq`, `kind`, `tool`, `attempt`.
- `status`, `errorCode`, `latencyMs`, `inputTokens`, `outputTokens`, `costMicros`.

Never log the customer message, a token, a secret, or an IP address. Set `redactQueryString` to `true`.

The ledger check in [architecture.md](architecture.md), section 7.1, logs an `error` line on each failed check.

## 13. Testing

Each check in [features.md](features.md) becomes at least one test. This section says where each kind of test runs. It does not repeat the checks.

- **Unit tests, `packages/domain`.** Plain Vitest. The policy rules with their boundary values, the transition table, `backoffMs`, and the Zod schemas.
- **Runtime tests, `apps/api` and `apps/commerce`.** `@cloudflare/vitest-pool-workers`, so Durable Objects, D1, and queues run in `workerd`. The scripted planner drives every run. Fault rules and `crashAfterCommit` drive the recovery tests. The 32 disputes are not part of these tests. The Eval workflow sends them to the API.
- **Web tests, `apps/web`.** Vitest with a DOM environment. The fixtures stand in for the API. A lint rule fails any `fetch` call outside `src/services/api/http-client.ts`.
- **Test names.** Each name states the scenario and the result, such as `when two approvals arrive with the same version, then one returns 409 and the ledger holds one row`.

### 13.1 Evaluation suite (`apps/evals`)

`disputes.jsonl` holds 32 disputes. Write them before tuning the prompt. Each line has:

- `scenarioId`, `input`, and `tags`, such as `boundary`, `high_value`, `fraud`, `malformed`, `injection`.
- `expected.policyDecision`, `expected.status`, `expected.outcome`, and `expected.amountMinor` where it applies.
- `expected.items`, the exact set of line ids and claim types, or `expected.handoff: true` when the comment fights the claim.
- `tags` also include `multi_item`, `multi_box`, and `ambiguous`.
- `expected.operatorDecision` for a line that pauses. The runner applies it.

`pnpm --filter evals eval` creates an evaluation sandbox with `EVAL_TOKEN`, then posts each line to `POST /api/v1/disputes`. Every request sends `User-Agent: refund-guard-evals/1.0`. Browser Integrity Check runs on every `workers.dev` request, and it can block a default library user agent with error 1010 before the Worker runs. The command prints the metrics in [prd.md](prd.md), section 8.

The command calls the API. It exits non-zero when a score falls below its measured A/A fail line in `baseline.json`. It exits non-zero when a dispute sends two refunds. It exits non-zero when a `mustPass` dispute passed in `baseline-cases.jsonl` and now fails. A model flip, including a bad reply on one dispute, stays in the report and does not fail the job. A pull request posts the seven scores and the disputes that changed.

Set `WRITE_BASELINE=true` to start a baseline refresh. The workflow runs five live A/A runs, writes the median scores and measured low fail lines to `baseline.json`, saves the closest run's case rows, and opens a pull request. Merge that pull request to keep the new saved scores. Set `mustPass` to true only after that dispute passed on every saved run.

## 14. CI and deploy

Four GitHub workflows. The two deploy workflows stay apart, so a screen change does not redeploy the API.

- `check-and-deploy.yml` runs on every pull request and on every push to `develop`. It runs `pnpm install --frozen-lockfile`, `pnpm db:sync`, then `pnpm turbo run lint typecheck test build`.
- `deploy-api.yml` runs only after that check succeeds, and only when the push changes `apps/api`, `apps/commerce`, `packages`, `infra`, the lockfile, or itself.
  - Order: apply engine migrations, apply commerce migrations, deploy the commerce Worker, run `scripts/ensure-resources-staging.sh`, deploy the API Worker. The API Worker binds to the commerce Worker, so commerce deploys first.
  - The script creates a missing queue or the gateway. An existing resource stays as it is. A `cf` failure other than a missing resource stops the script.
  - Each deploy passes `--message <sha>`.
- `deploy-web.yml` runs only after that check succeeds, and only when the push changes `apps/web`, `packages/domain`, the lockfile, or itself. It builds and deploys the web Worker only.
- `eval.yml`. On a scored pull request, it deploys a preview and scores the 32 disputes against that API. It posts the seven scores and the disputes that changed. It fails on a code break or a score below its measured A/A fail line. It deletes the preview when the pull request closes. Nightly and on demand, it scores staging. The write input runs A/A, saves the median `baseline.json` and closest-run `baseline-cases.jsonl`, and opens a pull request.

Migration rules:

- A migration works with the code that runs now and with the code that comes next. Add a column in one release. Remove the old column in a later release.
- A Durable Object migration only adds. It runs on the first event for each object after the deploy.

The CI token has Workers Scripts Edit, D1 Edit, Queues Edit, and Account Settings Read. Stage 11 adds AI Gateway Edit before the deploy that creates the gateway. The token has an end date.

## 15. Operations

- **A run looks stuck.** Read the trace on the dispute screen. The sweeper already calls `kick()` every 5 minutes. A run that stays `RUNNING` with failed ledger checks in the logs is waiting on the commerce service. Do not close it by hand.
- **The orders list is behind.** Look for projector errors in the logs. With no errors, raise `maxConcurrency` on the events consumer, then deploy.
- **Dead-letter messages.** Read them in the dashboard. Fix the cause. The next state change of that dispute brings its index row up to date. A terminal run has no next change, so its queue row stays stale until the sandbox expires. The dispute screen still shows the true state.
- **Model provider outage.** AI Gateway moves to the fallback model. When both fail, runs fail with `RETRIES_EXHAUSTED` before any side effect.
- **A script gets error 1010.** Browser Integrity Check on `workers.dev` blocked its user agent. The request never reached the Worker, so Worker logs show nothing. Send a descriptive `User-Agent`, such as `refund-guard-smoke/1.0`.
- **Demo abuse.** Lower the sandbox limits or the demo budget, then deploy.
- **Bad release.** Roll back to the previous Worker version. A rollback does not undo a migration, so migrations stay backward compatible.
- **Data loss in the engine database.** Restore with D1 Time Travel. It covers the last 30 days. Sandboxes live for 24 hours, so a restore to any recent point is enough.

## 16. Items to verify before the build

- The `cf` builder names and option shapes in sections 11.2 and 11.3, against the installed package.
- The AI Gateway endpoint path and the authentication header for the chosen provider.
- Structured output support for the chosen agent model.
- The `_headers` file support for the web Worker static assets.
