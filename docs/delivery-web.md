# Web delivery

This file is the build order for `apps/web` only. A second agent follows it after stage 3 of [delivery.md](delivery.md). That stage creates the workspace, including `apps/web`.

The screen does not wait on a deployed API. Vite dev answers `/api/v1` from fixtures. Production calls the API origin from the public config. The response shapes are in [tech-spec.md](tech-spec.md), section 7. The visit those screens must match is in [user_walkthrough.md](user_walkthrough.md).

Do not start before `apps/web` exists. Do not edit `apps/api`, `apps/commerce`, or `packages/db`. One file calls `fetch`: `apps/web/src/services/api/http-client.ts`.

## 1. How a web stage ships

The stages are the screen order. They are not separate pull requests. The local check is `pnpm turbo run lint typecheck test build` for `apps/web`. The `develop` push is the one push in [delivery.md](delivery.md), section 1.

A fixture is a recorded response, not a live case. The dispute fixture can advance one step every 2 seconds so the working stage is visible without a Durable Object.

## 2. Visual system

Use these tokens. Do not invent a second palette.

- Font: `DM Sans Variable` for text. The system monospace for ids and amounts.
- Canvas `#f7f7f9`. Surface `#ffffff`. Sunken `#f3f4f7`. Ink `#0b0c10`. Mute `#646877`.
- Accent `#2f5bff`. Success `#0c8f5a`. Warning `#a86400`. Danger `#cf2a3e`. Each status has a soft tint behind it.
- Page width `72rem`. Side padding `1.25rem`, `2rem` from the small breakpoint up.
- Header: sticky, 3.5rem tall, canvas at 80% opacity, a blur, and a hairline under it. The wordmark is RefundGuard. Reset sits on the right.
- Backdrop: a faint grid and a blue glow at the top that fades out.
- Cards: white, 1rem corner, a 1px line, and a small shadow. A raised card uses a larger shadow.
- Primary button: ink background, white text. Secondary: white, a line, ink text. Ghost: mute text, no fill.
- Focus: a 2px accent outline. Inputs use a blue ring on the field, not on the inner control.
- Motion: a short rise of 6px when a step appears. A shimmer skeleton while a list loads.

Status colors: working is accent, waiting is warning, refunded is success, denied and failed are danger.

## 3. Screens

One site. The visitor files the complaint and reviews it. Submit does not open a second app.

- **Orders `/`.** The seeded orders. Each row shows the order id, the items, the total, and the box status. Reset is in the header.
- **Order `/orders/:orderId`.** That order only: lines, prices, and the box for each line. Under it, a free-text complaint and Send. No claim-type menu.
- **Case `/cases/:disputeId`.** Two stages on this page.
  - Working: steps appear as the fixture advances. Approve and Reject stay hidden.
  - Your decision: the same page shows "You are now the reviewer." The note, the policy sentence, and the buttons appear in place. A refund or a denial hides the buttons and shows the ending.
- **Queue `/queue`.** Cases still waiting, oldest first. Opening a row returns to that case, already in the review. The visitor does not need the queue to decide the case they just sent.
- **Policy.** A link on the case opens the PDF on the cited page. In dev, the fixture serves a sample PDF.

## 4. Stages

### W1. Shell

Stage 3 of [delivery.md](delivery.md) copies the template, which already has this shell. Do not create a second Vite app.

- **Build:** rename the wordmark to RefundGuard. Keep the template tokens, header, backdrop, button, and card. Keep `GET /health` in `http-client.ts`. Add the empty state and the status colors from section 2. Fixtures keep answering `/health` and `/api/v1`.
- **Local check:** the home shell renders with the RefundGuard name. A test proves only `http-client.ts` calls `fetch`.
- **Staging check:** none in this stage. Stage 3 deploys the template home screen. Later web stages replace that screen.

### W2. Orders and the complaint

- **Build:** the order list and the order page. Send posts `{ orderId, customerMessage }` and navigates to the case. The fixture accepts the post and returns a new dispute id.
- **Local check:** choosing the mug order and sending "mug is cracked" lands on `/cases/:id`. The claim-type control does not exist.

### W3. The working case

- **Build:** the case page in the working stage. The fixture emits steps every 2 seconds: read the order, read the box, read the customer, label the mug damaged, then the refund. Polling stops when the fixture status is terminal. Approve and Reject stay hidden for this fixture.
- **Local check:** the mug fixture ends refunded, with the amount and a policy sentence. The buttons never appear.

### W4. The review on the same page

- **Build:** when the fixture status is `AWAITING_APPROVAL`, the same page shows "You are now the reviewer.", the note, and Approve and Reject. Reject asks for a reason and stays disabled until the reason is typed. The queue lists waiting cases and links back to this page.
- **Local check:** the $450 fixture pauses on the case page without a route change. The queue opens that same case. A completed denial fixture hides the buttons.

### W5. Two items, and a handoff

- **Build:** each matched item shows its claim type, amount, and box status. A handoff shows the reason, the lines as checkboxes with the candidates checked, and **Approve selected**. That button stays disabled when no line is checked.
- **Local check:** the mug-and-lamp fixture shows two items. The two-cup fixture requires a picked line before approve.

### W6. Reset, faults, and the budget banner

- **Build:** Reset in the header. A fault toggle on the order page, passed through on submit. The budget banner when `budgetFallback` is true: "Live model budget reached for today. This run uses the scripted planner. The engine, policy, and ledger are the same."
- **Local check:** reset clears the fixture sandbox and returns to the order list. The banner shows only for the fallback fixture.

## 5. Fixture cases

Ship these recorded cases with W3 through W6. Each one is a list of steps the case page can play.

- Mug, $28, box damaged, trusted customer. Ends refunded. No review buttons.
- Lamp, $450, box lost. Pauses with a note. Approve and Reject appear on that page.
- Mug and lamp in two boxes. Pauses with both items listed.
- Two cups, complaint "the cup broke." Pauses with a handoff and both cups checked.
- High-risk late complaint. Ends denied. No review buttons.
- Refund, then a crash, then the same refund result. Ends refunded. The step list shows one payment.
- `budgetFallback: true`. Shows the banner. The steps still play.

## 6. Join the API

When the API stage for sandboxes has deployed, point the public config at that origin and stop using fixtures in the deployed build. Dev keeps the fixtures. Do not change a response field to suit the screen. Change the screen to match [tech-spec.md](tech-spec.md), section 7.
