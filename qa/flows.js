const { chromium } = require('playwright'); const BASE='http://localhost:4301'; const bad=[]
const ok=(c,m)=>{ console.log(c?'PASS':'FAIL',m); if(!c) bad.push(m) }
;(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:1440,height:900}});const p=await ctx.newPage()
p.on('pageerror',e=>bad.push('PAGEERR '+e.message))
const go=async u=>{await p.goto(BASE+u,{waitUntil:'networkidle'});await p.waitForTimeout(150)}
await go('/');await p.getByText('Priya Nair').first().click();await p.waitForTimeout(300)   // manager
// 1 approve a pending approval
await go('/m/delegation/e/approvals')
await p.locator('main button:has-text("Pending")').first().click(); await p.waitForTimeout(100)
const pendBefore=await p.locator('main button:has-text("Pending") span').first().textContent()
await p.locator('tbody tr').first().getByRole('button',{name:'Approve'}).click();await p.waitForTimeout(200)
const pendAfter=await p.locator('main button:has-text("Pending") span').first().textContent()
ok(+pendAfter===+pendBefore-1,`approve moves Pending ${pendBefore}->${pendAfter}`)
// 2 quotation convert to invoice
await go('/m/sales/e/invoices'); const invBefore=+(await p.locator('main button:has-text("All") span').first().textContent())
await go('/m/sales/e/quotations'); await p.locator('main button:has-text("Accepted")').first().click(); await p.waitForTimeout(100)
const conv=p.locator('tbody tr').first().getByRole('button',{name:'Convert to invoice'}); ok(await conv.count()>0,'accepted quote shows Convert button'); await conv.click(); await p.waitForTimeout(250)
await go('/m/sales/e/invoices'); const invAfter=+(await p.locator('main button:has-text("All") span').first().textContent())
ok(invAfter===invBefore+1,`convert creates invoice ${invBefore}->${invAfter}`)
// 3 record payment creates receipt + clears balance
await go('/m/payments/e/payments'); const rBefore=+(await p.locator('main [data-stat]').first().textContent())
await go('/m/payments/e/invoices'); await p.locator('main button:has-text("Overdue")').first().click(); await p.waitForTimeout(100)
await p.locator('tbody tr').first().getByRole('button',{name:'Record payment'}).click();await p.waitForTimeout(250)
await go('/m/payments/e/payments'); const rAfter=+(await p.locator('main [data-stat]').first().textContent())
ok(rAfter===rBefore+1,`record payment creates receipt ${rBefore}->${rAfter}`)
// 4 PO advance
await go('/m/procurement/e/purchaseOrders'); await p.locator('main button:has-text("Draft")').first().click(); await p.waitForTimeout(100)
const d0=await p.locator('tbody tr').count(); await p.locator('tbody tr').first().getByRole('button',{name:/Move to/}).click(); await p.waitForTimeout(200)
ok((await p.locator('tbody tr').count())===d0-1,'PO advances out of Draft tab')
// 5 staff cannot approve
await p.evaluate(()=>localStorage.removeItem('tb:crm-360:session')); await go('/'); await p.getByText('Rohan Mehta').first().click(); await p.waitForTimeout(300)
await go('/m/delegation/e/approvals'); await p.locator('main button:has-text("Pending")').first().click(); await p.waitForTimeout(100); ok((await p.getByRole('button',{name:'Approve',exact:true}).count())===0,'staff sees no Approve button')
// 6 viewer
await p.evaluate(()=>localStorage.removeItem('tb:crm-360:session')); await go('/'); await p.getByText('Anjali Gupta').first().click(); await p.waitForTimeout(300)
await go('/m/payments/e/invoices'); ok((await p.getByRole('button',{name:'Record payment'}).count())===0,'viewer sees no Record payment')
// 7 pagination clamp: go to last page and filter
await p.evaluate(()=>localStorage.removeItem('tb:crm-360:session')); await go('/'); await p.getByText('Sudarshan Karn').first().click(); await p.waitForTimeout(300)
await go('/m/inventory/e/stockMovements'); await p.locator('button[aria-label="Next page"]').click(); await p.locator('button[aria-label="Next page"]').click(); await p.locator('button[aria-label="Next page"]').click().catch(()=>{})
await p.locator('main button:has-text("Adjustment")').first().click(); await p.waitForTimeout(150)
ok((await p.locator('tbody tr').count())>0||(await p.getByText(/No .* found/).count())>0,'filter after paging shows rows or empty state')
// 8 home tile click
await go('/'); await p.locator('main a[href^="/m/"]').first().click(); await p.waitForTimeout(200); ok(/\/m\//.test(p.url()),'home tile navigates to module')
console.log(bad.length?'\nFAILURES:\n'+bad.join('\n'):'\nALL FLOWS PASS');await b.close()})()
