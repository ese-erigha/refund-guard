# RefundGuard

The demo is https://refund-guard-staging-web.ese-erigha.workers.dev.

Open that address. A short check runs, then you get a private shop. Open an order, pick the item, and pick the reason. The case page shows each lookup and the ending.

A person uses the website. An agent uses MCP.

- MCP: `POST https://refund-guard-staging-api.ese-erigha.workers.dev/mcp`

The visit is written in [docs/user_walkthrough.md](docs/user_walkthrough.md).

## How it is built

The system map is in [docs/architecture.md](docs/architecture.md), section 3.

The model proposes a resolution. Code decides the refund. A person approves a case that is over the limit or unclear.

## Evaluation

A pull request deploys a copy of the API and sends the 32 disputes to that copy. The job fails when a score drops by more than 0.02 below the saved report. The saved report is the lowest score from the API runs of this code. The comment also lists each dispute that changed. A model flip does not fail the job unless that dispute is marked must-pass.

The saved report is:

- Policy compliance: 0.1
- Duplicate side effects: 0
- Schema validity: 0.6
- Item match: 0.06666666666666667
- Handoff: 0.7333333333333333
- Brief grounding: 0.6666666666666666
- Policy extraction: 1

## MCP

MCP lets an agent use the same shop as the website. The endpoint is `POST /mcp` on the API. The website does not call it.

The public token is `42c95d0fff7a4dda81393bf299cdc61a42453df78d685268dd878f6b2da566b5`. Send it as `Authorization: Bearer` and that value. Every caller of this token shares one cap of 30 tool calls an hour. `tools/list` and `initialize` do not count. A call over the cap returns 429. Set the same value as the `MCP_PUBLIC_TOKEN` secret on the API Worker.

The whole system uses MCP in this order.

```text
Agent
  |
  |  Authorization: Bearer <public token>
  v
POST /mcp
  |
  +-- initialize
  +-- tools/list
  +-- tools/call  start_sandbox
  +-- tools/call  list_orders     sandboxToken
  +-- tools/call  read_order      sandboxToken, orderId
  +-- tools/call  file_claim      sandboxToken, orderId, userId, claim
  +-- tools/call  read_case       sandboxToken, disputeId
  +-- tools/call  decide_case     sandboxToken, disputeId, decision, expectedVersion
```

Call `start_sandbox` first. Then call `list_orders`. Then call `file_claim`. Then call `read_case` until the case waits or finishes. When the case waits, call `decide_case`.

List the tools:

```bash
curl -sS https://refund-guard-staging-api.ese-erigha.workers.dev/mcp \
  -H "Authorization: Bearer 42c95d0fff7a4dda81393bf299cdc61a42453df78d685268dd878f6b2da566b5" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

The body is JSON-RPC 2.0. The methods are `initialize`, `tools/list`, and `tools/call`. This server accepts `POST` JSON. It does not open a stdio process.

Each tool result includes `content` with the answer text. It also includes `sandboxToken`, `orders`, `order`, `cases`, and `dispute`. A bad request sets `isError` to true.

A missing or wrong bearer token returns 401 and "The MCP token is wrong." When both MCP values are empty, the response is 401 and "The MCP token is not set." The public site stays up. `MCP_TOKEN` is the operator token. It does not use the public cap. It is not in this repo.

## Tests

Run the unit tests:

```bash
pnpm turbo run test
```
