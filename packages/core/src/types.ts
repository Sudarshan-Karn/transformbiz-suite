import type { ReactNode } from 'react'

export type Role = 'owner' | 'manager' | 'staff' | 'viewer'
export type Action = 'view' | 'create' | 'edit' | 'delete'
export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'slate' | 'teal'

export type Row = { id: string; [k: string]: any }

export type FieldType =
  | 'text' | 'number' | 'money' | 'date' | 'select' | 'textarea'
  | 'boolean' | 'ref' | 'email' | 'phone' | 'percent'
  | 'lines' // GST line items: [{ item, product?, hsn, qty, unit?, rate, gstRate }]

export interface Field {
  key: string
  label: string
  type: FieldType
  options?: string[]
  ref?: string // entity key for type 'ref'
  required?: boolean
  hideInTable?: boolean
  hideInForm?: boolean // computed / system fields
  tabs?: boolean // use as status tabs on the list page
  filter?: boolean // show as filter dropdown
  hint?: string
  /** for type 'lines': the ref field (and its entity) for the buyer whose GSTIN decides CGST+SGST vs IGST */
  party?: { field: string; entity: string; label?: string }
  /** for type 'lines': the product field that fills a line's rate when a product is picked (default 'price'; purchase orders use 'cost') */
  rateField?: string
  /** for type 'lines': the row field holding a currency code (and the field with its rate in ₹). When it isn't INR, rates show in that currency and no GST is added: imports pay IGST at customs. */
  currency?: { field: string; fx?: string }
}

/** One GST line on an invoice or quotation */
export interface Line { item: string; product?: string; hsn: string; qty: number; unit?: string; rate: number; gstRate: number }

export interface Rng {
  next(): number
  int(a: number, b: number): number
  pick<T>(arr: T[]): T
  chance(p: number): boolean
  /** ISO date offset from today (negative = past) */
  day(offset: number): string
  dayBetween(from: number, to: number): string
  money(a: number, b: number, step?: number): number
}

export interface QuickAction {
  label: string | ((r: Row) => string)
  icon?: string
  tone?: 'green' | 'red' | 'blue' | 'slate'
  when: (r: Row) => boolean
  patch?: (r: Row, input: Row) => Partial<Row>
  run?: (r: Row, ctx: { save: (entityKey: string, row: Partial<Row>) => void }, input: Row) => void
  /** ask for these fields (or show a preview) in a dialog before running the action */
  form?: { title: string | ((r: Row) => string); fields: Field[] | ((r: Row) => Field[]); defaults?: (r: Row) => Partial<Row>; note?: string | ((r: Row) => string); submit?: string; validate?: (input: Row, r: Row) => string | null }
  verb?: string
  toast?: string
}

/** Reads a file (CSV or text) into new rows; the page shows the note and count before anything is added. */
export interface Importer {
  label: string
  hint?: string
  accept?: string
  parse: (text: string) => { rows: Partial<Row>[]; note?: string; error?: string }
}

/** A file built from one month of a register. */
export interface ExportDef {
  label: string
  /** one line under the picker: what the file is for and what to check before using it */
  hint?: string
  /** the 'YYYY-MM' month a row belongs to */
  month: (r: Row) => string | undefined
  build: (rows: Row[], month: string) => { name: string; text: string; type?: string }
}

