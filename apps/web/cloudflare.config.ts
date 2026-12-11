import { defineConfig } from 'cf/config'

const config = {
  worker: {
    name: 'refund-guard-staging-web',
    compatibilityDate: '2026-12-10',
    assets: { notFoundHandling: 'single-page-application' as const },
    workersDev: true,
  },
}

export default defineConfig(config)
