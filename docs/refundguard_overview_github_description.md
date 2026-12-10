# RefundGuard

## GitHub Repository Description
> Deterministic state-machine workflow engine for autonomous e-commerce order and refund disputes—featuring bounded tool execution, step-level checkpointing, idempotent refunds, and human-in-the-loop approval gates.

---

## What RefundGuard Does (App Core)
At its core, **RefundGuard** is an **autonomous order and refund dispute resolver** built as a reliable workflow engine rather than a chat bot or e-commerce storefront. Given an incoming customer dispute about an order, it gathers context across order, shipment, and user risk services, enforces deterministic dollar and fraud guardrails, pauses for human approval when thresholds trigger, and executes refunds or replacements safely without duplicating side effects.

---

## How It Processes a Dispute
* **Ingests and plans:** Accepts a structured or unstructured dispute event (`dispute_id`, `order_id`, `user_id`, `customer_message`, and optional claim metadata) and executes a bounded tool-calling loop capped at `max_steps = 6` with strict runtime schema validation on every model output and tool argument.
* **Checks order, shipment, and risk signals:** Invokes strongly typed read tools to inspect line items and order value (`get_order`), delivery status, carrier delays, or damage flags (`get_shipment_tracking`), and account age, 30-day return frequency, and fraud risk tier (`LOW`, `MEDIUM`, `HIGH`) (`get_user_risk_profile`).
* **Applies deterministic policy guardrails before side effects:**
  * **Auto-Approve:** Valid lost or damaged claim where `amount <= $100` and `risk_tier == "LOW"`.
  * **Human-in-the-Loop (HITL) Interrupt:** `amount > $100` OR `risk_tier == "MEDIUM"` → transitions run state to `AWAITING_APPROVAL`, persists state, emits a webhook/queue notification, and halts execution until an operator approves or rejects (`POST /disputes/{id}/resume`).
  * **Auto-Deny / Escalate:** Delivered more than 14 days ago with no carrier exception and `risk_tier == "HIGH"`.
* **Executes idempotent side effects:** When a refund (`execute_refund`) or replacement shipment (`create_replacement`) is authorized, it commits the action using a deterministic idempotency key (`{dispute_id}:{action_type}:{step_index}`) so retries or worker restarts never create duplicate ledger entries or double payouts.

---

## Reliability & Operator Visibility
* **Step-level checkpointing & crash recovery:** Tracks run lifecycle states (`PENDING`, `RUNNING`, `AWAITING_APPROVAL`, `COMPLETED`, `FAILED`) in `dispute_runs` and commits every tool call, input, output, latency, and token count to an append-only audit log (`step_logs`) before invoking the next LLM turn. If a worker crashes mid-run, restarting reconstructs context from `step_logs` without re-executing completed steps.
* **Resilience under faults & chaos testing:** Retries transient downstream failures (`500`, `429`, network timeouts) using exponential backoff with jitter (up to 3 retries) and includes toggleable fault-injection flags (`simulate_timeout`, `return_500`, `schema_drift`) to verify recovery invariants.
* **Operator console & audit trace:** Provides a lightweight single-page dashboard and API to inspect active and paused disputes, review step-by-step execution traces and idempotency keys, and trigger **Approve / Reject** resume decisions.