# QA scripts (Playwright)

Browser robots used to audit every click before release. Run against a local `vite preview` build.

```bash
npm run build
(cd apps/crm-360 && npx vite preview --port 4301) &     # 360° CRM
node qa/audit-suite.js        # every page: tabs, filters, sort, search, export, board, create/edit/delete, role rules
node qa/flows.js              # multi-step flows: approve, quote→invoice, record payment, PO stage, role checks
(cd apps/delegation && npx vite preview --port 4401) &  # any standalone app
node qa/audit-module.js 4401 delegation
```
