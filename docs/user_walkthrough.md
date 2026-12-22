# RefundGuard: the demo, step by step

This page follows one visit to the demo. Each section says what you do, what the app does, and what you see at the end. The words stay plain. A later page will cover the same path in more technical detail.

## The short visit

The short visit takes 90 seconds or less after the shop opens. You do not wait for the model.

1. Open the demo. A short bot check may flash by. The shop then opens.
2. The first screen shows four links: Refund, Pause, Denial, and Unclear cups. A fifth link opens the compare page.
3. Open Refund. The case is already finished. You see the steps and Refunded. No new model call runs.
4. Open the compare page. The left trace is a recording in which the model was allowed to refund. The right trace is the governed run of the same complaint.

The sections below are the longer visit. You open an order, write a complaint, and wait for the case to finish.

## 1. You open the demo

You open the demo link. There is no account and no sign-up. A short bot check may flash by.

The app then builds a private copy of a small shop, just for you. That copy is called a sandbox. Nobody else can see it.

During this setup the app fills the shop records:

- A set of orders, with items, prices, and which box each item shipped in.
- A delivery record for each box. The order list shows that record as Delivered, On the way, or Returned. A damage report and a lost box stay on the record. The list does not call the order damaged or lost. The visitor says that in the complaint.
- A trust rating for each customer: low risk, medium risk, or high risk.
- A short refund policy, written as an ordinary document and saved as a PDF.

The app then reads that PDF back and pulls out the rules: the dollar limit, how many days a customer has, and what proof a claim needs. It keeps those rules only when they match the document. If a required sentence is missing, it does not invent a number. Later complaints in that sandbox wait for a person.

**You see** a list of orders, the way an order history looks. Each row names the order, the date, the items, the total, and the delivery: Delivered, On the way, Returned, or Partly delivered.

## 2. You open an order and write a complaint

You click an order. The page shows that order only: each item, the quantity, the price, and whether that package is delivered or still on the way.

Under the order is a box for free text. You write the complaint in your own words. You do not pick a claim type from a menu.

One example is: "The blue mug arrived cracked."

**You see** the order and your own words, and a button to send the complaint.

## 3. You send the complaint

You submit the form. The app receives two things: which order this is, and the text you wrote.

It answers right away that the complaint was accepted. The decision is not finished yet. A case opens and the work starts in the background.

You stay on that case. There is one site, and this page is where both parts of the job happen. First you are the person who filed the complaint. If a person must decide, the same page asks you to approve or reject the complaint.

**You see** the case page. It is empty for a moment, then lines start to appear.

## 4. The app works the case

A coordinator runs the case from start to finish. It saves each step, so a crash does not lose the work or pay the customer twice.

An assistant reads your words and decides what to look up. It can:

- Match what you named, such as "blue mug", to a line on the order.
- Read the delivery record for the box that line shipped in.
- Read the customer's trust rating.
- Say when it is not sure, instead of guessing.

The assistant does not choose the refund amount and does not send the money. The amount comes from the price on the order.

The coordinator then applies the rules that were read from the policy PDF. Those rules, not the assistant, choose one of three endings:

- **Refund now**, when the claim is small, the customer is trusted, and the delivery record backs the story.
- **Ask a person**, when the amount is over the limit, the customer is riskier, or the records do not back the story.
- **Deny**, when the rules say the claim should not be paid.

**You see** each lookup appear on the case page, then the ending.

## 5. A small claim is refunded

Try the order where a trusted customer lost a $42 item, and the carrier agrees the package is lost.

The assistant reads the order, the box, and the trust rating. The rules agree. The refund goes out for $42, the price on the order, even if you asked for more.

**You see** the case marked done, with the refund amount and the policy sentence that allowed it. You can open the PDF on that sentence. Approve and Reject stay hidden, because nobody has to decide.

## 6. A large claim waits for you

Try the $450 order. The assistant gathers the same kind of facts, but the policy limit is $100. The case stops on the same page. The title is the item. The complaint and the shipping note come before the review. The review asks you to approve or reject, and it holds the note and the decision controls.

The note says what the customer said, what the records show, and a recommendation. Each sentence points at the record or the policy page it came from. If a sentence mentions something those records do not show, the app replaces the note with a plain summary.

The case page shows Back to orders at the top. Needs review in the header opens the list of cases that still need a person. The needs review page shows Back to orders at the top. Opening a row returns you to that case, already on the review. You do not need that list to approve the case in front of you.

You choose:

- **Approve.** The refund goes out for the amount already decided. A second click does not pay twice.
- **Reject.** You type a reason. No money moves.

The case waits until you choose. It does not expire on a timer.

## 7. One complaint names two items

Try the order where the mug and the lamp shipped in different boxes. Write: "The blue mug arrived cracked and the lamp never came."

The assistant matches the mug and the lamp, then reads both boxes. The mug's box has a damage report. The lamp's box is marked lost. The rules check each item against its own box. The total is over $100, so the case waits for you, with a note that covers both items.

## 8. The assistant is not sure

Try the order that has two white cups. Write: "The cup broke."

The assistant does not pick a cup. The case waits, with the reason "two items match", and both cups marked as possible. You untick the wrong one and approve the one you mean. The refund uses that cup's real price.

## 9. The rules say no

Try the order from a high-risk customer who complains long after delivery, with no carrier problem on the box.

The assistant still reads the records. The rules deny the claim. No refund is sent, and nobody has to click anything.

**You see** the case closed as denied, with the policy sentence that blocked it.

## 10. The refund is interrupted

Try the case that fails on purpose, right after the refund is sent.

The coordinator wakes up, sees that the refund already went out, and does not send it again. The customer is paid once.

Some orders also have switches that make a lookup slow or broken. Turn one on and the case waits, tries again, and continues.

## 11. You start over

**Start over** throws this sandbox away and builds a new one. The orders, the delivery records, and a new copy of the policy PDF are created again. Your old cases are gone.

The sandbox also disappears on its own after 24 hours. A new tab, or a return later the same day, keeps the same sandbox.
