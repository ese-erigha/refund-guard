# Evaluation

RefundGuard scores 32 seeded disputes against the live API. Each dispute runs in its own sandbox. The evaluator checks the decision, proposed items, handoff, output validity, duplicate refunds, and review note grounding.

The pull request gate protects the regression suite. Capability scores show current gaps. The gate compares regression averages with A/A fail lines and checks saved case results for regressions.

Read the [evaluation playbook](evaluation-playbook.md) for score definitions, the comparison with RAG metrics, baseline generation, and the CI flow.

Run a live evaluation with `EVAL_TOKEN` set:

```bash
EVAL_MODE=live pnpm --filter evals eval
```

Run five A/A measurements on staging with `pnpm --filter evals aa`. Then generate the median baseline with `pnpm --filter evals baseline`.
