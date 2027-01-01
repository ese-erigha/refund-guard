# RefundGuard evaluation playbook

This playbook explains how RefundGuard checks changes to its dispute agent. A dispute is one refund claim. The agent reads shop records. Policy code decides what the system can do.

The goal is regression detection. A regression is a behavior that worked before and fails after a code, prompt, or model change. A pull request is scored against a saved baseline.

## 1. The two parts

RefundGuard has an agent layer and a policy layer. The agent reads the claim and shop records. It proposes items, decides when a person must review, and writes a review note.

The policy layer checks the decision against the extracted rules. Code owns the refund amount and the refund action. The model cannot send money.

The evaluation sends each dispute to the live API. Each dispute gets a fresh sandbox. A later dispute cannot see an earlier dispute's refund.

## 2. The golden set

A golden set is a fixed list of cases with expected results. RefundGuard stores it in `apps/evals/disputes.jsonl`. The file holds 32 disputes. Each dispute has an id, seeded order, claim, expected decision, and suite tag.

The `regression` suite holds core money paths and known failures. The `capability` suite holds cases that still need work. Each dispute has exactly one suite tag.

Eight regression cases passed in all five saved A/A runs. The eval marks them as must-pass. A/A means the same system is scored more than once without a product change.

The dispute file also stores expected status, outcome, and amount. The current score code does not compare those three fields. It compares the decision, expected handoff, and proposed items.

## 3. Score one dispute, then the totals

The evaluator reads `disputes.jsonl` in order. It creates a sandbox, submits the dispute in live model mode, and waits for the run to finish. It then compares the result with the expected values.

The evaluator logs a numbered start and completion line for each dispute. GitHub Actions shows these lines while a pull request eval runs. The final metrics and case changes appear after scoring finishes.

Each dispute gets pass or fail results for duplicate refunds, output validity, policy decision, item match, and handoff. The evaluator calculates rates for pass or fail scores and counts duplicate refunds.

## 4. Decision and safety scores

- Policy compliance is the share of disputes where the final policy decision matches the expected decision. It does not grade the explanation.
- Duplicate refunds is the number of disputes with more than one successful refund action. This is a count, not a percentage.
- Schema validity is the share of disputes with no invalid model output step. It does not validate every API response field.
- Handoff is the share of disputes where the presence of a handoff matches the expected handoff.

The `expected.status`, `expected.outcome`, and `expected.amountMinor` values do not affect these scores yet. A matching policy decision can score as compliant even when those other fields differ.

## 5. Item match and correctness

Item match is the share of disputes where the proposed line ids and claim types exactly match the expected items. The comparison ignores item order. One missing or extra item makes that dispute fail item match.

Policy compliance, item match, and handoff measure separate parts of correctness. Policy compliance checks the decision. Item match checks the proposed items. Handoff checks whether the case stopped for a person when expected.

The current item match score is all-or-nothing per dispute. It does not report item-level precision or recall. Those metrics can show partial credit when a claim has multiple items, but RefundGuard does not calculate them today.

For example, a claim expects a mug and a lamp, but the agent proposes only the mug. Current item match is a fail. If item precision and recall existed, precision would be 1 of 1 and recall would be 1 of 2.

## 6. Grounding and faithfulness

Brief grounding checks the review note when the API returns a brief. The API verifies that cited steps exist and are valid sources. It checks dollar amounts against cited records and quoted item lines against the order.

This is a deterministic citation check. It is not an independent model judge for every statement. The score is the share of returned briefs that pass the grounding check. Cases without a brief do not enter its denominator.

This score is the closest current measure to RAG faithfulness. It checks support from shop records, but it does not score every answer claim with a judge model.

## 7. Why there is no top K, retrieval precision, or retrieval recall

RAG retrieval returns ranked text chunks. Top K is the first K chunks in that ranking. Retrieval precision and recall compare those chunks with labeled relevant chunks.

RefundGuard does not search a ranked chunk list. It reads known orders, boxes, customers, and policy data through its tools. Top K, retrieval precision, MRR, and NDCG do not describe this flow.

Item-level precision and recall could describe how well proposed items cover a multi-item claim. The current `itemMatch` score instead requires the full exact set. The tool lookup path has no ranked result list to score.

| RAG metric | RefundGuard equivalent today |
| --- | --- |
| Top K | None. The API does not return a ranked list of candidate records. |
| Retrieval precision and recall | None. `itemMatch` checks the full proposed item set. It gives no partial credit. |
| Faithfulness | `briefGrounding` checks citations against completed shop records. It does not use a separate judge. |
| Correctness | `policyCompliance`, `itemMatch`, and `handoff` check parts of the expected result. Status, outcome, and amount are not checked. |

