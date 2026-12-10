# Deploying to Vercel

## Quickest way (no Root Directory needed)
Create one Vercel project per app from this repo, leave **Root Directory empty**, and add one environment variable:

`TB_APP` = the app's folder name (`portal`, `crm-360`, `delegation`, `kpi-tracker`, `sales-workflow`, `payment-manager`, `inventory`, `procurement`, `hr-payroll`, `workflow-automation`).

The root `vercel.json` builds just that app and publishes it. (Without `TB_APP` it builds the portal.)

## Alternative: Root Directory per app

This is an npm-workspaces monorepo. Create **one Vercel project per app**, all from this repo (`main` branch).
For every project: Framework **Vite** (auto-detected) · leave Build/Install/Output at defaults ·
keep **"Include source files outside of the Root Directory"** enabled (default) — apps import `packages/core` and `packages/modules`.
Each app's `vercel.json` already sets the build command, `dist` output and SPA rewrites.

| Suggested project name | Root Directory |
|---|---|
| `tb-portal` | `apps/portal` |
| `tb-crm-360` | `apps/crm-360` |
| `tb-delegation` | `apps/delegation` |
| `tb-kpi-tracker` | `apps/kpi-tracker` |
| `tb-sales-workflow` | `apps/sales-workflow` |
| `tb-payment-manager` | `apps/payment-manager` |
| `tb-inventory` | `apps/inventory` |
| `tb-procurement` | `apps/procurement` |
| `tb-hr-payroll` | `apps/hr-payroll` |
| `tb-workflow-automation` | `apps/workflow-automation` |

## Wire the portal's "Try live demo" buttons
A button on the portal stays **disabled ("Demo coming soon")** until BOTH are true: the module is `"ready": true` in
`apps/portal/src/demos.json` (all verified modules are) **and** it has a URL. To hold one back, set its `ready` to `false`.
Demo links open in the same tab.

Deploy the 9 demo apps first, then add these **Environment Variables** to the `tb-portal` project
(value = that app's production URL, e.g. `https://tb-inventory.vercel.app`) and redeploy it:

`VITE_DEMO_CRM` · `VITE_DEMO_DELEGATION` · `VITE_DEMO_KPI` · `VITE_DEMO_SALES` · `VITE_DEMO_PAYMENTS` ·
`VITE_DEMO_INVENTORY` · `VITE_DEMO_PROCUREMENT` · `VITE_DEMO_PAYROLL` · `VITE_DEMO_WORKFLOW`

## Tips for client demos
- If Vercel Authentication is on, set **Settings → Deployment Protection → Vercel Authentication → Disabled** for the production URLs so clients can open them without a Vercel login.
- Add custom domains such as `crm.transformbiz.co.in` per project under **Settings → Domains**.
- Each app keeps its own demo data in the visitor's browser; *Settings → Reset demo data* restores it.
