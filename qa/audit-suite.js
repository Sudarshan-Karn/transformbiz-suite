const { chromium } = require('playwright')
const BASE = 'http://localhost:4301'
const issues = []
const note = (where, what) => { issues.push(`${where}: ${what}`); console.log('ISSUE', where, '-', what) }
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const p = await ctx.newPage()
  let cur = 'init'
  p.on('pageerror', (e) => note(cur, 'PAGEERROR ' + e.message))
  p.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_|Failed to load resource/.test(m.text())) note(cur, 'CONSOLE ' + m.text().slice(0, 160)) })
  const go = async (u) => { cur = u; await p.goto(BASE + u, { waitUntil: 'networkidle' }); await p.waitForTimeout(150) }
  const login = async (name) => { await go('/'); const c = p.getByText(name).first(); if (await c.count()) await c.click(); await p.waitForTimeout(250) }
  await login('Sudarshan Karn')

  const mods = ['delegation','kpi','sales','payments','inventory','procurement','payroll','workflow']
  const targets = []
  for (const m of mods) {
    await go('/m/' + m)
    const links = await p.$$eval(`aside nav a[href^="/m/${m}/e/"]`, (as) => [...new Set(as.map((a) => a.getAttribute('href')))])
    links.forEach((l) => targets.push(l))
    // dashboard: every "View all" link resolves
    const va = await p.$$eval('main a', (as) => as.map((a) => a.getAttribute('href')))
    for (const h of va) { await go(h); if (!(await p.locator('main h1').count())) note(h, 'dashboard link leads to blank page') }
  }
  console.log('entity pages:', targets.length)
  for (const t of targets) {
    await go(t)
    const h1 = await p.locator('main h1').first().textContent().catch(() => null)
    if (!h1) { note(t, 'no heading'); continue }
    const rowsBefore = await p.locator('tbody tr').count()
    // tabs
    const tabs = await p.locator('main [data-tab]').all()
    for (const tb of tabs.slice(0, 8)) { await tb.click().catch(() => note(t, 'tab not clickable')); await p.waitForTimeout(40) }
    if (tabs.length) await tabs[0].click()
    // filters
    for (const sel of await p.locator('main select.input').all()) { const opts = await sel.locator('option').count(); if (opts > 1) { await sel.selectOption({ index: 1 }); await p.waitForTimeout(40); await sel.selectOption({ index: 0 }) } }
    // sort every header
    for (const th of await p.locator('thead th').all()) { await th.click().catch(() => {}); }
    // search
    const sb = p.locator('main input.input').first(); await sb.fill('zzzzqq'); await p.waitForTimeout(80)
    if (!(await p.getByText(/No .* found/).count())) note(t, 'empty search state missing')
    await sb.fill('')
    // pagination
    const nextBtn = p.locator('button:has(svg.lucide-chevron-right)').last()
    if (await nextBtn.count() && await nextBtn.isEnabled()) { await nextBtn.click(); await p.locator('button:has(svg.lucide-chevron-left)').last().click() }
    // export
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 3000 }).catch(() => null), p.getByText('Export CSV').click()])
    if (!dl) note(t, 'CSV export did nothing')
    // board
    if (await p.getByTitle('Board').count()) { await p.getByTitle('Board').click(); await p.waitForTimeout(100); if (!(await p.locator('[draggable=true]').count())) note(t, 'board has no cards'); await p.locator('[draggable=true]').first().click().catch(() => {}); await p.keyboard.press('Escape'); await p.getByTitle('Table').click() }
    // view drawer
    if (rowsBefore) {
      await p.locator('tbody tr').first().click(); await p.waitForTimeout(120)
      if (!(await p.locator('.slide-in').count())) note(t, 'row click did not open drawer')
      const hasEdit = await p.getByRole('button', { name: 'Edit' }).count()
      if (hasEdit) {
        await p.getByRole('button', { name: 'Edit' }).last().click(); await p.waitForTimeout(100)
        await p.getByRole('button', { name: 'Save changes' }).click(); await p.waitForTimeout(150)
        if (await p.locator('.slide-in').count()) note(t, 'edit+save did not close drawer (validation failing on untouched seed row?) ' + (await p.locator('.slide-in .text-rose-600').allTextContents()).join(';'))
      } else await p.keyboard.press('Escape')
    }
    // create with auto-filled form
    const newBtn = p.locator('main button.btn-primary:has-text("New ")')
    if (await newBtn.count()) {
      await newBtn.click(); await p.waitForTimeout(120)
      const d = p.locator('.slide-in')
      for (const el of await d.locator('input:not([type=checkbox]), select, textarea').all()) {
        const tag = await el.evaluate((n) => n.tagName.toLowerCase()); const type = await el.getAttribute('type')
        if (tag === 'select') { const n = await el.locator('option').count(); if (n > 1) await el.selectOption({ index: Math.min(2, n - 1) }) }
        else if (type === 'number') await el.fill('1500')
        else if (type === 'date') await el.fill('2026-12-20')
        else if (type === 'email') await el.fill('qa@test.in')
        else await el.fill('QA Test ' + Math.floor(Math.random() * 99))
      }
      await p.getByRole('button', { name: /^Create / }).click(); await p.waitForTimeout(200)
      if (await p.locator('.slide-in').count()) { note(t, 'create did not close drawer: ' + (await p.locator('.slide-in .text-rose-600').allTextContents()).join(';')); await p.keyboard.press('Escape') }
      else {
        await p.waitForTimeout(100)
        const after = await p.locator('tbody tr').count()
        if (rowsBefore < 10 && after <= rowsBefore) note(t, 'row count did not grow after create (' + rowsBefore + '->' + after + ')')
        { const n = after
          if (n > 0) { // delete it
          const del = p.locator('tbody tr').first().getByTitle('Delete')
          if (await del.count()) { await del.click(); await p.getByRole('button', { name: 'Delete' }).last().click(); await p.waitForTimeout(150) }
        } }
      }
    }
  }
  // admin pages
  for (const u of ['/team', '/activity', '/settings']) { await go(u); if (!(await p.locator('main h1').count())) note(u, 'blank') }
  await go('/team'); await p.getByRole('button', { name: /Invite member/ }).click(); await p.getByRole('button', { name: 'Send invite' }).click(); if (!(await p.getByText('Name and email are required').count())) note('/team', 'invite validation missing')
  await p.keyboard.press('Escape')
  // roles
  for (const [who, rules] of [['Priya Nair', 'manager'], ['Rohan Mehta', 'staff'], ['Anjali Gupta', 'viewer']]) {
    await go('/'); await p.evaluate(() => localStorage.removeItem('tb:crm-360:session')); await login(who)
    await go('/m/payroll'); const pay = await p.locator('aside a[href="/m/payroll/e/payroll"]').count()
    if (rules !== 'manager' && pay) note(rules, 'payroll visible in nav')
    await go('/m/payroll/e/payroll'); if (rules !== 'manager' && !(await p.getByText(/isn't available to a/).count())) note(rules, 'payroll URL not blocked')
    await go('/m/payments/e/invoices'); const del = await p.getByTitle('Delete').count(); if (del) note(rules, 'delete button visible')
    const nw = await p.getByRole('button', { name: /^New Invoice/ }).count(); if (rules === 'viewer' && nw) note(rules, 'viewer can create')
    await go('/m/delegation/e/approvals'); await p.locator('tbody tr').first().click(); const ed = await p.getByRole('button', { name: 'Edit' }).count(); if (rules === 'staff' && ed) note(rules, 'staff can edit approvals'); await p.keyboard.press('Escape')
    await go('/team'); if (rules === 'viewer' && !(await p.getByText(/isn't available to a/).count())) note(rules, 'viewer can open team page')
    if (rules === 'manager') { if (await p.getByRole('button', { name: /Invite member/ }).count()) note(rules, 'manager can invite') }
  }
  console.log('\nTOTAL ISSUES:', issues.length); issues.forEach((i) => console.log(' -', i))
  await b.close()
})()