export interface Entity {
  key: string
  label: string
  plural: string
  icon: string
  description?: string
  fields: Field[]
  titleField: string
  subtitleField?: string
  /** autonumber, e.g. { field:'code', prefix:'INV-', pad:4 } */
  autoCode?: { field: string; prefix: string; pad?: number }
  /** derive read-only fields; runs on seed and on every save */
  compute?: (row: Row) => Partial<Row>
  seed?: (r: Rng, get: (entityKey: string) => Row[]) => Partial<Row>[]
  /** entities whose seed must exist before this one's (when the link isn't a ref field) */
  seedAfter?: string[]
  /** runs after a row of this entity is saved or deleted, e.g. to update a linked record */
  afterWrite?: (row: Row) => void
  perms?: Partial<Record<Role, Action[]>>
  hideFrom?: Role[]
  kanban?: string // select field key to use as board columns
  printable?: boolean
  /** a custom printed copy (e.g. a payslip); the default lists every field */
  print?: (r: Row) => ReactNode
  actions?: QuickAction[]
  /** downloads built from the whole register for one month, e.g. a GSTR-1 sheet or a PF ECR file */
  exports?: ExportDef[]
  defaultSort?: { key: string; dir: 'asc' | 'desc' }
  /** money still to collect on a record: shows a UPI QR, a payment link and WhatsApp / email buttons in its drawer and on the print */
  collect?: (r: Row) => import('./paylink').Collectable | null
  /** who to message about this record (customer, supplier or employee): adds a WhatsApp / email button to its drawer */
  nudge?: (r: Row) => import('./nudge').Nudge | null | undefined
  /** bring rows in from a file the user picks, e.g. a bank statement CSV */
  importer?: Importer
  /** summary chips above the table */
  stats?: { label: string; agg: 'count' | 'sum'; field?: string; where?: (r: Row) => boolean; format?: 'money' | 'number' }[]
}

export type Widget =
  | {
      type: 'kpi'; label: string; entity: string; agg: 'count' | 'sum' | 'avg'; field?: string
      where?: (r: Row) => boolean; format?: 'money' | 'number' | 'percent'; hint?: string
      icon: string; tone?: Tone
    }
  | {
      type: 'chart'; kind: 'bar' | 'area' | 'pie' | 'hbar'; title: string; entity: string
      by: string; bucket?: 'month'; split?: string; agg: 'count' | 'sum' | 'avg'; field?: string
      where?: (r: Row) => boolean; span?: 4 | 6 | 8 | 12; money?: boolean; subtitle?: string
    }
  | {
      type: 'list'; title: string; entity: string; limit?: number; where?: (r: Row) => boolean
      sort?: { key: string; dir: 'asc' | 'desc' }; primary: string; secondary?: string
      badge?: string; value?: string; span?: 4 | 6 | 8 | 12; subtitle?: string
    }

export interface CustomPage {
  path: string
  label: string
  icon: string
  element: ReactNode
  roles?: Role[]
}

export interface ModuleDef {
  id: string
  name: string
  short: string
  tagline: string
  problem: string
  results: string
  features: string[]
  icon: string
  accent: string // hex, muted earthy tone used as the module's single accent
  homeLabel: string // name of the module's home screen, e.g. "Collections desk"
  quote: string // the pain, in the owner's own words
  proof: { big: string; label: string }[] // the module's headline results
  entities: Entity[]
  dashboard?: Widget[]
  home?: () => ReactNode
  pages?: CustomPage[]
  /** what needs attention now; shown in the top-bar bell and on the module home. Read rows with getRows. */
  alerts?: () => import('./blocks').Alert[]
  /** Numbers this module offers to the KPI tracker. A module that declares them shows up there with no change to the tracker. */
  metrics?: MetricDef[]
}

/**
 * One number a module keeps, which the KPI tracker can fetch.
 * calc gets rows through get(key), never from storage directly, so it works wherever the data lives.
 * flow: true counts or adds up what happened between from and to (inclusive ISO dates); false is how things stand now.
 */
export interface MetricDef {
  id: string // unique and never changed once released, e.g. 'sales.wonValue'; saved on each linked metric
  label: string
  unit: string // '₹ Lakh', '%', 'Items' …
  low?: boolean // lower is better
  category: 'Sales' | 'Finance' | 'Operations' | 'HR' | 'Customer'
  frequency: 'Daily' | 'Weekly' | 'Monthly'
  flow: boolean
  needs: string[] // register keys read, e.g. ['invoices']
  hint: string
  group?: string // shown instead of the module's name, e.g. '360 CRM'
  calc: (get: (key: string) => Row[], from: string, to: string) => number | null
}

export interface User {
  id: string
  name: string
  email: string
  role: Role
  title: string
  active: boolean
}
