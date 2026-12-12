// Keys and buyer marks. Shared by the key server and scripts/license/*.
//
// A key looks like TB-7K3QM-X2P9D-H4WNA-8RTEC (100 random bits). A mark is 8 characters
// (40 random bits) that is hidden in each sold copy in three places, so a leaked copy can be
// traced to its buyer even if the license key has been taken out:
//   1. packages/core/src/license.config.json  "mark": "7K3QMX2P"
//   2. the CSS of every app                    --tb-build: 7k3qmx2p4h   (mark + 2 check characters)
//   3. each app's index.html                   <meta name="generator" content="tb-core 1.<hi>.<lo>">

export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford base32: no I, L, O, U

export function randomChars(n) {
  const bytes = crypto.getRandomValues(new Uint8Array(n))
  return [...bytes].map((b) => ALPHABET[b & 31]).join('')
}

export const newKey = () => `TB-${[0, 1, 2, 3].map(() => randomChars(5)).join('-')}`
export const newMark = () => randomChars(8)
export const isKey = (s) => typeof s === 'string' && /^TB-[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/.test(s)
export const isMark = (s) => typeof s === 'string' && /^[0-9A-HJKMNP-TV-Z]{8}$/.test(s)

const check = (mark) => {
  let sum = 0
  for (let i = 0; i < mark.length; i++) sum = (sum * 7 + ALPHABET.indexOf(mark[i]) + 1) % 1024
  return ALPHABET[sum >> 5] + ALPHABET[sum & 31]
}

/** The value written into the CSS variable --tb-build. */
export const buildVar = (mark) => (mark + check(mark)).toLowerCase()

/** Reads a --tb-build value back into a mark, or null if it doesn't check out. */
export function parseBuildVar(v) {
  const s = String(v || '').trim().toUpperCase()
  if (!/^[0-9A-HJKMNP-TV-Z]{10}$/.test(s)) return null
  const mark = s.slice(0, 8)
  return check(mark) === s.slice(8) ? mark : null
}

const toInt = (mark) => [...mark].reduce((n, c) => n * 32n + BigInt(ALPHABET.indexOf(c)), 0n)
const fromInt = (n) => { let s = ''; for (let i = 0; i < 8; i++) { s = ALPHABET[Number(n % 32n)] + s; n /= 32n } return s }

/** The version number written into <meta name="generator" content="tb-core 1.<hi>.<lo>">. */
export function metaVersion(mark) {
  const n = toInt(mark)
  return `1.${n >> 20n}.${n & 0xfffffn}`
}

/** Reads "tb-core 1.<hi>.<lo>" (or just "1.<hi>.<lo>") back into a mark. */
export function parseMetaVersion(v) {
  const m = String(v || '').match(/1\.(\d{1,7})\.(\d{1,7})\b/)
  if (!m) return null
  const hi = BigInt(m[1]), lo = BigInt(m[2])
  if (hi >= 1n << 20n || lo >= 1n << 20n) return null
  return fromInt((hi << 20n) | lo)
}

/** Store product ids (apps/portal/src/pricing.json) to the app folders a key may run. "*" means every app. */
export const PRODUCT_APPS = {
  // the 360° CRM package (Dec 12): Checklist (workflow-automation) and Delegation are separate products
  crm: ['crm-360', 'kpi-tracker', 'sales-workflow', 'payment-manager', 'inventory', 'procurement', 'hr-payroll'],
  crm360: ['crm-360'],
  delegation: ['delegation'],
  kpi: ['kpi-tracker'],
  sales: ['sales-workflow'],
  payments: ['payment-manager'],
  inventory: ['inventory'],
  procurement: ['procurement'],
  payroll: ['hr-payroll'],
  workflow: ['workflow-automation'],
}
export const ALL_APPS = ['crm-360', 'delegation', 'kpi-tracker', 'sales-workflow', 'payment-manager', 'inventory', 'procurement', 'hr-payroll', 'workflow-automation']

export const appsForProducts = (products) => {
  const out = new Set()
  for (const p of products || []) for (const a of PRODUCT_APPS[p] || []) out.add(a)
  return out.has('*') ? ['*'] : [...out]
}
export const appAllowed = (apps, app) => (apps || []).includes('*') || (apps || []).includes(app)
export const normDomain = (host) => String(host || '').trim().toLowerCase().replace(/\.$/, '').replace(/^www\./, '')
export const isDomain = (d) => typeof d === 'string' && d.length <= 253 && /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(d)
