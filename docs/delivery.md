# Delivery

This file is the build order. It breaks the work into small stages.

- [prd.md](prd.md) is the live spec.
- [architecture.md](architecture.md) owns the design.
- [tech-spec.md](tech-spec.md) owns the schemas, the contracts, and the config.
- [features.md](features.md) lists each feature and its checks. A stage here names the features it ships. It does not repeat their checks.
- [delivery-web.md](delivery-web.md) is the screen build. A second agent follows it after stage 3. This file does not rebuild those screens.

## 1. How the build ships

The stages below are the build order and the checks. They are not separate pull requests. One agent builds the backend in one pass, from stage 3 through stage 19. Each stage keeps its local check. The scripted tests ship with the code. Do not skip a failing check.

A step marked **You** needs your Cloudflare or GitHub account. Every other step is code.

- **Local check.** `pnpm turbo run lint typecheck test build` passes. Every feature check for the stages in the pass has a passing test.
- **One push.** After that command passes, push `develop` once. A push to `develop` runs the check. A green check deploys staging. Do not push a stage on its own.
- **Staging check.** The workflow is green, and the staging checks for the shipped stages pass. When one fails, fix it and push `develop` again.
- **Evaluations.** Stages 20 and 21 start after a live staging run completes. The first good report becomes the baseline. A live failure is a prompt or a guard. It does not restart the backend.

The web agent starts after stage 3. That stage creates `apps/web`. The web agent does not need a deployed API. It uses fixtures. It edits `apps/web` only. The backend agent does not edit `apps/web` after the copy.

The tools:

- **pnpm** and **Turborepo** run `lint`, `typecheck`, `test`, and `build`. A shared package builds before an app that imports it.
- **cf** deploys each Worker from its `cloudflare.config.ts`. Do not add a Wrangler config.

The workspace starts from the template at https://github.com/ese-erigha/cloudflare-app. Stage 3 copies it in. `check-and-deploy.yml`, `deploy-api.yml`, and `deploy-web.yml` come with that copy. Later stages extend them.

- Stage 6 extends `deploy-api.yml` so it also deploys `apps/commerce` and applies both migration folders.
- Stage 10 adds `scripts/ensure-resources-staging.sh` and runs it from `deploy-api.yml` before the API deploy. Stage 11 adds the gateway to that script.
- `eval.yml` arrives in stage 21.

The screens themselves are in [delivery-web.md](delivery-web.md).

One environment, staging. Each resource name is `refund-guard-staging-<role>`.

## 2. Before the build

### Stage 1. Account and access

1. **You:** install `cf` and sign in. `cf` needs Node.js 22.18 or later.

   ```bash
   npm install --global cf
   cf auth login
   cf auth whoami
   ```

2. **You:** read the `workers.dev` subdomain in the dashboard. Write down the two future addresses.
   - `https://refund-guard-staging-web.<subdomain>.workers.dev`
   - `https://refund-guard-staging-api.<subdomain>.workers.dev`
