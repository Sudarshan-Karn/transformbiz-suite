import {
  LayoutDashboard, Users, UserCheck, Target, Gauge, TrendingUp, IndianRupee, CreditCard, Package, Boxes, Truck,
  ShoppingCart, Handshake, Wallet, CalendarCheck, ClipboardList, Workflow, Plug, PlayCircle, Bell, FileText,
  Receipt, Landmark, Warehouse, BarChart3, Scale, ShieldCheck, Clock, AlertTriangle, CheckCircle2, Briefcase,
  Building2, Factory, Settings, History, Send, Percent, Layers, Zap, Banknote, PackageCheck, PackageX,
  ListChecks, Star, Mail, Phone, Inbox, Activity, Flag, Sparkles, Calculator, UserCog, FileSpreadsheet, GitBranch, Radar,
  type LucideIcon,
} from 'lucide-react'

export const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard, users: Users, usercheck: UserCheck, target: Target, gauge: Gauge, trend: TrendingUp,
  rupee: IndianRupee, card: CreditCard, package: Package, boxes: Boxes, truck: Truck, cart: ShoppingCart,
  handshake: Handshake, wallet: Wallet, calendar: CalendarCheck, tasks: ClipboardList, workflow: Workflow,
  plug: Plug, play: PlayCircle, bell: Bell, file: FileText, receipt: Receipt, bank: Landmark, warehouse: Warehouse,
  chart: BarChart3, scale: Scale, shield: ShieldCheck, clock: Clock, alert: AlertTriangle, check: CheckCircle2,
  briefcase: Briefcase, building: Building2, factory: Factory, settings: Settings, history: History, send: Send,
  percent: Percent, layers: Layers, zap: Zap, cash: Banknote, pkgcheck: PackageCheck, pkgx: PackageX,
  list: ListChecks, star: Star, mail: Mail, phone: Phone, inbox: Inbox, activity: Activity, flag: Flag,
  sparkles: Sparkles, calc: Calculator, usercog: UserCog, sheet: FileSpreadsheet, branch: GitBranch, radar: Radar,
}
export const icon = (k?: string): LucideIcon => (k && ICONS[k]) || Layers
