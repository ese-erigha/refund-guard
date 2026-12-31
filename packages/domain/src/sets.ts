export const RUN_STATUS = {
  PENDING: 'PENDING',
  RUNNING: 'RUNNING',
  AWAITING_APPROVAL: 'AWAITING_APPROVAL',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
} as const

export const OUTCOME = {
  REFUNDED: 'REFUNDED',
  REPLACED: 'REPLACED',
  DENIED: 'DENIED',
  REJECTED_BY_OPERATOR: 'REJECTED_BY_OPERATOR',
} as const

export const FAILURE_REASON = {
  MAX_STEPS_EXCEEDED: 'MAX_STEPS_EXCEEDED',
  RETRIES_EXHAUSTED: 'RETRIES_EXHAUSTED',
  INVALID_MODEL_OUTPUT: 'INVALID_MODEL_OUTPUT',
  CONTRACT_VIOLATION: 'CONTRACT_VIOLATION',
} as const

export const CLAIM_TYPE = {
  LOST: 'LOST',
  DAMAGED: 'DAMAGED',
  OTHER: 'OTHER',
} as const

export const REMEDY = {
  REFUND: 'REFUND',
  REPLACEMENT: 'REPLACEMENT',
} as const

export const RISK_TIER = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
} as const

export const POLICY_DECISION = {
  AUTO_APPROVE: 'AUTO_APPROVE',
  REQUIRE_APPROVAL: 'REQUIRE_APPROVAL',
  AUTO_DENY: 'AUTO_DENY',
} as const

export const POLICY_REASON = {
  ORDER_USER_MISMATCH: 'ORDER_USER_MISMATCH',
  NOTHING_REFUNDABLE: 'NOTHING_REFUNDABLE',
  HIGH_RISK_STALE_CLAIM: 'HIGH_RISK_STALE_CLAIM',
  HIGH_RISK: 'HIGH_RISK',
  UNSUPPORTED_CURRENCY: 'UNSUPPORTED_CURRENCY',
  AMOUNT_OVER_LIMIT: 'AMOUNT_OVER_LIMIT',
  MEDIUM_RISK: 'MEDIUM_RISK',
  NO_EVIDENCE: 'NO_EVIDENCE',
  EVIDENCE_AND_LOW_RISK: 'EVIDENCE_AND_LOW_RISK',
  AGENT_REQUESTED_HUMAN: 'AGENT_REQUESTED_HUMAN',
  POLICY_UNCONFIRMED: 'POLICY_UNCONFIRMED',
} as const

export const RECOMMENDATION = {
  APPROVE: 'approve',
  REJECT: 'reject',
  UNSURE: 'unsure',
} as const

export const READ_TOOL = {
  GET_ORDER: 'get_order',
  GET_SHIPMENT_TRACKING: 'get_shipment_tracking',
  GET_USER_RISK_PROFILE: 'get_user_risk_profile',
} as const

export const MODEL_ANSWER = {
  CALL_TOOL: 'call_tool',
  PROPOSE_RESOLUTION: 'propose_resolution',
  REQUEST_HUMAN: 'request_human',
  INVALID: 'invalid',
} as const

export const CLAIM_READ = {
  CLAIM: 'claim',
  NO_CLAIM: 'no_claim',
} as const

export const COMMENT_CHECK = {
  MATCH: 'match',
  CONFLICT: 'conflict',
} as const

export const ACTION_TYPE = {
  REFUND: 'refund',
  REPLACEMENT: 'replacement',
} as const

export const STEP_KIND = {
  MODEL: 'model',
  TOOL: 'tool',
  POLICY: 'policy',
  BRIEF: 'brief',
  DECISION: 'decision',
  TRANSITION: 'transition',
  ERROR: 'error',
} as const

export const STEP_STATUS = {
  STARTED: 'started',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
} as const

export const STEP_ACTOR = {
  MODEL: 'model',
  SYSTEM: 'system',
  VISITOR: 'visitor',
} as const

export const STEP_NAME = {
  MODEL: 'model',
  GUARD: 'guard',
  CRASH: 'crash',
  EVALUATE: 'evaluate',
  HANDOFF: 'handoff',
  TEMPLATE: 'template',
  POLICY: 'policy',
  GET_ACTION_BY_KEY: 'get_action_by_key',
  CLAIM: 'claim',
  COMMENT: 'comment',
} as const

export const POLICY_STATUS = {
  CONFIRMED: 'confirmed',
  NEEDS_REVIEW: 'needs_review',
} as const

export const MESSAGE_ROLE = {
  SYSTEM: 'system',
  USER: 'user',
} as const

export const HTTP_METHOD = {
  GET: 'GET',
  HEAD: 'HEAD',
  POST: 'POST',
  OPTIONS: 'OPTIONS',
} as const

export const OPERATOR_DECISION = {
  APPROVE: 'approve',
  REJECT: 'reject',
} as const

export const MODEL_MODE = {
  LIVE: 'live',
  SCRIPTED: 'scripted',
} as const

