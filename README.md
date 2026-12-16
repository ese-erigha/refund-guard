# RefundGuard

The demo is https://refund-guard-staging-web.ese-erigha.workers.dev.

Open that address. A short check runs, then you get a private shop. File a complaint on an order. The case page shows each lookup and the ending.

The visit is written in [docs/user_walkthrough.md](docs/user_walkthrough.md).

## How it is built

The system map is in [docs/architecture.md](docs/architecture.md), section 3.

The model proposes a resolution. Code decides the refund. A person approves a case that is over the limit or unclear.

## Evaluation

The scripted golden set has 30 disputes. The first report is:

- Policy compliance: 1
- Duplicate side effects: 0
- Schema validity: 1
- Item match: 1
- Handoff: 1
- Brief grounding: 0
- Policy extraction: 1

Brief grounding is 0 because a scripted run stores the plain summary. A live run can ground the brief.

## Tests

Run the local tests in scripted mode:

```bash
pnpm turbo run test
```
