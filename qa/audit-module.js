const { chromium } = require('playwright')
const [,, port, app] = process.argv; const BASE = `http://localhost:${port}`; const issues = []
const note = (w, m) => { issues.push(`${w}: ${m}`); console.log('  ISSUE', w, '-', m) }
;(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage(); let cur = 'init'
  p.on('pageerror', (e) => note(cur, 'PAGEERROR ' + e.message))
  p.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_|Failed to load resource/.test(m.text())) note(cur, 'CONSOLE ' + m.text().slice(0, 140)) })
  const go = async (u) => { cur = u; await p.goto(BASE + u, { waitUntil: 'networkidle' }); await p.waitForTimeout(120) }
  const loginAs = async (n) => { await p.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith(':session')).forEach((k) => localStorage.removeItem(k))); await go('/'); await p.getByText(n).first().click(); await p.waitForTimeout(250) }
  await go('/'); if (!(await p.getByText('Step in as').count())) note('/', 'login screen missing')
  await loginAs('Sudarshan Karn')
  if (!/\/m\//.test(p.url())) note('/', 'did not land on module dashboard: ' + p.url())
  const links = await p.$$eval('aside nav a', (as) => [...new Set(as.map((a) => a.getAttribute('href')))])
  let actionsClicked = 0, pages = 0
  for (const l of links) {
    await go(l); pages++
    const txt = await p.locator('main').innerText().catch(() => ''); if (txt.length < 30) { note(l, 'page looks empty'); continue }
    if (!l.includes('/e/')) continue
    const rows0 = await p.locator('tbody tr').count()
    for (const tb of (await p.locator('main [data-tab]').all()).slice(0, 8)) await tb.click().catch(() => {})
    await p.locator('main [data-tab]').first().click().catch(() => {})
    for (const th of await p.locator('thead th').all()) await th.click().catch(() => {})
    const sb = p.locator('main input.input').first(); await sb.fill('zzzqq'); if (!(await p.getByText(/No .* found/).count())) note(l, 'empty state missing'); await sb.fill('')
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 2500 }).catch(() => null), p.getByText('Export CSV').click()]); if (!dl) note(l, 'export failed')
    if (await p.getByTitle('Board').count()) { await p.getByTitle('Board').click(); if (!(await p.locator('[draggable=true]').count())) note(l, 'board empty'); await p.getByTitle('Table').click() }
    if (rows0) { await p.locator('tbody tr').first().click(); await p.waitForTimeout(100); if (!(await p.locator('.slide-in').count())) note(l, 'drawer did not open'); await p.keyboard.press('Escape') }
    // run first quick action found
    const act = p.locator('tbody tr [data-action], main [data-action]').first()
    if (await act.count()) { const label = (await act.innerText()).trim(); await act.click(); await p.waitForTimeout(250); actionsClicked++; if (!(await p.locator('.fixed.bottom-6').count())) note(l, `action "${label}" gave no confirmation`) }
    // create flow
    const nb = p.locator('main button.btn-primary:has-text("New ")')
    if (await nb.count()) {
      await nb.click(); await p.waitForTimeout(100); const d = p.locator('.slide-in')
      for (const el of await d.locator('input:not([type=checkbox]), select, textarea').all()) { const tag = await el.evaluate((n) => n.tagName.toLowerCase()), type = await el.getAttribute('type')
        if (tag === 'select') { const n = await el.locator('option').count(); if (n > 1) await el.selectOption({ index: Math.min(2, n - 1) }) }
        else if (type === 'number') { await el.fill('1500') }
        else if (type === 'date') { await el.fill('2026-12-20') }
        else if (type === 'email') { await el.fill('qa@t.in') }
        else { await el.fill('QA ' + Math.floor(Math.random() * 99)) } }
      await p.getByRole('button', { name: /^Create / }).click(); await p.waitForTimeout(200)
      if (await p.locator('.slide-in').count()) { note(l, 'create failed: ' + (await p.locator('.slide-in .text-rose-600').allTextContents()).join(';')); await p.keyboard.press('Escape') }
    }
  }
  // roles
  for (const [who, role] of [['Priya Nair', 'manager'], ['Rohan Mehta', 'staff'], ['Anjali Gupta', 'viewer']]) {
    await loginAs(who); const ents = links.filter((l) => l.includes('/e/'))
    for (const l of ents) { await go(l); const t = await p.locator('main').innerText()
      if (/isn't available to a/.test(t)) continue
      if (await p.getByTitle('Delete').count()) note(l, `${role} sees Delete`)
      if (role === 'viewer' && (await p.locator('main button.btn-primary:has-text("New ")').count())) note(l, 'viewer sees New')
      if (role === 'viewer' && (await p.locator('tbody tr [data-action], main [data-action]').count())) note(l, 'viewer sees action buttons') }
  }
  console.log(`${app}: pages=${pages} actionsClicked=${actionsClicked} issues=${issues.length}`); await b.close(); process.exit(issues.length ? 1 : 0)
})()