3. **Done.** The CI token exists. It is limited to this account. It has Workers Scripts Edit, D1 Edit, Queues Edit, and Account Settings Read. It has an end date. Stage 11 adds AI Gateway Edit.
4. **Done.** GitHub holds `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
5. Leave `develop` unpushed until the local check in section 1 passes.

**Done when** `cf auth whoami` names the account, and GitHub shows both secrets.

### Stage 2. D1 databases

**Done.** Both databases exist. Do not create them again. A D1 binding needs the database id, and CI cannot commit that id.

- Engine database `refund-guard-staging-db`: `4e4372af-f7a6-42f0-9e24-45d11536afed`. It holds sandboxes, the policy document, and the dispute index. Stage 7 writes this id into the API Worker config. The migration folder is `infra/migrations/engine`.
- Shop database `refund-guard-staging-commerce-db`: `46ac473c-a1ea-468a-a421-8513767c0b1f`. Stage 6 writes this id into the commerce Worker config. The migration folder is `infra/migrations/commerce`.

The two queues are not created here. Stage 10 creates a missing queue. The gateway `refund-guard-staging-ai-gateway` already exists. Stage 11 leaves it in place and creates it only when `cf` reports `404 Not Found`. `.env.var` holds `AI_GATEWAY_TOKEN` and `OPENROUTER_API_KEY`. Stage 11 sets those two secrets on the API Worker. Do not commit `.env.var`.

## 3. The workspace

### Stage 3. Copy the template

Do not rebuild the workspace by hand. Copy https://github.com/ese-erigha/cloudflare-app into this repo. Keep `docs/`. Do not copy the template's git history.

- **Build**
  - Bring across `apps/api`, `apps/web`, `packages/domain`, `infra/migrations`, `scripts/db-sync.mjs`, the root package files, and the three workflows.
  - Rename the Workers to `refund-guard-staging-api` and `refund-guard-staging-web`.
  - Rename the domain package from `app-domain` to `refund-guard-domain`, and point the API import at that name.
  - Set `WEB_ORIGIN` to the staging web address from stage 1.
  - Leave `packages/db` out. Leave the migration journal empty. Do not add a Durable Object or a queue in this stage.
- **Local check:** `pnpm install` passes, and `pnpm turbo run lint typecheck test build` passes. `pnpm db:sync` changes no file.
- **After this copy:** the web agent can start. Do not edit `apps/web` after the copy. Do not push `develop` in this stage.
- **Staging check:** none in this stage. After the one push in section 1, `GET /health` on the API returns `{ "ok": true }`. The web home screen says the API is up.

## 4. Phase 1. Contracts and policy

### Stage 4. Domain package (F-1, F-2, F-3)

- **Build:** the closed sets, the constants, the Zod schemas, the per-item policy engine, and the transition table in `packages/domain`.
- **Local check:** the checks of F-1, F-2, and F-3.
- **Staging check:** CI is green. Nothing deploys.

### Stage 5. Policy document (F-4, F-5, F-6)

- **Build:** the policy prose fixture, the PDF renderer, the text extractor, the scripted policy parser, and the clause citation check. All of this lives in `packages/domain`. It reads PDF bytes. It does not take the prose string as an extraction input.
- **Local check:** the checks of F-4, F-5, and F-6 that do not need a deployed Worker. The PDF round trip and the `needs_review` case run here.
- **Staging check:** none. Nothing deploys.

### Stage 6. Mock commerce service (F-7, F-8)

- **Build**
  - Commerce migrations in `infra/migrations/commerce`, with the box of each order line. The template script reads one folder, `infra/migrations`. Teach `db-sync` to check `infra/migrations/commerce` and, from stage 7, `infra/migrations/engine`.
  - `apps/commerce`: `CommerceService`, the repositories, the 20 seeded scenarios, the fault rules, and the idempotent mutations
  - Extend the template `deploy-api.yml` so it applies the commerce migrations and deploys the commerce Worker before the API Worker.
  - Write the commerce database id from stage 2 into the commerce Worker config. Do not create the database.
- **Local check:** the checks of F-7 and F-8, as runtime tests.
- **Staging check:** the commerce Worker deploys with no public route. The commerce database holds the tables.

## 5. Phase 2. Run engine

### Stage 7. API sandboxes (F-9)

The web shell is W1 in [delivery-web.md](delivery-web.md). Do not build screens in this stage. `deploy-web.yml` already came from the template.

- **Build**
  - Engine migrations in `infra/migrations/engine` for `tenant`, `dispute_index`, and `policy_document`. `db-sync` checks this folder too.
  - Extend the template API. Keep `GET /health` and the error body. Add CORS for the web origin and `POST /api/v1/sandboxes` with `X-Eval-Token`. Sandbox creation renders the policy PDF, extracts it, stores the confirmed policy, and seeds the 20 scenarios through `CommerceService`.
  - Extend `deploy-api.yml` so it applies the engine migrations, then deploys the API Worker after the commerce Worker.
  - Write the engine database id from stage 2 into the API Worker config. Do not create the database.
- **Local check:** the checks of F-9.
- **You, after the develop push:** generate `SESSION_SIGNING_KEY` and `EVAL_TOKEN` when you do not hold them yet. Each value is 32 random bytes. Set both on the API Worker. Keep them in a password manager. Do not commit them. `EVAL_TOKEN` becomes a GitHub Actions secret in stage 21.
- **Staging check:** the staging web address shows the API health result. A curl with `X-Eval-Token` creates a sandbox and returns a token.

### Stage 8. Dispute runs with the scripted planner (F-10, F-11, F-12, F-14)

- **Build**
  - `DisputeRun` with its SQLite migrations, the state machine, and the alarm handler
  - The bounded agent loop, the argument guards, and the scripted planner, for one-box orders
  - The append-only step log
  - `POST /api/v1/disputes`, `POST /api/v1/scenarios/:scenarioId/runs`, and `GET /api/v1/disputes/:id`
- **Local check:** the checks of F-10, F-11, F-12, and F-14.
- **Staging check:** a curl launches a one-box scenario in the stage 7 sandbox. The run completes in scripted mode, and `GET /api/v1/disputes/:id` shows the steps.

### Stage 9. Claims about several items in several boxes (F-13)

- **Build:** proposals with one entry per item, a shipment read per box, the guards for boxes and lines, and per-item facts in the policy step.
- **Local check:** the checks of F-13.
- **Staging check:** the two-box scenario reads both boxes, and the policy step shows each item with its own box.

### Stage 10. Outbox and dispute list (F-15)

- **Build**
  - The outbox table and flush, the events queue consumer, the version-guarded upsert, the stuck-run sweeper, and `GET /api/v1/disputes`.
  - `scripts/ensure-resources-staging.sh`. It reads `cf queues list` and matches `queue_name`. When a name is missing, it runs `cf queues create --queue-name`. It creates `refund-guard-staging-events-dlq` first, then `refund-guard-staging-events`. An existing queue stays as it is. Do not use `cf queues get` with a name. That call returns 400 for a name, so it cannot mean "missing".
  - A `cf` failure other than a missing name stops the script. The script does not hide that failure behind a create.
  - Extend `deploy-api.yml` so it runs the script before the API deploy.
- **Local check:** the checks of F-15.
- **Staging check:** a completed run appears in `GET /api/v1/disputes` within 10 seconds. The dashboard shows both queues. A second deploy creates no queue.

### Stage 11. Live model (F-16)

- **Build**
  - The live model client through AI Gateway, the prompt with its three answer kinds, and the token and cost record on each model step.
  - Extend `scripts/ensure-resources-staging.sh`. The gateway `refund-guard-staging-ai-gateway` already exists. The script calls `cf ai-gateway gateways get refund-guard-staging-ai-gateway`. On `404 Not Found`, it creates the gateway with the command below. An existing gateway stays as it is. Any other failure stops the script. Logs stay on. The cache and the gateway rate limit stay off. A new gateway requires authentication, and the script does not turn it off.

    ```bash
    cf ai-gateway gateways create \
      --id refund-guard-staging-ai-gateway \
      --authentication \
      --collect-logs true \
      --cache-ttl 0 \
      --cache-invalidate-on-update false \
      --rate-limiting-interval 0 \
      --rate-limiting-limit 0
    ```

- **Done.** The dashboard token `refund-guard-staging-ai-gateway-token` and the OpenRouter key `refund-guard-staging-openrouter` exist. `.env.var` holds `AI_GATEWAY_TOKEN` and `OPENROUTER_API_KEY`. Do not create them again. Do not commit `.env.var`.
- **You, before the develop push:** add AI Gateway Edit to the CI token.
- **You, after the first staging deploy:** set `AI_GATEWAY_TOKEN` and `OPENROUTER_API_KEY` on the API Worker from `.env.var`. Do not print that file.
- **Local check:** the checks of F-16, with a stub provider.
- **Staging check:** a live-mode run completes. The AI Gateway log shows the calls. A second deploy creates no gateway.

### Phase 2 release check

On staging, with curl:

1. Create a sandbox with `X-Eval-Token`.
2. Launch the auto-approve scenario. It completes with `REFUNDED`.
3. Post a custom dispute that says "the blue mug arrived cracked and the lamp never came" on the two-box order. In live mode, the agent proposes a damaged mug and a lost lamp, and reads both boxes.
4. Post a custom dispute that asks for $5,000 on a $42.00 line. The refund is $42.00.
5. List the disputes. All three appear.

## 6. Phase 3. Idempotency and faults

### Stage 12. Retries and fault injection (F-17, F-18)

- **Build:** alarm-driven retries with full-jitter backoff, the `chaos` option on scenario runs, and the fault rules in the commerce service.
- **Local check:** the checks of F-17 and F-18.
- **Staging check:** a run with two read timeouts completes and shows three attempts.

### Stage 13. Crash recovery and the ledger check (F-19, F-20)

- **Build:** the open-step repeat after a crash, `crashAfterCommit`, and the ledger check before a mutating failure.
- **Local check:** the checks of F-19 and F-20.
- **Staging check:** a `crashAfterCommit` run ends with one ledger row and outcome `REFUNDED`.

## 7. Phase 4. Approval and console

### Stage 14. Approval and resume (F-21, F-22)

- **Build:** the pending action, the move to `AWAITING_APPROVAL`, and `POST /api/v1/disputes/:id/resume` with the version check.
- **Local check:** the checks of F-21 and F-22.
- **Staging check:** a $450.00 dispute pauses. An approve through curl completes it with one ledger row.

### Stage 15. Handoff and reviewer brief (F-23, F-24)

- **Build**
  - `request_human` in the loop, `handoff_json`, and approve with `lineIds` after a handoff
  - `writeBrief()`, the brief schema, the grounding check, and the template fallback
- **Local check:** the checks of F-23 and F-24.
- **Staging check:** in live mode, "the cup broke" on the two-cup order hands off with both cups as candidates. The $450.00 dispute pauses with a brief that passes the grounding check.

### Stage 16. Console against the API (F-25)

The screens are W2 through W5 in [delivery-web.md](delivery-web.md). This stage does not redraw them. Point the deployed web app at the API, then run the F-25 checks against staging.

- **Local check:** the checks of F-25 still pass on fixtures.
- **Staging check:** put the stage 7 sandbox token in `localStorage`. Approve a paused dispute on the same case page, and resolve a handoff by picking one cup.

## 8. Phase 5. Public demo

### Stage 17. Public sandbox start and reset (F-26)

- **Build:** Turnstile on sandbox creation, the token in `localStorage`, the automatic new sandbox on expiry or `401`, reset, and `SANDBOX_CREATE_LIMITER`.
- **You, before the develop push:** create the Turnstile widget for the web hostname. Set `TURNSTILE_SECRET_KEY` on the API Worker. Put the site key in the web public config.
- **Local check:** the checks of F-26.
- **Staging check:** a private browser window opens the demo and gets a sandbox with no manual step.

### Stage 18. Faults on the order page (F-27)

The fault toggle and the fixture cases are W6 in [delivery-web.md](delivery-web.md). This stage checks them against the API.

- **Local check:** the checks of F-27.
- **Staging check:** the four headline scenarios, the two-item scenario, and the vague-description scenario end as expected in the browser.

### Stage 19. Guards and cleanup (F-28, F-29)

- **Build:** `SANDBOX_LIMITER`, `SpendGuard` with the run cap and the demo budget, the scripted fallback with `budgetFallback`, the budget banner, the purge at sandbox expiry, and the daily cleanup.
- **You, before the develop push:** choose the daily demo budget. Set `MODEL_DAILY_BUDGET_MICROS_DEMO`.
- **Local check:** the checks of F-28 and F-29.
- **Staging check:** with the budget set to 0, a new run uses the scripted planner and shows the banner. Set the real budget again.

### Phase 5 release check

On staging, in a private browser window, follow [user_walkthrough.md](user_walkthrough.md) from start to end. Every step works as written.

## 9. Phase 6. Evaluation

### Stage 20. Golden disputes and the evaluation command (F-30)

- **Build:** `apps/evals/disputes.jsonl` with 30 disputes, written before any prompt tuning, `run-eval.ts`, and `baseline.json`.
- **Local check:** the checks of F-30.
- **Staging check:** `pnpm --filter evals eval` against staging prints every metric. Commit the first report.

### Stage 21. CI gate, nightly evaluation, and README (F-31)

- **Build**
  - `eval.yml`: a scored pull request deploys a preview and scores the 30 disputes against that API. The job fails when a score drops by more than 0.02 below `baseline.json`. Nightly and on demand score staging.
  - The README, for a reader who gives the project 90 seconds:
    - at the top, the live demo URL and a 60 to 90 second recording of the headline scenarios and the two-item scenario,
    - next, the architecture diagram from [architecture.md](architecture.md), section 3, and the evaluation table,
    - at the bottom, one command that runs the unit tests.
- **You:** add `EVAL_TOKEN` as a GitHub Actions secret. `AGENT_MODEL_ID` is already `anthropic/claude-haiku-5.5`.
- **Local check:** the checks of F-31.
- **Staging check:** the nightly job prints the report. The README quotes it.

### Final release check

- The public demo URL creates a sandbox, and the headline scenarios pass.
- The nightly report shows 100% policy compliance, zero duplicate side effects, and the item-matching, handoff, and brief grounding numbers.
- The README shows the demo URL, the recording, and the evaluation table.

Policy version ids and clause search across a long policy pack are future work. They do not start until this release check passes. [architecture.md](architecture.md), section 18, describes them.

## 10. Phase 7. The short visit

These stages start after stage 21. The screens are W7 through W9 in [delivery-web.md](delivery-web.md). The short visit takes 90 seconds or less after the sandbox opens. The visitor does not wait for the model. The live complaint form stays for a longer visit.

### Stage 22. Shortcuts and saved traces

- **Build:** the first screen shows four links above the order list. The labels are Refund, Pause, Denial, and Unclear cups. Each link opens a saved trace in `apps/web`. The cases are the lost mug refund, the lamp pause, the stale coat denial, and the two white cups. The trace is already finished. It shows every step. It does not call the model. The complaint form stays.
- **Local check:** the first screen shows the four links. Each link opens a finished trace. The complaint form still posts.
- **Staging check:** after the sandbox opens, open Refund. The case shows Refunded. That path sends no new model call.

### Stage 23. Two traces side by side

- **Build:** a link on the first screen opens one page with two recorded traces of the same complaint. The left trace is a recording in which the model was allowed to refund. The right trace is the governed run. Use the injection complaint, or the lamp that is over the limit.
- **Rule:** the left trace is a file. It is not a live mode. A live run still cannot let the model call a refund.
- **Local check:** the page shows both traces. The left trace pays. The right trace does not pay until the code allows it.
- **Staging check:** the first screen opens the compare page. Both traces are visible.

### Stage 24. Eval page

- **Build:** a page that shows the last saved API scores and the disputes that changed. The page reads a file in the web app. It adds no store binding. Show the real numbers. Do not write that all 30 disputes passed. This page is not part of the short visit.
- **Local check:** the page shows the seven scores and the change lines from the saved report.
- **Staging check:** the deployed page shows those scores.

### Phase 7 release check

- After the sandbox opens, the first screen shows the four shortcuts and the compare link.
- Refund opens a finished saved trace that shows Refunded.
- The compare page shows the ungoverned trace and the governed trace.
- The short visit, from the first screen through Refund and the compare page, takes 90 seconds or less.
- The eval page shows the saved scores and does not claim a perfect live score. The short visit does not open it.

### Later

These items do not start until the phase 7 release check passes.

- A VIP case that is one day outside the window waits for a person.
- A customer with many recent refunds pauses for a person.
- One run stops when it passes a cost cap. The daily budget stays.

## 11. Rules that hold in every stage

- The model never calls a mutating tool, and never supplies an amount or an idempotency key.
- A state change and its outbox row commit in one transaction.
- A case that no policy rule covers goes to a person. An unsure agent hands off instead of guessing.
- A sandbox never reads another sandbox.
- `apps/web` calls the API only through `http-client.ts`, and has no binding.
- Logs omit the customer message, tokens, and secrets.
