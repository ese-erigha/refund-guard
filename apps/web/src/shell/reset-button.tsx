import { useState } from 'react'

import { navigate } from '../routing/navigate.ts'
import { resetSandbox } from '../services/api/sandboxes.service.ts'
import { BUTTON_VARIANT, Button } from '../ui/button.tsx'

const RESET_CONFIRM = 'This throws away this visit and starts a new one. Your cases will be gone.'

export function ResetButton() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function reset(): Promise<void> {
    if (!window.confirm(RESET_CONFIRM)) return
    setPending(true)
    setError(null)
    const result = await resetSandbox()
    setPending(false)
    if (!result.ok) {
      setError(result.error.message)
      return
    }
    navigate('/')
  }

  return (
    <div className="flex items-center gap-3">
      {error ? <span className="text-sm text-danger">{error}</span> : null}
      <Button type="button" variant={BUTTON_VARIANT.DANGER} disabled={pending} onClick={() => void reset()}>
        {pending ? 'Starting over...' : 'Start over'}
      </Button>
    </div>
  )
}
