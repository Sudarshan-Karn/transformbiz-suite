import { useEffect, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { X, Search } from 'lucide-react'
import { cn, toneOf } from './util'
import type { Tone } from './types'
import { icon } from './icons'

export const TONE_TEXT: Record<Tone, string> = { green: '#166534', amber: '#92400e', red: '#b91c1c', blue: '#1e40af', violet: '#5b21b6', teal: '#115e59', slate: '#57534e' }
export const TONE_DOT_HEX: Record<Tone, string> = { green: '#16a34a', amber: '#d97706', red: '#dc2626', blue: '#2563eb', violet: '#7c3aed', teal: '#0d9488', slate: '#a8a29e' }
export const TONE_DOT: Record<Tone, string> = { green: 'bg-emerald-600', amber: 'bg-amber-600', red: 'bg-red-600', blue: 'bg-blue-600', violet: 'bg-violet-600', teal: 'bg-teal-600', slate: 'bg-stone-400' }

/** Status: a coloured dot + text. Deliberately not a pill. */
export function Badge({ value, tone }: { value: ReactNode; tone?: Tone }) {
  const t = tone ?? toneOf(value)
  return <span className="tag" style={{ color: TONE_TEXT[t] }}><i style={{ background: TONE_DOT_HEX[t] }} />{value}</span>
}

export function Button({ variant = 'ghost', className, icon: Ic, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger'; icon?: string }) {
  const I = Ic ? icon(Ic) : null
  return <button {...rest} className={cn('btn', `btn-${variant}`, className)}>{I && <I size={15} strokeWidth={1.8} />}{children}</button>
}

export function Drawer({ open, onClose, title, subtitle, children, footer, wide }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-[#0f1a33]/50" onClick={onClose} />
      <div className={cn('slide-in relative flex h-full w-full flex-col border-l border-line2 bg-surface shadow-[-24px_0_60px_-30px_rgba(26,24,18,.45)]', wide ? 'max-w-2xl' : 'max-w-lg')}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-7 pb-4 pt-6">
          <div className="min-w-0">{subtitle && <p className="kicker mb-1.5">{subtitle}</p>}<h3 className="display text-[26px] font-semibold leading-tight">{title}</h3></div>
          <button aria-label="Close" onClick={onClose} className="-mr-2 rounded-md p-1.5 text-mute hover:bg-paper hover:text-ink"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-7 py-6">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-paper/60 px-7 py-4">{footer}</div>}
      </div>
    </div>
  )
}

export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-[#0f1a33]/50" onClick={onClose} />
      <div className="fade-in relative w-full max-w-md rounded-lg border border-line2 bg-surface p-6 shadow-2xl">
        <h3 className="display text-xl font-semibold">{title}</h3>
        <div className="mt-2 text-sm leading-relaxed text-mute">{children}</div>
        <div className="mt-6 flex justify-end gap-2">{footer}</div>
      </div>
    </div>
  )
}

export function PageHeader({ title, subtitle, actions, kicker }: { title: string; subtitle?: string; actions?: ReactNode; kicker?: string; icon?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-line2 pb-5">
      <div className="min-w-0">
        {kicker && <p className="kicker mb-1.5 text-accent-ink">{kicker}</p>}
        <h1 className="display text-[34px] font-semibold leading-none">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-[13.5px] text-mute">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="relative">
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
      <input className="input !pl-9" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  )
}

export function Empty({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="px-6 py-16 text-center">
      <p className="display text-xl font-semibold">{title}</p>
      {hint && <p className="mt-1 text-sm text-mute">{hint}</p>}
      <div className="mt-4">{children}</div>
    </div>
  )
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const initials = name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return <div className="grid shrink-0 place-items-center rounded-full font-semibold" style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${h} 32% 86%)`, color: `hsl(${h} 45% 28%)` }}>{initials}</div>
}

export function Progress({ value, tone = 'blue' }: { value: number; tone?: Tone }) {
  return <div className="h-1.5 w-full min-w-[72px] overflow-hidden rounded-full bg-line"><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: TONE_DOT_HEX[tone] }} /></div>
}
