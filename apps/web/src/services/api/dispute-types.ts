import type {
  ActionType,
  FailureReason,
  ModelMode,
  OperatorDecision,
  Outcome,
  PolicyDecision,
  PolicyReason,
  Recommendation,
  RiskTier,
  RunStatus,
  StepKind,
  StepStatus,
} from 'refund-guard-domain'

export type PendingAction = {
  actionType: ActionType
  amountMinor: number
  currency: string
  lineIds: string[]
  idempotencyKey: string
}

export type Handoff = {
  reason: string
  candidateLineIds: string[]
}

export type BriefSentence = {
  text: string
  sourceSeqs: number[]
}

export type DisputeBrief = {
  grounded: boolean
  sentences: BriefSentence[]
  recommendation: Recommendation
  recommendationReason: BriefSentence
}

export type DisputeSummary = {
  disputeId: string
  customerMessage?: string | null
  claim?: { remedy?: string; items?: { lineId: string; claimType: string }[]; handoffReason?: string } | null
  status: RunStatus
  version: number
  outcome: Outcome | null
  failureReason: FailureReason | null
  policyDecision: PolicyDecision | null
  policyReasons: PolicyReason[]
  amountMinor: number | null
  currency: string | null
  modelMode: ModelMode
  budgetFallback: boolean
  riskTier: RiskTier | null
  pendingAction: PendingAction | null
  handoff: Handoff | null
  brief: DisputeBrief | null
  createdAt: number
  updatedAt: number
}

export type DisputeStep = {
  seq: number
  refSeq?: number | null
  kind: StepKind
  name: string | null
  status: StepStatus
  attempt: number
  idempotencyKey: string | null
  input: unknown
  output: unknown
  errorCode: string | null
  errorMessage: string | null
  latencyMs: number | null
  inputTokens: number | null
  outputTokens: number | null
}

export type DisputeDetail = DisputeSummary & {
  steps: DisputeStep[]
}

export type WaitingRow = DisputeSummary & {
  itemLabel: string | null
  orderId: string | null
  complaint: string | null
}

export type DisputeList = {
  disputes: WaitingRow[]
  nextCursor: string | null
}

export type ComplaintFault = {
  tool: string
  mode: string
  count: number
}

export type FileComplaint = {
  disputeId: string
  orderId: string
  userId: string
  customerMessage: string
  claim?: { remedy?: string; items?: { lineId: string; claimType: string }[]; handoffReason?: string }
  chaos?: {
    tool?: string
    mode?: string
    count?: number
    crashAfterCommit?: boolean
  }
  modelMode?: string
}

export type CreatedDispute = {
  disputeId: string
  status: RunStatus
  version: number
}

export type ResumeBody = {
  decision: OperatorDecision
  expectedVersion: number
  reason?: string
  lineIds?: string[]
}
