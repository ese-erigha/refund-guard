---
name: eval-playbook-loop
description: Implement the next open stage in RefundGuard's agent evaluation playbook, then carry each stage through CI and merge when its documented checks pass.
metadata:
  short-description: Advance the evaluation playbook
---

# Evaluation playbook loop

Use this skill when the user asks to advance or complete the staged evaluation work in this repository. Read [the playbook](../../../docs/agent-evaluation-playbook.md) before acting. It defines the stage order, requirements, and done criteria. Read [the evaluation guide](../../../docs/evaluation.md) and the current workflow in `.github/workflows/eval.yml` when their behavior matters.

## Run the loop

1. Read the current branch, worktree changes, playbook stage statuses, and the relevant evaluation code and workflow. Preserve unrelated user changes.
2. Check the current stage against its written done criteria. Do not trust a `done` label alone when repository evidence contradicts it. Do not redo a stage whose criteria already pass.
3. Choose the earliest stage whose done criteria do not pass. Implement only the work needed for that stage. Update the playbook status when the criteria pass, in the same change.
4. Run the repository checks that cover the changed work. For live evaluation stages, use the exact environment and commands required by the playbook. Never replace staging measurements with scripted or fixture results.
5. Start from the latest `develop` branch on a new feature branch. Implement one stage per feature branch and open its pull request into `develop`. Include the stage, implementation summary, checks run, and relevant evaluation results in the PR description.
6. Wait for the PR's required CI checks to finish. If a check fails, inspect its output, fix the cause, update the same PR, and wait again. Do not merge while required checks are pending or failing.
7. When all required checks pass and the stage's done criteria have evidence, merge the PR. Confirm the merge completed and `develop` contains it. Start the next stage from that updated `develop` on a new feature branch, then repeat from step 1.
8. Stop when all seven stages meet their done criteria and are marked done. Report the merged PRs, checks, stage evidence, and any remaining blocker.

Do not ask the user to approve each ordinary implementation, PR creation, CI wait, or merge in this requested loop. Keep the work moving through the documented stages without a human approval checkpoint.

## Stage-specific requirements

- Stage 2: Use only `regression` and `capability` as suite tags. Preserve existing scenario tags if the code needs them. Make the report and gate distinguish regression results from capability results as the playbook says.
- Stage 3: Measure the same staging system and dispute set five times without changing code between runs. Save all five runs and the required range and flip data in `apps/evals/aa-report.json`.
- Stage 4: Derive `baseline.json` from the median A/A run. Keep one median run's per-case rows. Place fail lines above measured A/A ranges, with no slack for duplicate refunds or policy extraction.
- Stage 5: Gate must-pass failures, regressions from passing regression cases, and gated averages. Capability flips remain visible in reports but do not fail the job.
- Stage 6: Do not weaken the product target to fit the baseline. The live staging regression suite must reach 1.0 policy compliance and zero duplicate refunds.
- Stage 7: Run A/A on `develop` after Stage 6. Save its median baseline and report. Do not use a pull request run as the baseline. Confirm a later staging evaluation passes the gate.

## Boundaries

- Follow the repository's `AGENTS.md`, especially its rules for secrets, commits, pushes, and deployment. A skill invocation to run this full loop is the user's request to carry out the stage PR and merge workflow. Do not commit secrets or `.env.var`.
- Do not expose customer messages in logs, comments, reports, or PR descriptions. Store only the fields allowed by the playbook.
- Never merge a PR with failing checks or missing evidence for that stage's done criteria.
- If credentials, repository permissions, required secrets, staging access, or CI infrastructure block progress, finish independent safe work, then report the exact blocker and current stage. Do not claim the stage is done.
- If the playbook conflicts with repository evidence or the workflow cannot measure a stated requirement, resolve that in the stage implementation when possible. Do not silently change the playbook's product target or acceptance criteria.
