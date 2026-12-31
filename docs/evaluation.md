# Evaluation

The 32 disputes run against the API before a merge. Code checks stay apart from model checks. One average does not decide the job by itself.

The longer order is in [agent-evaluation-playbook.md](agent-evaluation-playbook.md).

Each dispute runs in its own sandbox. The saved case file lists the same ids as `disputes.jsonl`. The scores page reads `baseline.json`.

## The two checks

A code check is stable. The job fails on a code break.

- A dispute sends two refunds.
- A score falls below its measured fail line in `baseline.json`.
- A must-pass dispute passed in the saved file and now fails.

A model check can move when the code stays the same. The model checks are the policy match, the item match, the handoff match, and a bad reply. A handoff means the system stops and a person must choose the items. A bad reply means the model output does not match the expected shape.

A model flip does not fail the job by itself. The pull request comment lists each dispute that changed. `baseline.json` holds the median score from five A/A runs and the low score measured for each metric. A later run fails when a score falls below that A/A low. Duplicate refunds must stay at zero, and policy extraction must stay at one.

Run `pnpm --filter evals aa` to record five sequential live staging runs, then run `pnpm --filter evals baseline` to write the median baseline and the per-case rows from the run closest to the median score vector.

## One line per dispute

`apps/evals/disputes.jsonl` tags each dispute as `regression` or `capability`. The report prints every metric for both suites. Capability changes stay visible and do not fail the job by themselves.

`apps/evals/baseline-cases.jsonl` holds one line per dispute. Each line records its suite and pass or fail for the code checks and the model checks.

The comment prints one line for each change.

```text
changed g07 handoff pass to fail
changed g01 compliant fail to pass
```

`changed none` means no dispute changed. `saved disputes missing` means the case file is not in the repo yet.

## A must-pass dispute

Set `mustPass` to true on a dispute only after that dispute passed on every saved run. A dispute that already flips cannot be must-pass.

The job fails when a must-pass dispute passed in `baseline-cases.jsonl` and now fails.

## Add a real miss

Add one line to `apps/evals/disputes.jsonl` after a real case goes wrong. Do not invent a large set of disputes before you see the miss.

After you accept the new line, run the eval with `WRITE_BASELINE=true`. The workflow opens a pull request with the new saved files. Merge that pull request to keep them.

The log can store the dispute id, the decision, and whether a person stepped in. The log must not store the customer message.
