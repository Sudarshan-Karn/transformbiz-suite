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

import { DelegationHome, KpiHome, SalesHome, PaymentsHome, PayrollHome } from './homes'
import { InventoryHome } from './inventory-home'
import { ProcurementHome } from './procurement-home'
import { WorkflowHome } from './workflow-home'
delegation.home = DelegationHome; kpi.home = KpiHome; sales.home = SalesHome; paymentsMod.home = PaymentsHome
inventory.home = InventoryHome; procurement.home = ProcurementHome; payrollMod.home = PayrollHome; workflow.home = WorkflowHome
export { bankStatementCsv, matchCredit } from './bank'
export { eInvoiceJson, eWayBillJson, gstr1B2B, gstr1HSN, tallySales, pfEcr } from './filings'
