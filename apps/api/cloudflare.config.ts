import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

const config = {
  worker: {
    name: 'refund-guard-staging-api',
    entrypoint,
    compatibilityDate: '2026-12-10',
    observability: { enabled: true, traces: { enabled: true } },
    workersDev: true,
    env: {
      WEB_ORIGIN: bindings.text('https://refund-guard-staging-web.ese-erigha.workers.dev'),
    },
  },
}

export default defineConfig(config)
