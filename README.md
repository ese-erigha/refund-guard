# RefundGuard

RefundGuard runs one refund dispute at a time for a sandbox shop.

- The visitor picks the item and the reason. A comment is optional.
- The model reads the order, the box, and the customer. Code decides the refund.
- A small claim with matching records can refund at once. A large or unclear claim waits for a person.
- A person uses the website. An agent uses MCP.
- A visitor does not need an account.

The public site, the scores, and MCP run on staging.

- Public site: https://refund-guard-staging-web.ese-erigha.workers.dev
- Scores: https://refund-guard-staging-web.ese-erigha.workers.dev/evals
- MCP: `POST https://refund-guard-staging-api.ese-erigha.workers.dev/mcp`

## Contents

- [What the app does](#what-the-app-does)
- [Try the public site](#try-the-public-site)
- [How a claim becomes a decision](#how-a-claim-becomes-a-decision)
- [The policy rules](#the-policy-rules)
- [Architecture](#architecture)
- [What the app stores](#what-the-app-stores)
- [MCP](#mcp)
- [Scores](#scores)
- [When the app stops](#when-the-app-stops)
- [Tokens](#tokens)
- [Run the screens on your machine](#run-the-screens-on-your-machine)
- [Layout](#layout)

## What the app does

A person opens the site. A short check runs. The app then builds a private shop for that visit. That private shop is a sandbox. Nobody else can see it.

The home list shows seven orders. Each row names the items, the placed date, the total, and the status. A delivered box shows Delivered, a vertical bar, and the date. A lost box shows Lost. The whole row opens the order.

The person checks an item and picks Lost, Damaged, or Other. The case page then shows each lookup and the ending. The amount comes from the price on the order. The model never supplies an amount.

An agent can use the same shop through MCP. MCP is a tool protocol. The website does not use it. The MCP section shows the public token and the call order.

Start over throws the sandbox away and builds a new one. The sandbox also ends after 24 hours.

## Try the public site

1. Open the public site.
2. Wait until the orders list appears.
3. Open the Blue ceramic mug.
4. Check the mug. Pick Lost. A comment is optional.
5. Choose Send.
6. Read each lookup. The case ends as Refunded $42.00.

The home list shows the seven shop orders.

![The orders list with item, placed date, total, and status](docs/screenshots/orders.png)

The mug form asks for the item and the reason.

![The lost mug form with the item checked and the reason Lost](docs/screenshots/order.png)

A lost mug for a low-risk customer refunds $42.00.

![The refunded mug case with each lookup and the refund](docs/screenshots/refund.png)

The Brass lamp is $450.00. That amount is over the $100.00 limit, so the case waits.

1. Open the Brass lamp.
2. Check the lamp. Pick Lost.
3. Choose Send.
4. Read the review note.
5. Choose Approve or Reject.

![The lamp case waiting for a person, with the review note](docs/screenshots/review.png)

Other orders show the other endings.

- The Wool coat is a high-risk claim long after delivery. The rules deny it.
- The two cups share a name. A lost claim on one cup waits, because the shipping note does not match.
- The lamp and the mug shipped in different boxes. Check both items to see a two-item case.
- Demo options can make the first lookup fail, or stop the case after the refund and continue it. The refund still goes out once.

The compare page is https://refund-guard-staging-web.ese-erigha.workers.dev/compare. It shows the same lamp claim twice. On the left, the model paid. On the right, the rules waited.

## How a claim becomes a decision

The form stores the claim before the box is read. The model can say when a comment fights that claim. The model cannot change the claim, pick the amount, or send the money.

```text
Visitor
  |
  |  one order, one claim
  v
Public site
  |
  |  POST /api/v1/disputes
  v
API
  |
  |  store the form claim
  v
DisputeRun
  |
  +-- read the order
  +-- read each claimed box
  +-- read the customer
  +-- match the comment to the claim
  v
Policy rules
  |
  +-- refund now
  +-- wait for a person
  +-- deny
```

`anthropic/claude-haiku-5.5` plans the lookups and writes the review note. Temperature is 0. The rules come from a short policy PDF. Sandbox creation reads that PDF and keeps the numbers only when they match the document.

When a case waits, the same page asks the visitor to approve or reject. Approve sends the amount already decided. A second click does not pay twice. Reject needs a reason. No money moves.

The engine writes each step before it calls a tool. A crash repeats the open step with the same key. One dispute causes at most one refund.

## The policy rules

The decision code reads the extracted policy. The demo document sets a $100.00 limit and a 14-day window.

The engine checks the rules in this order. The first rule that matches decides.

- The order does not belong to that customer. The claim is denied.
- The order has no refundable balance. The claim is denied.
- The customer is high risk, every claimed box was delivered more than 14 days ago, and the carrier logged no exception. The claim is denied.
- The customer is high risk. A person must decide.
- The currency is not USD. A person must decide.
- The amount is more than $100.00, or the customer is medium risk. A person must decide.
- Every item has evidence, the customer is low risk, and the amount is $100.00 or less. The refund goes out.
- Every other case waits for a person.

A lost item has evidence when its box is lost, or when the carrier logged an exception. A damaged item has evidence when its box has a damage report. An other item never has evidence.

When the comment names a different item or a different problem, the run reads the boxes, then waits for a person. The policy does not run on that path.

An amount of exactly $100.00 can refund at once. An amount of $100.01 needs a person.

## Architecture

Four programs do the work. One Worker owns every public route.

```text
Public browser --------+
MCP client, with token +--> API Worker (apps/api)
                                |
         +----------------------+----------------------+
         |                      |                      |
         v                      v                      v
   Engine D1              Commerce D1            DisputeRun
   sandboxes              orders, boxes          one object
   policy, index          risk, refunds          per dispute
                                ^
                                |
                          SpendGuard
                          daily budget
                          and run cap
```

The request paths stay separate.

```text
Visitor --> apps/web ----+
                         |  /api/v1
                         v
                   apps/api ---- D1, DisputeRun, SpendGuard
                         |
                         |  model call
                         v
                   AI Gateway ---- anthropic/claude-haiku-5.5

Agent ----> POST /mcp ---+
                         |  Bearer token
                         v
                   apps/api ---- same shop, same cases
```

- `apps/web` is the public site. Vite dev answers `/api/v1` from fixtures. Staging calls the API.
- `apps/api` is one Worker. It serves the shop routes, the cases, MCP, the events consumer, and the scheduled jobs. It serves no screens.
- `apps/commerce` is the mock shop. A service binding reaches it. It has no public route.
- `apps/evals` sends the 32 disputes to the API. Visitors do not run it.

`packages/domain` owns the closed sets, the limits, the model id, and the policy engine. `packages/db` owns the engine tables.

A stuck-run job runs every 5 minutes. It wakes a case that stopped moving. A cleanup job runs on the cron `0 3 * * *`. It deletes an expired sandbox.

## What the app stores

Money is an integer in minor units. A timestamp is an integer in epoch milliseconds.

The engine database is `refund-guard-staging-db`. It stores three groups.

- Each sandbox, with its expiry, in `tenant`.
- The policy document for that sandbox.
- The dispute index, which is a copy of each case status.

The commerce database is `refund-guard-staging-commerce-db`. It stores the shop.

- Each order and its lines.
- Each shipment and its events.
- The customer risk profile.
- The refund ledger, the replacement rows, and the idempotency keys.
- The fault rules for a demo lookup.

D1 is SQLite on Cloudflare. Each `DisputeRun` object stores its own run, step log, and outbox. The source of truth for one case is that object. The dispute index can lag by seconds.

The events queue is `refund-guard-staging-events`. It carries state events from each case to the dispute index.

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

Start a sandbox:

```bash
curl -sS https://refund-guard-staging-api.ese-erigha.workers.dev/mcp \
  -H "Authorization: Bearer 42c95d0fff7a4dda81393bf299cdc61a42453df78d685268dd878f6b2da566b5" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"start_sandbox","arguments":{}}}'
```

List the orders. Use the token from `start_sandbox`.

```bash
curl -sS https://refund-guard-staging-api.ese-erigha.workers.dev/mcp \
  -H "Authorization: Bearer 42c95d0fff7a4dda81393bf299cdc61a42453df78d685268dd878f6b2da566b5" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_orders","arguments":{"sandboxToken":"<sandbox token>"}}}'
```

File the lost mug claim. Use `userId` from `read_order`.

```bash
curl -sS https://refund-guard-staging-api.ese-erigha.workers.dev/mcp \
  -H "Authorization: Bearer 42c95d0fff7a4dda81393bf299cdc61a42453df78d685268dd878f6b2da566b5" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"file_claim","arguments":{"sandboxToken":"<sandbox token>","orderId":"order-lost-mug","userId":"user-low","customerMessage":"","claim":{"remedy":"REFUND","items":[{"lineId":"mug","claimType":"LOST"}]}}}}'
```

The body is JSON-RPC 2.0. The methods are `initialize`, `tools/list`, and `tools/call`. This server accepts `POST` JSON. It does not open a stdio process.

- `start_sandbox` takes no argument. It returns a sandbox token.
- `list_orders` takes `sandboxToken`. It returns the seven shop orders.
- `read_order` takes `sandboxToken` and `orderId`. It returns the lines and the box status.
- `file_claim` takes `sandboxToken`, `orderId`, `userId`, and `claim`. A comment is optional.
- `read_case` takes `sandboxToken` and `disputeId`. It does not wait for the case to finish.
- `list_cases` takes `sandboxToken`. It returns the cases in that sandbox.
- `decide_case` takes `sandboxToken`, `disputeId`, `decision`, and `expectedVersion`. A reject needs a reason. A handoff approve can name the lines.

Each tool result includes `content` with the answer text. It also includes `sandboxToken`, `orders`, `order`, `cases`, and `dispute`. A bad request sets `isError` to true.

A missing or wrong bearer token returns 401 and "The MCP token is wrong." When both MCP values are empty, the response is 401 and "The MCP token is not set." The public site stays up. `MCP_TOKEN` is the operator token. It does not use the public cap. It is not in this repo.

## Scores

The scores page shows one saved check. The check sent 32 disputes to the API.

![The scores page with the newest saved run](docs/screenshots/scores.png)

The evaluation process has three parts.

- The golden set is `apps/evals/disputes.jsonl`. It holds 32 disputes. Each line stores the order, the claim, and the expected decision. A handoff means the system stops and a person must choose the items.
- The baseline is `apps/evals/baseline.json`. It stores the median for each score and the measured A/A fail lines. `apps/evals/baseline-cases.jsonl` stores one representative row per dispute.
- A pull request deploys a copy of the API and sends the 32 disputes to that copy. The job gates regression scores against the measured A/A fail lines and fails when a passing regression case fails. Capability scores and flips stay visible but do not fail the job by themselves.

The longer method is in [docs/evaluation.md](docs/evaluation.md) and [docs/evaluation-playbook.md](docs/evaluation-playbook.md).

The dispute file is here:

- https://github.com/ese-erigha/refund-guard/blob/develop/apps/evals/disputes.jsonl

The values below come from the saved median baseline after five live staging A/A runs. Read [the full A/A report](apps/evals/aa-report.json) for all five runs, score ranges, and case flips.

| Overall score | Result | Meaning |
| --- | ---: | --- |
| Policy compliance | 96.9% (31/32) | The decision matched the expected rule. |
| Duplicate refunds | 0 | No dispute sent two refunds. |
| Schema validity | 100% (32/32) | Every reply had the required shape. |
| Item match | 59.4% (19/32) | The proposed items matched the claim. |
| Handoff | 62.5% (20/32) | The case went to a person when expected. |
| Brief grounding | 18.2% | The review note matched the shop records. |
| Policy extraction | Recomputed by the live evaluator | The API extraction is compared with the canonical policy for each sandbox. |

The regression suite is the pull request gate. It has 10 disputes. Policy compliance is 100%, duplicate refunds are 0, schema validity is 100%, item match is 90%, and handoff is 100%. Policy extraction will be shown from the next live A/A baseline refresh; its earlier 100% was hardcoded and should not be treated as a measured score.

The capability suite has 22 disputes. Policy compliance is 95.5%, duplicate refunds are 0, schema validity is 100%, item match is 45.5%, and handoff is 45.5%. These scores show current gaps. They do not block a pull request by themselves.

The scores page shows the saved median baseline. It does not update from a pull request check. The regression target is 100% policy compliance and 0 duplicate refunds.

A model flip does not fail the job unless that dispute is marked must-pass. The pull request comment lists each dispute that changed. A code check still fails the job. A dispute that sends two refunds is a code check.

Reprint the check from the repo root. Set `EVAL_TOKEN` in the shell. Do not commit it.

```bash
EVAL_TOKEN="$EVAL_TOKEN" \
EVAL_MODE=live \
pnpm --filter evals eval
```

The command stops when a score falls more than 0.02 below `apps/evals/baseline.json`. It also stops when a dispute sends two refunds. It also stops when a must-pass dispute passed in the saved file and now fails.

The eval sends the header `X-Eval-Token`. A matching `EVAL_TOKEN` skips the visitor check and the run cap. The value is a Worker secret and a GitHub Actions secret. It is not in this repo.

## When the app stops

- The visitor check does not load: "The visitor check did not load."
- The server rejects the check: "The visitor check failed."
- The sandbox cannot open: "The sandbox could not be opened."
- A missing order: "This order was not found."
- A missing page: "This page was not found."
- A missing or invalid sandbox token returns 401 and "The sandbox token is invalid."
- An expired sandbox token returns 401 and "The sandbox token is expired."
- More than 30 sandbox starts in one minute, from one IP, returns 429.
- The sandbox start limit: "The sandbox start limit is spent."
- One sandbox can start 50 cases. The next case returns 429 and "The sandbox run cap is spent."
- The public MCP cap: "The hourly limit is reached."
- A missing MCP sandbox token: "The sandbox token is missing."
- A missing MCP order: "The order was not found."
- A missing MCP case: "The dispute was not found."

A waiting case is HTTP 200. The body carries the review note and the decision controls.

## Tokens

Do not commit a token. Logs omit the customer message, `OPENROUTER_API_KEY`, `AI_GATEWAY_TOKEN`, `SESSION_SIGNING_KEY`, `EVAL_TOKEN`, `TURNSTILE_SECRET_KEY`, `MCP_TOKEN`, `MCP_PUBLIC_TOKEN`, and the visitor IP.

- A visitor needs no account. The visitor token is the Turnstile token. The browser sends it as `turnstileToken` in the JSON body of `POST /api/v1/sandboxes`.
- `TURNSTILE_SECRET_KEY` checks that token. Set it on the API Worker. The public site key is `VITE_TURNSTILE_SITE_KEY`.
- `MCP_PUBLIC_TOKEN` is the public bearer above. It allows 30 tool calls an hour. Set the same value on the API Worker.
- `MCP_TOKEN` is the operator bearer for `POST /mcp`. It does not use the public cap. Do not publish it. Set it on the API Worker.
- `EVAL_TOKEN` protects the score command from the visitor check. Send the header `X-Eval-Token`. Set the same value on the API Worker and in GitHub Actions.
- `OPENROUTER_API_KEY` pays for the model. Visitors never send it. Set it on the API Worker.
- `AI_GATEWAY_TOKEN` is the model gateway token. Set it on the API Worker.
- `SESSION_SIGNING_KEY` signs the sandbox token. Set it on the API Worker.

## Run the screens on your machine

You need Node.js 22.18 or later, and pnpm. The repo pins pnpm 10.32.1.

```bash
pnpm install
pnpm --filter web dev
```

The public site listens on port 5173. In dev, `/api/v1` comes from fixtures. The screens do not call staging.

```bash
pnpm lint
pnpm typecheck
pnpm test
```

## Layout

```text
apps/web          public screens
apps/api          Worker, routes, MCP, cases
apps/commerce     mock shop
apps/evals        score command and the dispute list
packages/domain   closed sets, limits, model id, policy
packages/db       engine tables and repositories
infra/migrations  SQL files
docs              the longer map
```

The longer notes are [docs/architecture.md](docs/architecture.md), [docs/prd.md](docs/prd.md), [docs/tech-spec.md](docs/tech-spec.md), [docs/user_walkthrough.md](docs/user_walkthrough.md), and [docs/evaluation.md](docs/evaluation.md).
