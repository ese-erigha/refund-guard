# RefundGuard agent instructions

## RefundGuard monorepo

RefundGuard runs one dispute at a time for a sandbox shop. The model proposes. Code decides the refund. One pnpm workspace. Turborepo runs the apps.

**Apps**

- `apps/web` — React + Vite. The demo screens. Vite dev answers `/api/v1` from fixtures. The browser calls the API Worker in production.
- `apps/api` — Hono. The API Worker. `cloudflare.config.ts` is the Worker config. It serves no screens. It owns `DisputeRun`, `SpendGuard`, and the events consumer.
- `apps/commerce` — the mock shop. A service binding reaches it. It has no public route.

**Docs**

- [docs/architecture.md](docs/architecture.md) — system map. Do not copy that tree into this file.
- [docs/prd.md](docs/prd.md) — behavior and policy.
- [docs/tech-spec.md](docs/tech-spec.md) — schemas, contracts, and config.
- [docs/delivery.md](docs/delivery.md) — the build order. [docs/delivery-web.md](docs/delivery-web.md) — the screens.

### Tooling

- **pnpm** + **Turborepo**. Never npm or yarn. The workspace is `apps/*` and `packages/*`.
- The CLI for Workers is **cf**. Do not add Wrangler, `wrangler.toml`, `wrangler.json`, or `wrangler.jsonc`.
- Staging is the only environment. Name each resource `refund-guard-staging-<role>`, such as `refund-guard-staging-db` and `refund-guard-staging-ai-gateway`.
- `turbo run test` and `turbo run typecheck` depend on `^build`, so a shared package is built before an app imports `dist`.

### SQL

Money is an integer in minor units. Timestamps are integers in epoch milliseconds. The caller sets `updated_at`. The SQL sets no default. Do not store those times as text.

`packages/db` holds the Drizzle tables and the repositories for the engine database. One repository class serves one table. A method names one action. Do not pass a whole row into one update. The commerce Worker keeps its own repositories.

`infra/migrations/engine` holds the sandboxes, the policy document, and the dispute index. `infra/migrations/commerce` holds the shop. `pnpm db:sync` checks that each journal lists its files. It changes nothing when the journal is already in sync.

Name a folder, a database, and a binding for what it stores. Do not use `control`, `data`, `common`, `manager`, or `helper` as a name.

### Web

- The web app calls `fetch` only in `apps/web/src/services/api/http-client.ts`.
- It imports types and closed sets from `packages/domain`, never from `apps/api`.
- It has no binding to D1, a queue, a Durable Object, or any other store.
- Vite dev keeps the fixture routes. Do not remove them. Production calls the API origin from the public config.

### API

`apps/api/src/app.ts` mounts CORS, the controllers, and `POST /mcp`. It holds no business rules. CORS allows `WEB_ORIGIN` only.

```text
apps/api/src/domain/<group>/
  <group>.controller.ts
  usecases/<action>.usecase.ts
```

A controller parses the request and calls one use case. A use case decides, then calls a repository. The controller does not query a store.

`packages/domain` owns the closed sets, the limits, the model id, and the policy engine. Its package name is `refund-guard-domain`. Do not copy those sets into an app.

The model never calls a mutating tool. It never supplies an amount or an idempotency key.

Call a Workers binding method on its object. Do not pass `fetch`, `batch`, `upsert`, or another binding method into a function. A detached method throws `Illegal invocation`.

### Conventions

- A function does one job. The exported function calls one named function per step, in order. Each step stays in the same file. Do not put the whole action in one function. Do not put each step in its own file.
- An expected failure returns the action result. The caller returns that result and stops.
- Name a function for the action. Do not name it `process` or `handle` when the action has a real name.
- A closed set is a const object. Derive the type with `(typeof SET)[keyof typeof SET]`. A comparison, a return, and an assignment use the member. Do not write that member as a string literal. Do not add a TypeScript enum. A set that exists only in one file gets a const object in that file.
- Build the object, name it, then pass that name. Do not write an object literal in the argument list. A Zod schema and a Worker config stay in place.
- Write `async` functions and use `await`. Do not use `.then`, `.catch`, or `new Promise`.
- When the calls do not depend on each other, run them with `Promise.all`. When one result feeds the next call, use one `await` per statement and name the result.

```typescript
// BAD
if (status === 'running') { ... }
await saveRun({ id, status: 'running', updatedAt: now })
const order = await readOrder(id)
const risk = await readRisk(id)

// GOOD
if (status === RUN_STATUS.RUNNING) { ... }
const row: SaveRunInput = { id, status: RUN_STATUS.RUNNING, updatedAt: now }
await saveRun(row)
const [order, risk] = await Promise.all([readOrder(id), readRisk(id)])
```

### REST

The public prefix is `/api/v1`. `GET /health` stays at the root. JSON fields are camelCase. An error body is `{ "error": { "code", "message" } }`.

- `200` for a read, a repeated dispute, and a resume.
- `201` for a sandbox create and a reset.
- `202` for a new run.
- `400` for a bad request.
- `401` for a missing, invalid, or expired token.
- `404` for an unknown dispute, scenario, or route.
- `409` for a conflict.
- `429` for a rate limit or the sandbox cap.
- `500` for an unexpected failure. The body holds a request id and no internal detail.

