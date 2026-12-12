#!/usr/bin/env node
// Finds the buyer marks in a copy of the apps, to see who a leaked copy was sold to.
//
//   node scripts/license/trace-copy.mjs <folder | file.zip | https://web-address>
//
// It reads files only (it never runs or builds what it scans). With LICENSE_SERVER_URL and
// LICENSE_ADMIN_TOKEN set, it also looks each mark up on your key server and prints the buyer.
import { readdirSync, readFileSync, statSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseBuildVar, parseMetaVersion, isMark } from '../../services/license-server/src/marks.mjs'

const TEXT = new Set(['.json', '.css', '.html', '.htm', '.js', '.mjs', '.ts', '.tsx', '.jsx', '.map', '.txt', '.md'])
const PATTERNS = [
  ['license setting', /["']?mark["']?\s*:\s*["']([0-9A-HJKMNP-TV-Z]{8})["']/g, (m) => (isMark(m) ? m : null)],
  ['CSS --tb-build', /--tb-build\s*:\s*([0-9a-zA-Z]{10})\b/g, parseBuildVar],
  ['page generator tag', /tb-core\s+(1\.\d{1,7}\.\d{1,7})/g, parseMetaVersion],
]
const KEY_RE = /TB-[0-9A-HJKMNP-TV-Z]{5}(?:-[0-9A-HJKMNP-TV-Z]{5}){3}/g

/** Marks in one text. */
export function scanText(text, where) {
  const out = []
  for (const [kind, re, decode] of PATTERNS) for (const m of text.matchAll(re)) { const mark = decode(m[1]); if (mark) out.push({ kind, mark, where }) }
  for (const m of text.matchAll(KEY_RE)) out.push({ kind: 'license key', key: m[0], where })
  return out
}

/** Marks and license keys in every text file under a folder (node_modules and .git skipped). */
export function scan(dir) {
  const out = []
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (TEXT.has(extname(e.name).toLowerCase()) && statSync(p).size < 8e6) out.push(...scanText(readFileSync(p, 'utf8'), p.slice(dir.length + 1)))
    }
  }
  walk(dir)
  return out
}

async function scanUrl(url) {
  const out = []
  const get = async (u) => { const r = await fetch(u, { redirect: 'follow' }); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.text() }
  const html = await get(url)
  out.push(...scanText(html, url))
  const assets = new Set()
  for (const m of html.matchAll(/<(?:script[^>]+src|link[^>]+href)=["']([^"']+\.(?:js|css))["']/gi)) {
    const a = new URL(m[1], url)
    if (a.origin === new URL(url).origin) assets.add(a.href)
  }
  for (const a of assets) {
    try { out.push(...scanText(await get(a), a)) } catch (e) { console.warn(String(e.message)) }
  }
  return out
}

async function main() {
  const target = process.argv[2]
  if (!target) { console.error('Usage: node scripts/license/trace-copy.mjs <folder | file.zip | https://web-address>'); process.exit(1) }
  let found, tmp
  if (/^https?:\/\//i.test(target)) found = await scanUrl(target)
  else if (target.toLowerCase().endsWith('.zip')) {
    tmp = mkdtempSync(join(tmpdir(), 'tb-trace-'))
    execFileSync('unzip', ['-qq', resolve(target), '-d', tmp])
    found = scan(tmp)
  } else found = scan(resolve(target))
  if (tmp) rmSync(tmp, { recursive: true, force: true })

  const marks = [...new Set(found.filter((f) => f.mark).map((f) => f.mark))]
  const keys = [...new Set(found.filter((f) => f.key).map((f) => f.key))]
  if (!marks.length && !keys.length) { console.log('No marks found. The copy may have had them removed; compare its code with yours by hand.'); return }
  for (const f of found) console.log(`  ${f.kind.padEnd(18)} ${f.mark || f.key}   ${f.where}`)
  if (marks.length > 1) console.log(`\nMore than one mark: parts of different buyers' copies were combined.`)

  const server = (process.env.LICENSE_SERVER_URL || '').replace(/\/$/, ''), token = process.env.LICENSE_ADMIN_TOKEN
  if (!server || !token) { console.log(`\nMarks: ${marks.join(', ') || '-'}  Keys: ${keys.join(', ') || '-'}\nLook them up on your key server's /admin page, or set LICENSE_SERVER_URL and LICENSE_ADMIN_TOKEN.`); return }
  const auth = { headers: { Authorization: `Bearer ${token}` } }
  for (const m of marks) {
    const r = await fetch(`${server}/v1/admin/trace?mark=${m}`, auth)
    const k = await r.json().catch(() => ({}))
    console.log(r.ok ? `\nMark ${m}: sold to ${k.buyer_name || '?'}${k.business ? `, ${k.business}` : ''} (${k.buyer_email || 'no email'}), order ${k.order_ref || '-'}, key ${k.key}` : `\nMark ${m}: ${k.error || r.status}`)
  }
  for (const key of keys) {
    const r = await fetch(`${server}/v1/admin/keys/${key}`, auth)
    const k = await r.json().catch(() => ({}))
    console.log(r.ok ? `Key ${key}: ${k.buyer_name || '?'}${k.business ? `, ${k.business}` : ''}, order ${k.order_ref || '-'}, ${k.status}` : `Key ${key}: ${k.error || r.status}`)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1) })
