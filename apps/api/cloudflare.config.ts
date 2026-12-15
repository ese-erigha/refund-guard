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
    },
  },
}

export default defineConfig(config)
