// End-to-end test of the key server and the apps' check, with no network and throwaway keys.
//   node services/license-server/test.mjs
// Runs against the in-memory store, and against the D1 schema using Node's built-in SQLite.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handle } from './src/worker.mjs'
import { memoryStore, d1Store, supabaseStore } from './src/stores.mjs'
import { buildVar, parseBuildVar, metaVersion, parseMetaVersion, newMark } from './src/marks.mjs'
import { runLicenseCheck, appId } from '../../packages/core/src/license.ts'

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const priv = await crypto.subtle.exportKey('jwk', pair.privateKey)
const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', pair.publicKey)
const publicKey = { kty, crv, x, y }
const env = { SIGNING_KEY: JSON.stringify(priv), ADMIN_TOKEN: 'test-admin-token-123' }
const SERVER = 'https://lic.test'

function sqliteAsD1() {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('./schema.d1.sql', import.meta.url), 'utf8'))
  return {
    prepare(sql) {
      const st = db.prepare(sql)
      const make = (args) => ({ first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }), run: async () => st.run(...args) })
      return { bind: (...args) => make(args), ...make([]) }
    },
  }
}

async function suite(name, store) {
  const call = (path, init = {}) => handle(new Request(SERVER + path, init), env, null, store)
  const adminCall = (path, init = {}) => call(path, { ...init, headers: { Authorization: `Bearer ${env.ADMIN_TOKEN}`, 'Content-Type': 'application/json', ...(init.headers || {}) } })

  // Admin needs the token
  assert.equal((await call('/v1/admin/keys')).status, 401)
  assert.equal((await call('/v1/admin/keys', { headers: { Authorization: 'Bearer wrong' } })).status, 401)

  // Issue a key for an Inventory order; the same order again returns the same key
  const r = await adminCall('/v1/admin/keys', { method: 'POST', body: JSON.stringify({ order_ref: 'TB-251212-ABCDE', buyer_name: 'Asha Rao', buyer_email: 'asha@example.com', business: 'Acme Traders', products: ['inventory'] }) })
  assert.equal(r.status, 201)
  const lic = await r.json()
  assert.match(lic.key, /^TB-[0-9A-Z]{5}(-[0-9A-Z]{5}){3}$/)
  assert.deepEqual(lic.apps, ['inventory'])
  assert.equal(lic.max_domains, 2)
  const again = await (await adminCall('/v1/admin/keys', { method: 'POST', body: JSON.stringify({ order_ref: 'TB-251212-ABCDE', products: ['inventory'] }) })).json()
  assert.equal(again.key, lic.key); assert.equal(again.existing, true)

  const cfg = { mode: 'on', key: lic.key, mark: lic.mark, server: SERVER, publicKey }
  let clock = Date.parse('2026-12-12T00:00:00Z')
  Date.now = () => clock // the server reads the same test clock
  let online = true
  const serverFetch = async (url, init) => {
    if (!online) throw new TypeError('network down')
    return call(new URL(url).pathname, { ...init, headers: { ...init.headers, Origin: `https://${currentHost}` } })
  }
  const storages = new Map()
  const storageFor = (h) => { if (!storages.has(h)) { const m = new Map(); storages.set(h, { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), _m: m }) } return storages.get(h) }
  let currentHost = ''
  const run = async (host, app = 'inventory', c = cfg, build = buildVar(lic.mark)) => {
    currentHost = host
    const states = []
    await runLicenseCheck(c, app, { hostname: host, now: () => clock, fetch: serverFetch, storage: storageFor(host), subtle: crypto.subtle, buildMark: () => build }, (s) => states.push(s))
    return states
  }
  const last = (s) => s[s.length - 1]

  // Demo mode and a developer's own computer are never checked
  assert.deepEqual(await run('anything.example', 'inventory', { mode: 'off' }), [{ s: 'ok' }])
  assert.deepEqual(await run('localhost'), [{ s: 'ok' }])

  // First address binds; second fits (up to 2); a third is refused
  assert.deepEqual(await run('www.erp.acme.in'), [{ s: 'checking' }, { s: 'ok' }])
  assert.deepEqual(last(await run('acme-erp.vercel.app')), { s: 'ok' })
  const third = last(await run('reseller-client.in'))
  assert.equal(third.s, 'locked'); assert.equal(third.reason, 'wrong_domain'); assert.match(third.message, /erp\.acme\.in/)

  // A cached note for one address does not work on another
  storageFor('reseller-client.in')._m.set(`tbl:inventory`, storageFor('www.erp.acme.in')._m.get('tbl:inventory'))
  assert.equal(last(await run('reseller-client.in')).reason, 'wrong_domain')

  // An app the key doesn't cover
  assert.equal(last(await run('www.erp.acme.in', 'delegation')).reason, 'app_not_licensed')

  // An unknown key
  assert.equal(last(await run('x.example', 'inventory', { ...cfg, key: 'TB-AAAAA-BBBBB-CCCCC-DDDDD' })).reason, 'invalid')

  // Within 12 hours a valid saved note is used without asking the server; offline still runs
  online = false
  assert.deepEqual(await run('www.erp.acme.in'), [{ s: 'ok' }])
  clock += 13 * 3600e3
  assert.deepEqual(await run('www.erp.acme.in'), [{ s: 'ok' }]) // renewal failed quietly, note still valid
  assert.deepEqual(await run('new-place.example'), [{ s: 'checking' }, { s: 'offline', domain: 'new-place.example' }])
  clock += 7 * 86400e3 // past the 7 days
  assert.deepEqual(await run('www.erp.acme.in'), [{ s: 'checking' }, { s: 'offline', domain: 'erp.acme.in' }])
  online = true
  assert.deepEqual(last(await run('www.erp.acme.in')), { s: 'ok' })

  // Switching a key off locks it at the next renewal
  await adminCall(`/v1/admin/keys/${lic.key}`, { method: 'POST', body: JSON.stringify({ status: 'revoked' }) })
  assert.deepEqual(await run('www.erp.acme.in'), [{ s: 'ok' }]) // renewed under 12h ago
  clock += 13 * 3600e3
  const rev = await run('www.erp.acme.in')
  assert.deepEqual(rev[0], { s: 'ok' }); assert.equal(last(rev).reason, 'revoked')
  assert.equal(last(await run('www.erp.acme.in')).reason, 'revoked') // saved "revoked" note shows at once next time
  await adminCall(`/v1/admin/keys/${lic.key}`, { method: 'POST', body: JSON.stringify({ status: 'active' }) })
  assert.deepEqual(last(await run('www.erp.acme.in')), { s: 'ok' })

  // A note signed by someone else's key is refused
  const fakePair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const fakeEnv = { ...env, SIGNING_KEY: JSON.stringify(await crypto.subtle.exportKey('jwk', fakePair.privateKey)) }
  const fakeFetch = async (url, init) => handle(new Request(SERVER + new URL(url).pathname, { ...init, headers: { ...init.headers, Origin: 'https://fresh.example' } }), fakeEnv, null, store)
  const st = []
  await runLicenseCheck(cfg, 'inventory', { hostname: 'fresh.example', now: () => clock, fetch: fakeFetch, storage: storageFor('fresh.example'), subtle: crypto.subtle }, (s) => st.push(s))
  assert.equal(last(st).reason, 'bad_signature')

  // A browser page can't claim another address than its own
  const spoof = await call('/v1/check', { method: 'POST', headers: { Origin: 'https://reseller-client.in', 'Content-Type': 'application/json' }, body: JSON.stringify({ key: lic.key, domain: 'erp.acme.in', app: 'inventory' }) })
  assert.equal(spoof.status, 400)

  // No https: no crypto, locked
  const nc = []
  await runLicenseCheck(cfg, 'inventory', { hostname: '192.168.1.20', now: () => clock, fetch: serverFetch, storage: storageFor('lan'), subtle: undefined }, (s) => nc.push(s))
  assert.equal(last(nc).reason, 'no_crypto')

  // Clearing saved addresses lets the key move to a new address
  await adminCall(`/v1/admin/keys/${lic.key}`, { method: 'POST', body: JSON.stringify({ domains: [] }) })
  assert.deepEqual(last(await run('reseller-client.in')), { s: 'ok' })

  // A copy carrying another buyer's mark is logged, and the mark leads back to the buyer
  const other = newMark()
  await run('reseller-client.in', 'inventory', cfg, buildVar(other)) // fresh note exists, so force a renewal
  clock += 13 * 3600e3
  await run('reseller-client.in', 'inventory', cfg, buildVar(other))
  const detail = await (await adminCall(`/v1/admin/keys/${lic.key}`)).json()
  assert.ok(detail.seen.some((r) => r.results.some((x) => x.includes('mark of another copy'))))
  assert.ok(detail.seen.some((r) => r.domain === 'reseller-client.in' && r.blocked > 0))
  const traced = await (await adminCall(`/v1/admin/trace?mark=${lic.mark}`)).json()
  assert.equal(traced.buyer_name, 'Asha Rao')
  const list = await (await adminCall('/v1/admin/keys')).json()
  assert.ok(list.unknown.some((u) => u.key === 'TB-AAAAA-BBBBB-CCCCC-DDDDD'))

  // CRM buyers get every app
  const crm = await (await adminCall('/v1/admin/keys', { method: 'POST', body: JSON.stringify({ order_ref: 'TB-251212-CRMAA', products: ['crm', 'inventory'] }) })).json()
  assert.deepEqual(crm.apps, ['crm-360', 'kpi-tracker', 'sales-workflow', 'payment-manager', 'inventory', 'procurement', 'hr-payroll'], 'the package covers seven apps, not Checklist or Delegation')
  assert.deepEqual(last(await run('crm.acme.in', 'crm-360', { ...cfg, key: crm.key, mark: crm.mark }, buildVar(crm.mark))), { s: 'ok' })

  // The admin page loads
  assert.match(await (await call('/admin')).text(), /TransformBiz licenses/)
  console.log(`ok  ${name}`)
}

