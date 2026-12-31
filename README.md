# RefundGuard

The demo is https://refund-guard-staging-web.ese-erigha.workers.dev.

Open that address. A short check runs, then you get a private shop. Open an order, pick the item, and pick the reason. The case page shows each lookup and the ending.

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

## Tests

Run the unit tests:

```bash
pnpm turbo run test
```
