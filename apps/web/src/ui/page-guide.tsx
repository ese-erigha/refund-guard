import { useState } from 'react'

const GUIDE_KEY = 'rg_page_guide_'

const GUIDE_STATE = {
  HIDDEN: 'hidden',
} as const

export function PageGuide({ page, text }: { page: string; text: string }) {
  const [visible, setVisible] = useState(() => guideIsOpen(page))
  if (!visible) return null
  return (
    <aside className="mb-6 rounded-2xl bg-accent-tint px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-ink">{text}</p>
        <button type="button" className="shrink-0 text-sm text-mute" onClick={() => hideGuide(page, setVisible)}>
          Hide
        </button>
      </div>
    </aside>
  )
}

function guideIsOpen(page: string): boolean {
  if (typeof sessionStorage === 'undefined') return true
  return sessionStorage.getItem(`${GUIDE_KEY}${page}`) !== GUIDE_STATE.HIDDEN
}

function hideGuide(page: string, setVisible: (visible: boolean) => void): void {
  sessionStorage.setItem(`${GUIDE_KEY}${page}`, GUIDE_STATE.HIDDEN)
  setVisible(false)
}
