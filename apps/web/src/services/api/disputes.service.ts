import { CHAOS_MODE, MODEL_MODE, READ_TOOL, RUN_STATUS } from 'refund-guard-domain'

import type { ApiResult } from './http-client.ts'
import { requestWithSandbox } from './sandboxes.service.ts'
import type { CreatedDispute, DisputeDetail, DisputeList, FileComplaint, ResumeBody } from './dispute-types.ts'

type ComplaintInput = {
  orderId: string
  userId: string
  customerMessage: string
  claim?: FileComplaint['claim']
  chaos?: FileComplaint['chaos']
}

export async function sendComplaint(input: ComplaintInput): Promise<ApiResult<CreatedDispute>> {
  return postDispute(complaintBody(input))
}

export async function sendComplaintWithFault(input: ComplaintInput): Promise<ApiResult<CreatedDispute>> {
  const chaos = { tool: READ_TOOL.GET_ORDER, mode: CHAOS_MODE.TIMEOUT, count: 1, ...input.chaos }
  return postDispute(complaintBody({ ...input, chaos }))
}

function complaintBody(input: ComplaintInput): FileComplaint {
  return {
    disputeId: `d_${crypto.randomUUID()}`,
    orderId: input.orderId,
    userId: input.userId,
    customerMessage: input.customerMessage,
    claim: input.claim,
    chaos: input.chaos,
    modelMode: MODEL_MODE.LIVE,
  }
}

export async function getDispute(disputeId: string): Promise<ApiResult<DisputeDetail>> {
  const request = { path: `/api/v1/disputes/${disputeId}` }
  return requestWithSandbox<DisputeDetail>(request)
}

export async function listWaitingDisputes(): Promise<ApiResult<DisputeList>> {
  const request = { path: `/api/v1/disputes?status=${RUN_STATUS.AWAITING_APPROVAL}` }
  return requestWithSandbox<DisputeList>(request)
}

export async function listDisputes(): Promise<ApiResult<DisputeList>> {
  const request = { path: '/api/v1/disputes' }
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
