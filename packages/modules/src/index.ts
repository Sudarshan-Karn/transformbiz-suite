import { delegation } from './delegation'
import { kpi } from './kpi'
import { sales } from './sales'
import { paymentsMod } from './payments'
import { inventory } from './inventory'
import { procurement } from './procurement'
import { payrollMod } from './payroll'
import { workflow } from './workflow'

export { delegation, kpi, sales, paymentsMod as payments, inventory, procurement, payrollMod as payroll, workflow }
export const ALL_MODULES = [delegation, kpi, sales, paymentsMod, inventory, procurement, payrollMod, workflow]

import { DelegationHome } from './homes'
import { CollectionsDesk } from './payments-desk'
import { SalesDesk } from './sales-desk'
import { PayrollHome } from './payroll-home'
import { KpiHome, KPI_PAGES } from './kpi-home'
import { InventoryHome } from './inventory-home'
import { ProcurementHome } from './procurement-home'
import { WorkflowHome } from './workflow-home'
import { createElement } from 'react'
import { DecidePage } from './decide'
import { RaisePage } from './raise'
delegation.home = DelegationHome; kpi.home = KpiHome; kpi.pages = KPI_PAGES; sales.home = SalesDesk; paymentsMod.home = CollectionsDesk
delegation.pages = [...(delegation.pages ?? []), { path: 'decide', label: 'Decide on your phone', icon: 'phone', element: createElement(DecidePage) }, { path: 'raise', label: 'Raise a request', icon: 'send', element: createElement(RaisePage) }]
inventory.home = InventoryHome; procurement.home = ProcurementHome; payrollMod.home = PayrollHome; workflow.home = WorkflowHome
export { bankStatementCsv, matchCredit } from './bank'
export { eInvoiceJson, eWayBillJson, gstr1B2B, gstr1HSN, tallySales, pfEcr } from './filings'
