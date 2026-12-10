import type { Field, Rng } from '@tb/core'

type X = Partial<Field>
export const f = {
  text: (key: string, label: string, x: X = {}): Field => ({ key, label, type: 'text', ...x }),
  area: (key: string, label: string, x: X = {}): Field => ({ key, label, type: 'textarea', hideInTable: true, ...x }),
  num: (key: string, label: string, x: X = {}): Field => ({ key, label, type: 'number', ...x }),
  money: (key: string, label: string, x: X = {}): Field => ({ key, label, type: 'money', ...x }),
  pct: (key: string, label: string, x: X = {}): Field => ({ key, label, type: 'percent', ...x }),
  date: (key: string, label: string, x: X = {}): Field => ({ key, label, type: 'date', ...x }),
  phone: (key: string, label: string, x: X = {}): Field => ({ key, label, type: 'phone', hideInTable: true, ...x }),
  email: (key: string, label: string, x: X = {}): Field => ({ key, label, type: 'email', hideInTable: true, ...x }),
  sel: (key: string, label: string, options: string[], x: X = {}): Field => ({ key, label, type: 'select', options, ...x }),
  ref: (key: string, label: string, ref: string, x: X = {}): Field => ({ key, label, type: 'ref', ref, ...x }),
  code: (key: string, label: string): Field => ({ key, label, type: 'text', hideInForm: true }),
  calc: (key: string, label: string, type: Field['type'] = 'number', x: X = {}): Field => ({ key, label, type, hideInForm: true, ...x }),
  hidden: (key: string, label: string, type: Field['type'] = 'number'): Field => ({ key, label, type, hideInForm: true, hideInTable: true }),
}

export const N = { customers: 14, vendors: 9, products: 16, employees: 12, invoices: 40 }
export const id = (key: string, n: number, r: Rng) => `${key}-${r.int(1, n)}`
export const A = (n: number) => Array.from({ length: n }, (_, i) => i)
export const monthOf = (d: string) => d.slice(0, 7)