// Marks survive their round trips
for (let i = 0; i < 200; i++) {
  const m = newMark()
  assert.equal(parseBuildVar(buildVar(m)), m)
  assert.equal(parseMetaVersion(`tb-core ${metaVersion(m)}`), m)
}
assert.equal(parseBuildVar('zzzzzzzzzz'), null)
assert.equal(appId('kpi-tracker-v3'), 'kpi-tracker'); assert.equal(appId('crm-360'), 'crm-360')
console.log('ok  marks')

await suite('memory store', memoryStore())
await suite('D1 schema (SQLite)', d1Store(sqliteAsD1()))
// Supabase store: the REST calls it makes
{
  const calls = []
  const fake = async (url, init) => { calls.push({ url, ...init }); return new Response(init.method === 'POST' || init.method === 'PATCH' ? null : JSON.stringify([{ key: 'TB-1', mark: 'M', apps: '["inventory"]', domains: '["a.in"]', max_domains: 2 }]), { status: init.method === 'POST' || init.method === 'PATCH' ? 201 : 200 }) }
  const sb = supabaseStore('https://proj.supabase.co/', 'service-key', fake)
  const k = await sb.getKey('TB-AB&C')
  assert.deepEqual(k.apps, ['inventory']); assert.deepEqual(k.domains, ['a.in'])
  assert.equal(calls[0].url, 'https://proj.supabase.co/rest/v1/licenses?key=eq.TB-AB%26C&limit=1')
  assert.equal(calls[0].headers.apikey, 'service-key')
  await sb.updateKey('TB-1', { domains: ['a.in', 'b.in'], bogus: 1 })
  assert.equal(calls[1].method, 'PATCH'); assert.deepEqual(JSON.parse(calls[1].body), { domains: '["a.in","b.in"]' })
  await sb.addEvent({ key: 'TB-1', domain: 'a.in', app: 'inventory', result: 'ok', at: 'now' })
  assert.equal(calls[2].url, 'https://proj.supabase.co/rest/v1/license_events')
  console.log('ok  supabase store requests')
}
console.log('All license tests passed.')
