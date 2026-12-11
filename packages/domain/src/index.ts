export const PACKAGE_NAME = 'refund-guard-domain'

export const ERROR_CODE = {
  NOT_FOUND: 'not_found',
} as const

export type ErrorCode = (typeof ERROR_CODE)[keyof typeof ERROR_CODE]
