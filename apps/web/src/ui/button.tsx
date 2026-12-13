import type { ButtonHTMLAttributes } from 'react'

export const BUTTON_VARIANT = {
  PRIMARY: 'primary',
  SECONDARY: 'secondary',
  GHOST: 'ghost',
  DANGER: 'danger',
} as const

type ButtonVariant = (typeof BUTTON_VARIANT)[keyof typeof BUTTON_VARIANT]

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  [BUTTON_VARIANT.PRIMARY]: 'bg-ink text-white shadow-card hover:bg-ink-soft',
  [BUTTON_VARIANT.SECONDARY]: 'border border-line bg-surface text-ink shadow-card hover:bg-sunken',
  [BUTTON_VARIANT.GHOST]: 'bg-transparent text-mute hover:text-ink',
  [BUTTON_VARIANT.DANGER]: 'border border-danger/30 bg-danger-tint text-danger hover:bg-white',
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
}

export function Button({ variant = BUTTON_VARIANT.PRIMARY, className, ...props }: ButtonProps) {
  const classes = [
    'inline-flex h-10 items-center justify-center rounded-xl px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40',
    VARIANT_CLASS[variant],
    className ?? '',
  ].join(' ')
  return <button className={classes} {...props} />
}