## 8. The scores and the suite split

The overall report has seven scores: policy compliance, duplicate refunds, schema validity, item match, handoff, brief grounding, and policy extraction. It prints overall scores and the available scores for each suite.

Regression scores gate pull requests. Capability scores show current gaps. Capability model flips do not fail a pull request by themselves. Duplicate refunds fail anywhere, including a capability case.

The scores page reads the saved baseline. It shows overall and suite scores. A pull request comment shows the live results for that pull request instead.

## 9. A/A report

The A/A command scores the same dispute set on staging five times. Keep the code, model configuration, and dispute set unchanged during the run.

Run `pnpm --filter evals aa` with `EVAL_TOKEN` available. The command always uses the staging API. It writes the five runs, overall score ranges, and case flips to `apps/evals/aa-report.json`.

A range is the lowest and highest observed value for one score. A case flip means a case passed in some runs and failed in others. These results describe measurement noise.

## 10. Save the baseline

A baseline is the saved score of the accepted system. Run `pnpm --filter evals baseline` after the A/A report exists.

`apps/evals/baseline.json` stores the per-score medians and fail lines. The median is the middle value. Fail lines use the measured A/A lows. Duplicate refunds stay at zero.

The baseline also stores regression fail lines and suite scores. `apps/evals/baseline-cases.jsonl` stores one representative A/A row per dispute from the run closest to the median score vector.

Do not use a pull request run as the baseline. Refresh the baseline after an accepted change when model, policy, or evaluation behavior changes enough to require a new noise measurement.

## 11. The fail line

A fail line is the lowest score the gate accepts. A score below it fails the aggregate check. The overall fail lines remain in the report, but the pull request gate uses the regression fail lines.

The regression aggregate gate checks policy compliance, duplicate refunds, schema validity, item match, handoff, and policy extraction. It does not gate brief grounding.

The per-case gate fails when a regression case that passed in the baseline now fails. It also fails when a must-pass case fails. Any duplicate refund fails, even outside the regression suite.

## 12. Score a pull request

The Eval workflow runs for pull requests into `develop`. It scores the same 32 disputes against the preview API when the pull request needs a preview. Otherwise, it uses the staging API.

The job compares the result with the saved baseline and case rows. It posts the live scores and every case flip to the pull request after scoring finishes. A pass means the measured regression checks passed. It does not prove that every possible dispute will work.

The separate Check and deploy workflow runs lint, typecheck, tests, and builds. It deploys changed Workers after checks pass. The Eval progress lines appear in the Actions log while each dispute runs.

## 13. Add a real miss

When a real dispute fails, add a case to `apps/evals/disputes.jsonl`. Use a synthetic example that preserves the failure behavior. Do not add a private customer message.

Tag the case as regression when a known money path must remain stable. Tag it as capability when it describes a behavior the agent still needs to learn.

Run A/A before changing the baseline. Mark a case must-pass only after it passed in every saved A/A run. Store case ids and scores in reports. Do not store customer messages or credentials.

## 14. Policy extraction measurement

Each evaluation sandbox is created by the API. While reading the generated policy PDF, the API returns the extraction result only for requests authenticated with the evaluation token. The evaluator compares its status, currency, approval limit, stale-delivery window, and every extracted clause with the canonical policy. A missing, failed, or different extraction scores zero for that case. The API also fails closed and does not create a sandbox when extraction is not confirmed against the canonical policy.

The policy extraction score is the fraction of cases whose API extraction matches the canonical policy. It is included in the overall and suite scores, saved case rows, A/A ranges, and regression gate. The gate has no extraction slack: any regression extraction miss fails the score gate.

The evaluator does not compare expected status, outcome, or amount. It does not calculate item-level precision or recall. It does not use a judge model for answer correctness or faithfulness.

These limits matter when reading a passing score. The current gate protects decisions and refund side effects on the saved cases. It does not certify every field or every explanation.

## 15. Worked example with five disputes

Suppose the expected policy decision matches on four disputes. Policy compliance is 4 / 5 = 0.8.

Suppose the proposed item set exactly matches on three disputes. Item match is 3 / 5 = 0.6. The other two disputes get no partial credit.

Suppose one dispute sends two successful refunds. Duplicate refunds is 1. The job fails, even when every other score passes.

Suppose three disputes return briefs and two pass the grounding check. Brief grounding is 2 / 3, or about 0.67. Disputes without a brief do not enter that calculation.

Policy extraction is scored from each API sandbox creation. If four of five API extractions match the canonical policy, the score is 4 / 5 = 0.8 and the regression gate fails when that case is in the regression suite.
