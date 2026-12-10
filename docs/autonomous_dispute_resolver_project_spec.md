# Project Specification: Stateful Tool-Calling Workflow Engine with Human-in-the-Loop Recovery

## 1. Objective & Context
Build a production-grade **Autonomous E-Commerce Order & Refund Dispute Resolver** designed to showcase core AI Systems Engineering capabilities without relying on Retrieval-Augmented Generation (RAG) or building unnecessary frontend storefront boilerplate.

**Primary Engineering Focus:**
* Bounded agent orchestration and schema-validated tool execution.
* Persistent state machines with deterministic checkpointing and crash recovery.
* Idempotent side-effect execution under network timeouts and downstream API failures.
* Human-in-the-Loop (HITL) interrupt and resume workflows for high-risk actions.
* Automated policy compliance and failure-injection evaluation.

**Explicit Non-Goals (Out of Scope):**
* Building a full-blown e-commerce storefront, shopping cart, product catalog, or checkout flow. All upstream e-commerce, shipping carrier, and fraud signals are modeled as deterministic, seeded mock backend services.

---

## 2. System Architecture

The system consists of four decoupled components:

1. **Seeded State & Domain Database (PostgreSQL or SQLite):**
   * **Domain Tables:** `orders`, `shipments`, `user_risk_profiles`, `refund_ledger` (pre-populated with 15–20 edge-case scenarios).
   * **Orchestration Tables:** `dispute_runs` (tracking run status, current step, policy flags, and final outcome) and `step_logs` (append-only audit log of every LLM decision, tool input, tool output, latency, token usage, and checkpoint).
2. **Mock Domain Tools (Deterministic Services with Fault Injection):**
   * Exposed as strongly typed tool functions / internal HTTP endpoints with toggleable chaos flags (`simulate_timeout`, `return_500`, `schema_drift`) to test resilience.
   * **Read Tools:**
     * `get_order(order_id)` — retrieves line items, purchase timestamp, and item monetary value.
     * `get_shipment_tracking(tracking_id)` — verifies delivery status, carrier delay events, or damage flags.
     * `get_user_risk_profile(user_id)` — returns account age, 30-day return frequency, and fraud risk tier (`LOW`, `MEDIUM`, `HIGH`).
   * **Mutating Tools (Side-Effect Bearing):**
     * `execute_refund(order_id, amount, idempotency_key)` — writes to `refund_ledger` only if `idempotency_key` has not been committed.
     * `create_replacement(order_id, idempotency_key)` — creates a replacement shipment record idempotently.
3. **Agent Orchestrator & State Machine (Core Deliverable):**
   * Accepts an unstructured dispute event (`dispute_id`, `order_id`, `user_id`, `customer_message`, optional claim metadata).
   * Executes a bounded tool-calling loop (hard limit: `max_steps = 6`) enforcing strict runtime schema validation (e.g., Pydantic/Zod) on every model output and tool argument.
   * Enforces deterministic policy guardrails before any mutating tool runs:
     * **Auto-Approve:** Valid lost/damaged claim, `amount <= $100`, and `risk_tier == "LOW"`.
     * **HITL Interrupt:** `amount > $100` OR `risk_tier == "MEDIUM"` → transitions run state to `AWAITING_APPROVAL`, persists state, emits webhook/queue event, and halts execution.
     * **Auto-Deny / Escalate:** Delivered > 14 days ago with no carrier exception and `risk_tier == "HIGH"`.
4. **Minimal Operator Console & Replay Harness:**
   * Lightweight single-page dashboard (or API + Slack/Webhook integration) displaying active/paused disputes, full step-by-step execution traces, and **Approve / Reject** triggers (`POST /disputes/{id}/resume`) to resume paused state machines.

---

## 3. State Machine & Reliability Requirements

| State | Description | Allowed Transitions |
| :--- | :--- | :--- |
| `PENDING` | Dispute ingested and persisted; awaiting worker pickup. | `RUNNING` |
| `RUNNING` | Agent actively planning and executing validated tool calls. | `RUNNING`, `AWAITING_APPROVAL`, `COMPLETED`, `FAILED` |
| `AWAITING_APPROVAL` | Paused before a high-risk mutating action; awaiting human decision. | `RUNNING` (on approval), `COMPLETED` (on rejection/manual close) |
| `COMPLETED` | Terminal state: refund issued, replacement created, or dispute denied per policy. | None (Terminal) |
| `FAILED` | Terminal state: max step budget exceeded, unrecoverable schema error, or exhausted retries. | None (Terminal) |

**Key Reliability Invariants:**
* **Step-Level Checkpointing:** Every completed tool call is committed to `step_logs` before invoking the next LLM turn. If the worker crashes mid-run, restarting the run reconstructs context from `step_logs` without re-executing prior steps.
* **Idempotency Guarantees:** Mutating tools require a deterministic `idempotency_key` formatted as `{dispute_id}:{action_type}:{step_index}`. Duplicate invocations return the original committed result without creating duplicate ledger entries.
* **Retry & Backoff Policy:** Transient downstream tool failures (`500`, `429`, network timeouts) trigger exponential backoff with jitter (up to 3 retries) before transitioning to `FAILED` or escalating.

---

## 4. Phased Implementation Plan

* **Phase 1 — Policy Rules & Tool Contracts:** Define formal JSON schemas for all 5 tools, deterministic business rules, and the seeded dataset covering normal, boundary (`$100`), high-value (`$450`), fraudulent, and malformed scenarios.
* **Phase 2 — Persistent State Machine & Orchestrator:** Implement the bounded LLM tool-calling loop, schema validation, database checkpointing, and state transitions (`PENDING` → `RUNNING` → `AWAITING_APPROVAL` → `COMPLETED` / `FAILED`).
* **Phase 3 — Idempotency & Chaos/Fault Injection:** Implement `idempotency_key` enforcement on mutating tools and build automated fault-injection tests (simulating worker crashes immediately after `execute_refund` commits, verifying zero double-refunds on recovery).
* **Phase 4 — Minimal Operator Review UI:** Build a single-screen trace inspector and approval queue supporting live execution, pause inspection, and human resume actions.
* **Phase 5 — Offline Evaluation Suite:** Run 25–30 test disputes through the orchestrator and measure:
  * Policy compliance rate (`100%` adherence to `$100` HITL threshold).
  * Tool argument schema accuracy and retry recovery rate.
  * Mean steps per resolution, end-to-end latency, and token cost per dispute.

---

## 5. Research Directives for Downstream Agent
When expanding this specification into a detailed technical design and implementation plan, please research and provide concrete recommendations on:
1. **Tech Stack & Orchestration Pattern:** Compare lightweight custom state-machine orchestration (Python + FastAPI + Pydantic + PostgreSQL/SQLite) vs. durable execution frameworks (e.g., Temporal, LangGraph with Postgres checkpointer, or Restate) for clean, debuggable checkpointing and HITL interrupts.
2. **Database Schema Design:** Provide exact DDL schemas for `dispute_runs`, `step_logs`, `idempotency_keys`, and the seeded mock domain tables, including concurrency locks (`SELECT FOR UPDATE` / optimistic locking) to prevent race conditions during resume webhooks.
3. **Structured Output & Error-Recovery Prompting:** Detail best practices for feeding tool validation errors or transient API failures back into the LLM context without causing infinite loops or context bloat.
4. **Chaos Testing & Evaluation Harness:** Design a concrete pytest-based fault-injection and evaluation harness with exact assertions for idempotency, crash recovery, and policy boundary enforcement.