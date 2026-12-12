# TransformBiz in the buyer's own Google Cloud

Each buyer runs their own copy in their own Google Cloud project. Their records live in BigQuery in
that project, so the data is theirs. The code stays licensed: the copy activates against the license
server once, at setup, and re-checks every 12 hours (it keeps working for 7 days if the server can't
be reached).

## How it fits together

- **One Cloud Run service per buyer**, built from `services/cloud-server/server.mjs` (Node 22, no
  dependencies). It serves the built app and a small API, and is the only thing that touches BigQuery.
- **Sign-in is the buyer's Google Workspace**, through Identity-Aware Proxy (IAP) on Cloud Run. Only
  people in their Workspace domain reach the app; the team list inside the app decides each person's
  role. No passwords, no Firebase.
- **Data**: one table, `transformbiz.records`, one row per change (append-only). The newest row per
  record is the current version, so nothing is ever overwritten and every edit stays in history.
  Teammates see each other's changes within about 10 seconds.
- **Pay privacy is enforced by the server.** Owners and Managers see everyone's pay. Staff receive only
  their own payslips, advances, claims, tax declaration and exit papers, and no one else's salary,
  bank, PAN, UAN or ESI details. Staff can't change payroll records, and an edit to an employee's
  record never touches the pay details.
- **Two people editing the same record**: the later save is refused and that person sees the newer
  version with a note saying who changed it, instead of one save silently overwriting the other.
- **Activity**: the app shows the latest 150 entries. The Owner can download every entry ever made
  (Audit trail → Download full history), straight from BigQuery.
- **Modules bought at different times share one data store.** The zip holds the 360° CRM shell plus
  every licensed module when the buyer has more than one. Buying another module later means a new zip
  and running `deploy.sh` again in the same project: same table, same records.
- The buyer build (`VITE_TB_MODE=cloud`) has no sample data, no demo logins, no role switcher and no
  "reset demo data". It starts empty; setup asks for the license key and the company details.

## Making a buyer's zip

```
node scripts/cloud/make-buyer-zip.mjs --key TB-XXXXX-XXXXX-XXXXX-XXXXX
```

It asks the license server for the buyer's mark and products, builds the right app in cloud mode with
the mark stamped in, and writes `transformbiz-<mark>.zip` with the built app (no source), the server,
`deploy.sh`, a README and the license terms.

## What the buyer does

1. Upload the zip to Cloud Shell (signed in with their Workspace admin account) and unzip it.
2. `bash transformbiz/deploy.sh` — it creates or picks a project, links billing, turns on the
   services, creates the BigQuery data set, deploys the app behind IAP for their domain, and prints
   the web address.
3. Open the address, enter the license key and company details. Done.

Needs: a Google Workspace (IAP for Cloud Run needs an organization) and a billing account on the
project. Within the free tiers a small team typically pays little or nothing, but Google asks for
billing all the same.

## Trying the server locally

```
TB_STORE=memory TB_DEV_EMAIL=you@yourco.in node services/cloud-server/server.mjs
node services/cloud-server/test.mjs   # end-to-end checks with a fake license server
```
