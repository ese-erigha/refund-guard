---
name: eval-playbook-loop
description: Explain or change RefundGuard's evaluation using its score definitions, live eval code, baseline, and CI workflow.
metadata:
  short-description: Work on evaluation
---

# RefundGuard evaluation work

Use this skill when the user asks about or requests changes to evaluation. Read [the playbook](../../../docs/evaluation-playbook.md), [the overview](../../../docs/evaluation.md), the scoring code in `apps/evals`, and the relevant workflow.

## Work method

1. Read the score definition. Confirm that it matches `apps/evals/score.ts` and `apps/evals/run-eval.ts`.
2. Identify which data the score uses, what the baseline stores, and whether the pull request gate checks it.
3. Keep overall, regression, and capability results distinct. Capability model changes do not block a pull request by themselves. Duplicate refunds remain a safety failure in every suite.
4. Use staging for live measurements. Run A/A before changing the baseline. Do not create a baseline from a pull request run.
5. Keep customer messages and credentials out of logs, reports, commits, and pull request comments.
6. Run checks that cover the changed work. Follow the user's instruction for direct pushes, pull requests, and merges.

## Boundaries

- Follow `AGENTS.md`, especially its rules for secrets, commits, pushes, and deployment.
- Do not commit `.env.var` or expose `EVAL_TOKEN`.
- Do not call `policyExtraction` measured. The current evaluator supplies it as a constant.
- Do not describe RefundGuard's tool lookups as ranked retrieval. The current evaluator has no top K, retrieval precision, or retrieval recall.
- Correct the documentation when repository evidence contradicts it. Do not silently change product targets or gate behavior.
