import { useState } from 'react'

import { navigate } from '../routing/navigate.ts'
import { resetSandbox } from '../services/api/sandboxes.service.ts'
import { BUTTON_VARIANT, Button } from '../ui/button.tsx'

export function ResetButton() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function reset(): Promise<void> {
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
        Start over
      </Button>
    </div>
  )
}
