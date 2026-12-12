# License checks for sold copies

Each buyer gets a license key. Their copy checks the key with your key server each time it starts,
and runs only on the web address it was set up on. Each copy also carries a hidden buyer mark, so a
copy that turns up somewhere else shows who it was sold to.

The demo sites are not affected: in this repo `packages/core/src/license.config.json` has
`"mode": "off"`, and nothing is checked. Only the zips you make for buyers switch it on.

## How it works

| Part | Where |
|---|---|
| The check in every app | `packages/core/src/license.ts` and `LicenseGate.tsx`, wired in `createApp` |
| Key server (Cloudflare Worker) | `services/license-server/` |
| Make a buyer's zip | `scripts/license/package-for-buyer.mjs` |
| Make a buyer's Google Cloud zip (their own BigQuery, Workspace sign-in) | `scripts/cloud/make-buyer-zip.mjs`, see CLOUD.md |
| Find who a leaked copy came from | `scripts/license/trace-copy.mjs` |
| Terms that go in every zip | `scripts/license/LICENSE-TERMS.txt` |
| Key issued when you confirm a store payment | `api/store-order.mjs` |

- **The check.** On start-up the app sends its key, web address and app name to the key server. The
  server answers with a note signed by your private key; the app checks the signature with the public
  key it carries, so a fake server can't unlock it. The note lasts 7 days, so the app keeps working if
  your server is down for a while. It's renewed in the background every 12 hours of use.
- **The address.** A new key saves the first web addresses it is opened on (2 by default, for example
  `acme-erp.vercel.app` and `erp.acme.in`). Any other address gets a "This copy isn't licensed here"
  screen, and the attempt shows in red on your admin page. To move a buyer to a new address, press
  "Clear saved addresses" on the admin page. `localhost` is never checked, so their developer can work.
- **Which apps.** A 360° CRM key runs every app. A single-module key runs only that app.
- **Switching a key off.** "Switch off" on the admin page locks the copy at its next renewal (within
  about 12 hours of use), or when its 7-day note runs out.
- **The buyer mark.** 8 characters, hidden in three places in each zip: the license settings, a CSS
  variable (`--tb-build`) and a `generator` tag in each app's page. They survive a build, so
  `trace-copy.mjs` finds them in a zip, a folder or a live web address. Copies that run with another
  buyer's key are also logged as "mark of another copy".

## Turning it on (once)

1. **Key pair.** On your computer, in this repo: `node scripts/license/make-keys.mjs`. It writes
   `scripts/license/public-key.json` (commit it) and prints the private key (only for step 3).
2. **Database.** Pick one:
   - Cloudflare D1: `npx wrangler d1 create tb-licenses`, then
     `npx wrangler d1 execute tb-licenses --remote --file=services/license-server/schema.d1.sql`.
   - Supabase: run `services/license-server/schema.supabase.sql` in its SQL editor.
3. **Worker.** In `services/license-server`, copy `wrangler.toml.example` to `wrangler.toml` and fill in
   the database. Then `npx wrangler secret put SIGNING_KEY` (the private key from step 1),
   `npx wrangler secret put ADMIN_TOKEN` (a long random string), and `npx wrangler deploy`.
   For Supabase also put `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` as secrets.
4. **Store.** In Vercel, project transformbiz-suite, add `LICENSE_SERVER_URL` (the Worker's address)
   and `LICENSE_ADMIN_TOKEN` (the same token). From then on, pressing "Payment received" on an order
   issues the buyer's key and puts it in their payment-confirmed email.
5. Open `https://<worker address>/admin` and enter the token to see every key and where it runs.

The free Cloudflare plan covers this easily: each running copy checks in about twice a day.

## Each sale

1. Confirm the payment from the order email. The page shows the new key.
2. `LICENSE_SERVER_URL=... LICENSE_ADMIN_TOKEN=... node scripts/license/package-for-buyer.mjs --key TB-...`
3. Send the buyer the zip it makes (it holds only the apps they bought, their key, their README and
   LICENSE.txt). On the setup call, open the app on its real address first, since that address is saved.

If a copy turns up elsewhere: `node scripts/license/trace-copy.mjs <zip, folder or https://address>`.

## What it can't stop

The code runs in the buyer's browser, and they get the source. A developer who sets out to can delete
the check (or set `mode` to `off`), and can find and remove the marks by comparing two copies. The
check stops casual sharing and resale; the marks and LICENSE.txt give you proof of where a copy came
from; the terms give you the legal right to act. The only way to fully prevent copying is to host the
apps yourself and sell logins.

Other limits: the app must be opened over `https` (or on `localhost`), so a copy on a plain-`http`
office address shows a lock screen. Each device needs to reach your server the first time it opens
the app, and at least once every 7 days after.

## Suggested terms wording

For the store or terms page (one line at checkout):

> By paying you agree to the TransformBiz license: the apps are licensed to your business only, on the
> web addresses your license key allows. You may not resell, share or host them for anyone else.

The full terms that go into every zip are in `scripts/license/LICENSE-TERMS.txt`. Have a lawyer check
them before relying on them. The store's "What you get" line says the code is "yours to keep";
"licensed to your business" matches these terms better.