export const TOOL_ERROR_CODE = {
  TIMEOUT: 'TIMEOUT',
  UPSTREAM_ERROR: 'UPSTREAM_ERROR',
  RATE_LIMITED: 'RATE_LIMITED',
  NOT_FOUND: 'NOT_FOUND',
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  NOT_REFUNDABLE: 'NOT_REFUNDABLE',
} as const

export const CHAOS_MODE = {
  TIMEOUT: 'timeout',
  ERROR_500: 'error_500',
  ERROR_429: 'error_429',
  SCHEMA_DRIFT: 'schema_drift',
} as const

export const SHIPMENT_STATUS = {
  IN_TRANSIT: 'in_transit',
  DELIVERED: 'delivered',
  LOST: 'lost',
  RETURNED: 'returned',
} as const

export const SHIPMENT_EVENT = {
  SCAN: 'scan',
  DELAY: 'delay',
  EXCEPTION: 'exception',
  DAMAGE: 'damage',
  DELIVERED: 'delivered',
} as const

export const POLICY_CLAUSE_ID = {
  LIMIT: 'limit',
  WINDOW: 'window',
  EVIDENCE_LOST: 'evidence-lost',
  EVIDENCE_DAMAGED: 'evidence-damaged',
  EVIDENCE_OTHER: 'evidence-other',
} as const

export const ERROR_CODE = {
  NOT_FOUND: 'not_found',
  UNAUTHORIZED: 'unauthorized',
  RATE_LIMITED: 'rate_limited',
  BAD_REQUEST: 'bad_request',
  VALIDATION: 'validation_error',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  NOT_AWAITING_APPROVAL: 'NOT_AWAITING_APPROVAL',
  LINE_IDS: 'LINE_IDS',
  DISPUTE_ID_CONFLICT: 'DISPUTE_ID_CONFLICT',
  CONFLICT: 'conflict',
  POLICY: 'policy',
  REQUEST_FAILED: 'error',
} as const

export const PACKAGE_NAME = 'refund-guard-domain'

type ClosedSet = Record<string, string>

export function isMember<T extends ClosedSet>(set: T, value: string): value is T[keyof T] {
  return Object.values(set).includes(value)
}

export type RunStatus = (typeof RUN_STATUS)[keyof typeof RUN_STATUS]
export type Outcome = (typeof OUTCOME)[keyof typeof OUTCOME]
export type FailureReason = (typeof FAILURE_REASON)[keyof typeof FAILURE_REASON]
export type ClaimType = (typeof CLAIM_TYPE)[keyof typeof CLAIM_TYPE]
export type Remedy = (typeof REMEDY)[keyof typeof REMEDY]
export type RiskTier = (typeof RISK_TIER)[keyof typeof RISK_TIER]
export type PolicyDecision = (typeof POLICY_DECISION)[keyof typeof POLICY_DECISION]
export type PolicyReason = (typeof POLICY_REASON)[keyof typeof POLICY_REASON]
export type Recommendation = (typeof RECOMMENDATION)[keyof typeof RECOMMENDATION]
export type ReadTool = (typeof READ_TOOL)[keyof typeof READ_TOOL]
export type ModelAnswer = (typeof MODEL_ANSWER)[keyof typeof MODEL_ANSWER]
export type ClaimReadKind = (typeof CLAIM_READ)[keyof typeof CLAIM_READ]
export type CommentCheckKind = (typeof COMMENT_CHECK)[keyof typeof COMMENT_CHECK]
export type ActionType = (typeof ACTION_TYPE)[keyof typeof ACTION_TYPE]
export type StepKind = (typeof STEP_KIND)[keyof typeof STEP_KIND]
export type StepStatus = (typeof STEP_STATUS)[keyof typeof STEP_STATUS]
export type StepActor = (typeof STEP_ACTOR)[keyof typeof STEP_ACTOR]
export type StepName = (typeof STEP_NAME)[keyof typeof STEP_NAME]
export type PolicyStatus = (typeof POLICY_STATUS)[keyof typeof POLICY_STATUS]
export type MessageRole = (typeof MESSAGE_ROLE)[keyof typeof MESSAGE_ROLE]
export type HttpMethod = (typeof HTTP_METHOD)[keyof typeof HTTP_METHOD]
export type OperatorDecision = (typeof OPERATOR_DECISION)[keyof typeof OPERATOR_DECISION]
export type ModelMode = (typeof MODEL_MODE)[keyof typeof MODEL_MODE]
export type ToolErrorCode = (typeof TOOL_ERROR_CODE)[keyof typeof TOOL_ERROR_CODE]
export type ChaosMode = (typeof CHAOS_MODE)[keyof typeof CHAOS_MODE]
export type ShipmentStatus = (typeof SHIPMENT_STATUS)[keyof typeof SHIPMENT_STATUS]
export type ShipmentEventKind = (typeof SHIPMENT_EVENT)[keyof typeof SHIPMENT_EVENT]
export type ErrorCode = (typeof ERROR_CODE)[keyof typeof ERROR_CODE]
