import { BUDGET_BANNER } from '../approval/decision-state.ts'

export function BudgetBanner() {
  return (
    <p className="mb-6 rounded-2xl border border-warning/30 bg-warning-tint px-4 py-3 text-sm text-warning">{BUDGET_BANNER}</p>
  )
}
