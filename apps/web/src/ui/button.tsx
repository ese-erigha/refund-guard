import type { ButtonHTMLAttributes } from 'react'

const CLASS_NAME =
  'inline-flex h-10 items-center justify-center rounded-xl bg-ink px-4 text-sm font-medium text-white shadow-card hover:bg-ink-soft disabled:cursor-not-allowed'

export function Button(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={CLASS_NAME} {...props} />
}
