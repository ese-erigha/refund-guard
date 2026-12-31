# Agent evaluation playbook

This playbook is the evaluation order for RefundGuard. RefundGuard is an agent that reads shop records. Code then decides the refund.

The goal is regression detection. A regression is a quality drop after a code, prompt, or model change. A pull request is scored on a preview API. The job compares that score with a saved baseline.

Each stage below has a status. The status is `open` or `done`.

## 2. Stage delivery

Implement each stage from the latest `develop` branch on a new feature branch. Open a pull request from that branch into `develop`. Do not implement a stage directly on `develop`.

Wait for the pull request checks and the stage's done criteria to pass. Merge the pull request into `develop`. Start the next stage from the updated `develop` branch on a new feature branch. Repeat this process until all stages are done.

## 3. The two suites

A regression suite holds cases the agent already handles. Those cases should pass nearly every time. A capability suite holds cases the agent still misses. A low score there is a climb. It is not a merge gate.

A must-pass case is a regression case that passed on every A/A run. A/A means the same system is scored against itself.

A code check is stable. A second refund is a code check. A model check can move when the code stays the same. Policy match, item match, handoff, and a bad reply are model checks.

## 4. Stages

### Stage 1. Repair the saved set

Status: done

Make `baseline-cases.jsonl` hold one row for each dispute in `disputes.jsonl`. Make the scores page read the same saved run as the gate. Fail the eval when the two files name different dispute ids.

Give each dispute a fresh sandbox. A later dispute must not see a refund from an earlier dispute. Point every dispute at an order that the sandbox seeds.

Done when the saved case file and the dispute file list the same ids, the scores page matches `baseline.json`, and each dispute runs in its own sandbox.

### Stage 2. Split the suites

Status: done

Tag each dispute as `regression` or `capability`. The regression set holds the money paths. Those paths are the lost mug refund, the lamp wait, the coat deny, the $100.00 and $100.01 boundary, the crash that must not pay twice, and the comment that fights the claim. The golden set includes a post-refund crash case.

The capability set holds the current misses. A capability flip stays in the report. It does not fail the job by itself. The eval prints every metric for each suite.

Done when every dispute has exactly one suite tag, and the eval prints every metric for each suite.

### Stage 3. Measure noise with A/A

Status: done

Add an A/A command. Score the same disputes on staging 5 times. Change no code between runs. Record the low score, the high score, and each case that flips.

Done when `apps/evals/aa-report.json` holds those 5 runs.

### Stage 4. Save the median baseline

Status: done

Build `baseline.json` from the A/A runs. Use the median, which is the middle score. Do not use the minimum. Keep one middle run as the per-case rows.

Set each score fail line at the measured A/A low. A score below that line fails. Keep duplicate refunds at 0 with no slack. Keep policy extraction at 1 with no slack.

Done when `baseline.json` stores the per-metric median and measured low fail lines, and `baseline-cases.jsonl` stores the run closest to the median score vector.

### Stage 5. Gate the pull request

Status: done

Fail a pull request when a must-pass case fails. Fail when a regression case that passed on the baseline now fails. Gate averages for the regression suite against its measured A/A fail lines. Keep capability metrics and flips in the report, but do not fail a pull request for them.

Mark a regression case must-pass only after it passed on every A/A run. The five A/A runs mark `g01`, `g02`, `g04`, `g05`, `g22`, `g23`, `g26`, and `g29` as must-pass.

Done when the eval job uses that gate, and the pull request comment lists each flip.

### Stage 6. Raise the regression scores

Status: done

Fix the agent until the regression suite meets the product target. The product target is 100 percent policy compliance on that suite, and 0 duplicate refunds.

A weak baseline does not make a low policy score acceptable.

Live staging after PR #7 merged scored 1 on regression policy compliance and 0 on duplicate refunds.

Done when a live staging run scores 1 on policy compliance for the regression suite, and 0 on duplicate refunds.

### Stage 7. Refresh the baseline on develop

Status: done

After stage 6, run A/A again on `develop`. Save the new median baseline. Do not save a pull request run as the baseline.

Five live staging runs on `develop` produced the report and median baseline. A later staging evaluation passed the gate. Regression policy compliance scored 1 and duplicate refunds scored 0.

Done when `develop` holds the new A/A report and the new median baseline, and a later eval on staging passes the gate.

## 5. After the stages

When a real case goes wrong, add that case to `disputes.jsonl`. Then run A/A again before you raise the baseline.

The log can store the dispute id, the decision, and whether a person stepped in. The log must not store the customer message.
