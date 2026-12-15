import { useEffect, useRef } from 'react'

import { bindTurnstile } from '../auth/turnstile-client.ts'
import { TURNSTILE_SITE_KEY } from '../config/public-config.ts'
import { openSandbox } from '../services/api/sandboxes.service.ts'

export function SandboxHost() {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    bindTurnstile(TURNSTILE_SITE_KEY, node)
    void openSandbox()
  }, [])

  return <div ref={ref} />
}
