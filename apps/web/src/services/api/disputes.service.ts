import { CHAOS_MODE, READ_TOOL, RUN_STATUS } from 'refund-guard-domain'

import type { ApiResult } from './http-client.ts'
import { requestWithSandbox } from './sandboxes.service.ts'
import type { CreatedDispute, DisputeDetail, DisputeList, FileComplaint, ResumeBody } from './dispute-types.ts'

export async function sendComplaint(input: { orderId: string; customerMessage: string }): Promise<ApiResult<CreatedDispute>> {
  const body: FileComplaint = { orderId: input.orderId, customerMessage: input.customerMessage }
  return postDispute(body)
}

export async function sendComplaintWithFault(input: {
  orderId: string
  customerMessage: string
}): Promise<ApiResult<CreatedDispute>> {
  const chaos = { tool: READ_TOOL.GET_ORDER, mode: CHAOS_MODE.TIMEOUT, count: 1 }
  const body: FileComplaint = { orderId: input.orderId, customerMessage: input.customerMessage, chaos }
  return postDispute(body)
}

export async function getDispute(disputeId: string): Promise<ApiResult<DisputeDetail>> {
  const request = { path: `/api/v1/disputes/${disputeId}` }
  return requestWithSandbox<DisputeDetail>(request)
}

export async function listWaitingDisputes(): Promise<ApiResult<DisputeList>> {
  const request = { path: `/api/v1/disputes?status=${RUN_STATUS.AWAITING_APPROVAL}` }
  return requestWithSandbox<DisputeList>(request)
}

export async function resumeDispute(disputeId: string, body: ResumeBody): Promise<ApiResult<DisputeDetail>> {
  const request = { path: `/api/v1/disputes/${disputeId}/resume`, method: 'POST', body }
  return requestWithSandbox<DisputeDetail>(request)
}

async function postDispute(body: FileComplaint): Promise<ApiResult<CreatedDispute>> {
  const request = { path: '/api/v1/disputes', method: 'POST', body }
  return requestWithSandbox<CreatedDispute>(request)
}