### Repo policy

- Do not commit secrets. Logs omit the customer message, `OPENROUTER_API_KEY`, `AI_GATEWAY_TOKEN`, `SESSION_SIGNING_KEY`, `EVAL_TOKEN`, `TURNSTILE_SECRET_KEY`, `MCP_TOKEN`, `MCP_PUBLIC_TOKEN`, and the visitor IP. Do not commit `.env.var`.
- **Do not commit or push** unless the user asks in that message.
- **Do not deploy.** A push to `develop` runs the check. A green check deploys. Forbidden unless the user asks: `cf deploy`, `git push`.
- Do not mention another product in rules, skills, comments, or workflow names.

## Rule maintenance

This file contains standing orders. `docs/architecture.md`, `docs/prd.md`, and `docs/tech-spec.md` are the map. Update this file only for durable policy. Do not refresh it on every code change.

### Update this file in the same change when

- You add or remove an app or shared package. Change one line only.
- You change how migrations, deploys, secrets, or required env work.
- You add a convention every agent task must follow.
- The same agent mistake happens more than once and this file does not cover it.

Keep the change small. Do not paste the route list, the D1 columns, or a directory tree into this file.

### Do not update this file when

- You add a use case, a SQL file, a Drizzle column, or a repository method.
- The detail already belongs in `docs/architecture.md`, `docs/prd.md`, or `docs/tech-spec.md`.

When you add or remove an app, package, or data store, update [docs/architecture.md](docs/architecture.md). That file owns the tree. This file points at it. A schema or contract change belongs in [docs/tech-spec.md](docs/tech-spec.md). A build-order change belongs in [docs/delivery.md](docs/delivery.md).

## Simple English

Write plain English that a smart reader outside the field understands on one read. The rules follow [ASD-STE100](https://www.asd-ste100.org/) Simplified Technical English. Source: the system prompt in [AminBlg/SimpleEnglish](https://github.com/AminBlg/SimpleEnglish/blob/main/prompts/system-prompt.md).

Two registers exist. Each has its own rules. Do not apply these rules to code, to a comment that quotes code, or to marketing copy the user asks for.

### The reply

Every chat reply follows these rules, in every mode.

- Answer in prose by default. Use a label line or a list only when the content has that shape. The shapes are separate blocks, three or more parallel items, and steps in order.
- Do not use bold. A code block is legal when the reader must copy it.
- The first sentence gives the answer or the result. Do not restate the question.
- Do not use an em dash. Name the relation (`because`, `but`, `for example`) or write two sentences.
- Define a concept term in a few words the first time you use it. Example: idempotent (safe to run twice). Do not define a product name.
- Do not use a contraction. Do not open with "Certainly" or "Great question". Do not close with "I hope this helps" or "Let me know".
- Do not shorten a quoted error, a security warning, or a confirmation before a destructive action.

Before: The failure stems from control-plane leader election during pod churn — nothing to worry about!

After: The pods restarted and the queue lost its leader for a short time. It recovered without help. You do not have to do anything.

### The document

Apply these rules to documentation, a README, a runbook, an error message, release notes, a report, and a commit message.

Do not change code, an identifier, a command, a file path, a quoted error, a product name, or a fact.

- Procedural text tells the reader what to do. Use the imperative. Use 20 words or less in a sentence. Put one instruction in each sentence.
- Descriptive text explains. Use a simple tense. Use 25 words or less in a sentence. Give one topic to each paragraph. Use six sentences or less.
- Write the condition first, then a comma, then the command. Example: "If the build fails, read the log."
- Use a simple tense and the active voice. Write "completed", not "has completed". Do not put an "-ing" verb after a comma. Name the actor. Example: "You run the migration."
- The allowed modals are `can`, `will`, and `must`. Do not use `should`, `would`, `may`, `might`, or `could`.
- Use complete grammar. Do not use a contraction. Keep the articles. Keep "that".
- Do not use a semicolon or an em dash.
- One word has one meaning in the whole document. Use `configuration` for config, settings, and options. A noun chain has three words at most.
- Define a concept term at first use, in under ten words, one term in each sentence. Do not define a product name, a standard name (Postgres, S3, HTTP), or the tool the document is about.
- Name the host, the flag, or the prior step that a command depends on.
- State the fact. Delete `simply`, `seamlessly`, `robust`, `powerful`, `comprehensive`, `leverage`, `crucial`, "in order to", and "it is worth noting". Do not write "not just X, it is Y". Do not use a decorative triplet. Do not write "in conclusion".
- Do not use a bold lead-in, bold as emphasis, an emoji, or a heading over two sentences. A vertical list is for three or more parallel items or steps.
- A warning gives the command or the condition first, then the risk.
- Use American spelling.

### Self-check

Count the words in the three longest sentences. Split a sentence that is over the limit. Search for `'`, `has been`, `should`, `may`, `;`, `—`, `, making`, and `config`. Fix each hit.

### Strict mode

Plain is the default. When the user names STE, ASD-STE100, or compliance, also apply the dictionary to the document.

- Use `operate` for run, `do` for execute, and `show` for display.
- Use `but` for however, and `because` for since.

Say once that no tool guarantees ASD-STE100 compliance. The official dictionary is free at asd-ste100.org. The reply stays Plain in every mode.
