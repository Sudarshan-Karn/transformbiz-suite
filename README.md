# TransformBiz Suite

Sales-demo web apps for [TransformBiz](https://www.transformbiz.co.in) — built to pitch to MSME owners moving from manual / Excel operations to digital.

| App | Folder | What it demos |
|---|---|---|
| **Showcase portal** | `apps/portal` | Landing page linking every demo, plus the buy page at `/store` (UPI checkout, see `apps/portal/STORE.md`) |
| **360° CRM** | `apps/crm-360` | All 8 modules in one connected platform |
| Delegation System | `apps/delegation` | Task delegation, multi-level approvals, audit trail |
| KPI Metrics & Tracker | `apps/kpi-tracker` | KPI scorecards, trends, automated alerts |
| Sales Workflow Automation | `apps/sales-workflow` | Pipeline board, quotes → invoices, follow-ups, deal-risk |
| Customer Payment Manager | `apps/payment-manager` | Ageing, auto-reminders, bank reconciliation |
| Inventory Management | `apps/inventory` | Multi-location stock, reorder alerts, batch expiry |
| Purchase & Supplier Mgmt | `apps/procurement` | PO board, supplier scorecards, price benchmarking |
| HR Payroll Management | `apps/hr-payroll` | Attendance, leave, payroll (PF/ESI/PT/TDS), compliance |
| Custom Workflow Automation | `apps/workflow-automation` | No-code visual workflow builder, run history, integrations |

## How it works

- `packages/core` — shared engine: auth + **role-based access** (Owner / Manager / Staff / Viewer), data store, dashboards, CRUD tables, kanban boards, activity log, team & permission matrix.
- `packages/modules` — one config file per module (entities, fields, seed data, dashboard widgets). Shared entities (customers, invoices, products, suppliers, employees) are defined once, so the 360° CRM shares data across modules.
- `apps/*` — thin entry points. Each standalone app mounts one module; `crm-360` mounts all.

Demo data is generated locally and persisted in the browser (`localStorage`). **Settings → Reset demo data** restores it before a meeting. There is no backend — this is intentionally a pitch tool.

### Demo logins
Click any role on the login screen, or use `owner@`, `manager@`, `staff@`, `viewer@demo.transformbiz.in` with password `demo123`.

## Develop

```bash
npm install
npm run dev --workspace @tb/app-crm-360     # any app
npm run build                                # builds every app
npm run typecheck
```

## Deploy (Vercel)
Each folder in `apps/` is its own Vercel project: set **Root Directory** to `apps/<name>`; the app's `vercel.json` handles the build and SPA rewrites.

## Selling copies

Sold copies carry a license key tied to the buyer's web address and a hidden buyer mark. The demos
here never check a license. See [LICENSING.md](LICENSING.md).

## Branches and deploys

- Work on `dev`. Pushes to `dev` (or any branch other than `main`) do not deploy, because every `vercel.json` sets `git.deploymentEnabled` to `main` only.
- Merge `dev` into `main` only when the sites should be redeployed, in one push. Each push to `main` rebuilds all 10 Vercel projects, and the Vercel plan allows about 100 builds a day.
