import { useEffect, useState } from 'react'

import { getHealth } from '../services/api/http-client.ts'
import { Button } from '../ui/button.tsx'

export function HomeScreen() {
  const [ok, setOk] = useState<boolean | null>(null)

  useEffect(() => {
    void getHealth()
      .then((body) => setOk(body.ok))
      .catch(() => setOk(false))
  }, [])

  const status = ok === null ? 'Checking the API.' : ok ? 'The API is up.' : 'The API did not answer.'

  return (
    <section className="mx-auto mt-16 max-w-xl">
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Start here.</h1>
      <p className="mt-3 text-mute">Rename the Workers, then add the first route.</p>
      <div className="surface-card mt-8 flex items-center justify-between gap-4 px-5 py-4 text-sm text-ink">
        <span>{status}</span>
        <Button type="button" disabled>
          Add a route
        </Button>
      </div>
    </section>
  )
}
