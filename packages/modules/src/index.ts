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
