type TurnstileApi = {
  render(element: HTMLElement, options: { sitekey: string; callback(token: string): void; 'error-callback'(): void }): string
}

let mint: () => Promise<string> = async () => ''

export function useTurnstileMint(next: () => Promise<string>): void {
  mint = next
}

export function mintTurnstileToken(): Promise<string> {
  return mint()
}

export function bindTurnstile(siteKey: string, element: HTMLElement): void {
  if (!siteKey) {
    useTurnstileMint(async () => '')
    return
  }
  useTurnstileMint(() => renderTurnstile(element, siteKey))
}

async function renderTurnstile(element: HTMLElement, siteKey: string): Promise<string> {
  const api = await loadTurnstile()
  return new Promise((resolve, reject) => {
    const options = {
      sitekey: siteKey,
      callback: (token: string) => resolve(token),
      'error-callback': () => reject(new Error('The visitor check failed.')),
    }
    api.render(element, options)
  })
}

function loadTurnstile(): Promise<TurnstileApi> {
  const current = readApi()
  if (current) return Promise.resolve(current)
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = () => {
      const api = readApi()
      if (!api) reject(new Error('The visitor check did not load.'))
      else resolve(api)
    }
    script.onerror = () => reject(new Error('The visitor check did not load.'))
    document.head.appendChild(script)
  })
}

function readApi(): TurnstileApi | null {
  const host = window as Window & { turnstile?: TurnstileApi }
  return host.turnstile ?? null
}
