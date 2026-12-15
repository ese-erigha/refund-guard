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
    ],
    exports: {
      DisputeRun: exports.durableObject({ storage: 'sqlite' }),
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
      SESSION_SIGNING_KEY: bindings.secret(),
      TURNSTILE_SECRET_KEY: bindings.secret(),
      SANDBOX_CREATE_LIMITER: bindings.rateLimit({ namespace: '1001', simple: { limit: 30, period: 60 } }),
    },
  },
}

export default defineConfig(config)
