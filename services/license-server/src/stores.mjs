// Where license keys and check-ins are kept. One small interface, three back ends:
//   D1        Cloudflare's SQLite database, bound to the Worker as env.DB        (schema.d1.sql)
//   Supabase  Postgres over its REST API, with SUPABASE_URL + SUPABASE_SERVICE_KEY (schema.supabase.sql)
//   memory    for tests only
//
// A key row: { key, mark, buyer_name, buyer_email, business, order_ref, apps: string[],
//              domains: string[], max_domains, status: 'active'|'revoked', notes, created_at }
// An event:  { key, domain, app, result, build, country, at }

const KEY_COLS = ['key', 'mark', 'buyer_name', 'buyer_email', 'business', 'order_ref', 'apps', 'domains', 'max_domains', 'status', 'notes', 'created_at']
const EVENT_COLS = ['key', 'domain', 'app', 'result', 'build', 'country', 'at']

const toRow = (k) => ({ ...k, apps: JSON.stringify(k.apps ?? ['*']), domains: JSON.stringify(k.domains ?? []) })
const fromRow = (r) => {
  if (!r) return null
  const parse = (v, d) => { try { return Array.isArray(v) ? v : JSON.parse(v) } catch { return d } }
  return { ...r, apps: parse(r.apps, ['*']), domains: parse(r.domains, []), max_domains: Number(r.max_domains) }
}

export function pickStore(env) {
  if (env.DB) return d1Store(env.DB)
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) return supabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY)
  throw new Error('No database configured: bind a D1 database as DB, or set SUPABASE_URL and SUPABASE_SERVICE_KEY.')
}

export function d1Store(db) {
  const one = async (sql, ...args) => fromRow(await db.prepare(sql).bind(...args).first())
  return {
    getKey: (key) => one('SELECT * FROM licenses WHERE key = ?', key),
    findByMark: (mark) => one('SELECT * FROM licenses WHERE mark = ?', mark),
    findByOrder: (ref) => one('SELECT * FROM licenses WHERE order_ref = ? ORDER BY created_at LIMIT 1', ref),
    async insertKey(k) {
      const r = toRow(k)
      await db.prepare(`INSERT INTO licenses (${KEY_COLS.join(',')}) VALUES (${KEY_COLS.map(() => '?').join(',')})`).bind(...KEY_COLS.map((c) => r[c] ?? null)).run()
    },
    async updateKey(key, patch) {
      const r = toRow({ ...patch })
      const cols = Object.keys(patch).filter((c) => KEY_COLS.includes(c) && c !== 'key')
      if (!cols.length) return
      await db.prepare(`UPDATE licenses SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE key = ?`).bind(...cols.map((c) => r[c] ?? null), key).run()
    },
    async listKeys(limit = 500) {
      const { results } = await db.prepare('SELECT * FROM licenses ORDER BY created_at DESC LIMIT ?').bind(limit).all()
      return results.map(fromRow)
    },
    async addEvent(e) {
      await db.prepare(`INSERT INTO license_events (${EVENT_COLS.join(',')}) VALUES (${EVENT_COLS.map(() => '?').join(',')})`).bind(...EVENT_COLS.map((c) => e[c] ?? null)).run()
    },
    async listEvents(key, limit = 1000) {
      const q = key
        ? db.prepare('SELECT * FROM license_events WHERE key = ? ORDER BY at DESC LIMIT ?').bind(key, limit)
        : db.prepare('SELECT * FROM license_events ORDER BY at DESC LIMIT ?').bind(limit)
      return (await q.all()).results
    },
  }
}

export function supabaseStore(url, serviceKey, fetchImpl = fetch) {
  const base = `${url.replace(/\/$/, '')}/rest/v1`
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' }
  const call = async (path, init = {}) => {
    const r = await fetchImpl(`${base}${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) } })
    if (!r.ok) throw new Error(`Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`)
    const text = await r.text() // writes with return=minimal answer 201/204 with no body
    return text ? JSON.parse(text) : null
  }
  const eq = (v) => `eq.${encodeURIComponent(v)}`
  const first = async (q) => fromRow((await call(`/licenses?${q}&limit=1`))[0])
  return {
    getKey: (key) => first(`key=${eq(key)}`),
    findByMark: (mark) => first(`mark=${eq(mark)}`),
    findByOrder: (ref) => first(`order_ref=${eq(ref)}&order=created_at.asc`),
    insertKey: (k) => call('/licenses', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(Object.fromEntries(KEY_COLS.map((c) => [c, toRow(k)[c] ?? null]))) }),
    async updateKey(key, patch) {
      const r = toRow(patch)
      const body = Object.fromEntries(Object.keys(patch).filter((c) => KEY_COLS.includes(c) && c !== 'key').map((c) => [c, r[c]]))
      if (Object.keys(body).length) await call(`/licenses?key=${eq(key)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body) })
    },
    listKeys: async (limit = 500) => (await call(`/licenses?order=created_at.desc&limit=${limit}`)).map(fromRow),
    addEvent: (e) => call('/license_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(Object.fromEntries(EVENT_COLS.map((c) => [c, e[c] ?? null]))) }),
    listEvents: (key, limit = 1000) => call(`/license_events?${key ? `key=${eq(key)}&` : ''}order=at.desc&limit=${limit}`),
  }
}

export function memoryStore() {
  const keys = new Map(), events = []
  const clone = (x) => (x ? fromRow(JSON.parse(JSON.stringify(toRow(x)))) : null)
  return {
    getKey: async (key) => clone(keys.get(key)),
    findByMark: async (mark) => clone([...keys.values()].find((k) => k.mark === mark)),
    findByOrder: async (ref) => clone([...keys.values()].find((k) => k.order_ref === ref)),
    insertKey: async (k) => { if (keys.has(k.key)) throw new Error('duplicate'); keys.set(k.key, clone(k)) },
    updateKey: async (key, patch) => { keys.set(key, clone({ ...keys.get(key), ...patch })) },
    listKeys: async () => [...keys.values()].map(clone).reverse(),
    addEvent: async (e) => { events.unshift({ ...e }) },
    listEvents: async (key, limit = 1000) => events.filter((e) => !key || e.key === key).slice(0, limit),
  }
}
