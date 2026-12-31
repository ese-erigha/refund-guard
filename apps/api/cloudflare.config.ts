import { bindings, defineConfig, exports, triggers } from 'cf/config'
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

const config = {
  worker: {
    name: 'refund-guard-staging-api',
    entrypoint,
    compatibilityDate: '2026-12-10',
    observability: { enabled: true, traces: { enabled: true } },
    workersDev: true,
    triggers: [
      triggers.queue({
        name: 'refund-guard-staging-events',
        deadLetterQueue: 'refund-guard-staging-events-dlq',
      }),
      triggers.scheduled({ schedule: '0 3 * * *' }),
    ],
    exports: {
      DisputeRun: exports.durableObject({ storage: 'sqlite' }),
      SpendGuard: exports.durableObject({ storage: 'sqlite' }),
    },
    env: {
      WEB_ORIGIN: bindings.text('https://refund-guard-staging-web.ese-erigha.workers.dev'),
      AI_GATEWAY_ACCOUNT_ID: bindings.text('ebdd8a56ec566f7624f98652addd5ecf'),
      AI_GATEWAY_ID: bindings.text('refund-guard-staging-ai-gateway'),
      AGENT_MODEL_ID: bindings.text('anthropic/claude-haiku-5.5'),
      OPENROUTER_API_KEY: bindings.secret(),
      AI_GATEWAY_TOKEN: bindings.secret(),
      ENGINE_DB: bindings.d1({
        id: '4e4372af-f7a6-42f0-9e24-45d11536afed',
        name: 'refund-guard-staging-db',
      }),
      EVENTS: bindings.queue({ name: 'refund-guard-staging-events' }),
      DISPUTE_RUN: bindings.durableObject({
        worker: 'refund-guard-staging-api',
        exportName: 'DisputeRun',
      }),
      EVAL_TOKEN: bindings.secret(),
      MCP_TOKEN: bindings.secret(),
      MCP_PUBLIC_TOKEN: bindings.text('42c95d0fff7a4dda81393bf299cdc61a42453df78d685268dd878f6b2da566b5'),
      SESSION_SIGNING_KEY: bindings.secret(),
      TURNSTILE_SECRET_KEY: bindings.secret(),
      SANDBOX_CREATE_LIMITER: bindings.rateLimit({ namespace: '1001', simple: { limit: 30, period: 60 } }),
      SANDBOX_LIMITER: bindings.rateLimit({ namespace: '1002', simple: { limit: 20, period: 60 } }),
      MODEL_DAILY_BUDGET_MICROS_DEMO: bindings.text('5000000'),
      SPEND_GUARD: bindings.durableObject({
        worker: 'refund-guard-staging-api',
        exportName: 'SpendGuard',
      }),
      COMMERCE_DB: bindings.d1({
        id: '46ac473c-a1ea-468a-a421-8513767c0b1f',
        name: 'refund-guard-staging-commerce-db',
      }),
    },
  },
}

export default defineConfig(config)
