# Buy page (`/store`)

Buyers pick the 360° CRM or single modules, enter their details, pay the exact total by UPI
and type the UPI reference (UTR). The order goes to `api/store-order.mjs` (a Vercel function
at the repo root), which emails the buyer a setup email and sends you an order notice.

- Prices: `src/pricing.json` (the same numbers as the pricing section). The 360° CRM replaces
  single modules in the cart, because it already includes them. Plans priced on consult are not sold here.
- UPI ID, payee name, GST and the "What you get" / "What happens next" wording: `src/store/store.json`.
- The server recalculates every total from `pricing.json`; it never trusts the browser's price.
  If the buyer's screen showed a different total, the order notice says so.

## Payments are confirmed by hand

A static UPI QR can't tell the site that money arrived, so every order is
**payment to be confirmed**. To confirm one:

1. Open the order notice email. It shows the amount, the UPI reference and the order reference
   (the reference is also in the UPI payment note).
2. In Paytm (or your bank app), find that payment in your history and check the amount.
3. Press **Payment received: confirm and email the buyer** in the notice, then the button on the
   page it opens. The buyer gets a "payment confirmed" email. (Needs `STORE_SECRET`; without it,
   just reply to the notice, which is addressed to the buyer.)

Automatic confirmation needs a payment gateway (Razorpay, Cashfree, PhonePe PG or similar) with
its webhook; that is a separate account and agreement.

## Turning on email

With no settings the store still works: the buyer sees the order and next steps on screen, and
the page asks them to send their order to you from their own email (set `VITE_STORE_OWNER_EMAIL`
so that button is addressed to you; otherwise it links to the contact page).

To send emails automatically:

1. Make a free account at resend.com and verify the domain you send from (for example
   transformbiz.co.in) by adding the DNS records it shows. Without a verified domain Resend only
   delivers to your own account address, so buyers would not get their email.
2. Create an API key.
3. In Vercel, project **transformbiz-suite**, Settings, Environment Variables (Production), add:

| Variable | Value |
|---|---|
| `RESEND_API_KEY` | the key from step 2 |
| `STORE_FROM_EMAIL` | sender on the verified domain, e.g. `TransformBiz <orders@transformbiz.co.in>` |
| `STORE_OWNER_EMAIL` | the inbox that gets order notices (buyers' replies also go here) |
| `STORE_SECRET` | any long random string; signs the confirm-payment links |
| `VITE_STORE_OWNER_EMAIL` | the same inbox, for the no-email fallback button on the page |
| `STORE_DELIVERY_NOTE` | optional: text for the "payment confirmed" email, e.g. how to get the code |
| `STORE_SITE_URL` | optional: site address for confirm links, e.g. `https://transformbiz-suite-one.vercel.app` |
| `ORDER_WEBHOOK_URL` | optional: every order is POSTed here as JSON (see below) |
| `LICENSE_SERVER_URL` | optional: the license key server; with the next line, confirming a payment issues the buyer's key (see `LICENSING.md`) |
| `LICENSE_ADMIN_TOKEN` | optional: the key server's admin token |

4. Redeploy (the next merge to `main` does this).

## Optional: keep every order in a Google Sheet

Create a Sheet, then Extensions, Apps Script, paste this, and Deploy as a Web app
(execute as you, access: anyone). Put the web app URL in `ORDER_WEBHOOK_URL`.

```js
function doPost(e) {
  const o = JSON.parse(e.postData.contents)
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0]
  if (sh.getLastRow() === 0) sh.appendRow(['At', 'Order', 'Status', 'UTR', 'Total', 'Items', 'Name', 'Business', 'Email', 'Phone', 'GSTIN', 'Notes'])
  sh.appendRow([o.at, o.ref, o.status, o.utr, o.total, o.items, o.name, o.business, o.email, o.phone, o.gstin, o.notes])
  return ContentService.createTextOutput('ok')
}
```

## Notes

- The order function lives at the repo root, so every Vercel project built from this repo gets
  it; it only answers when `TB_APP` is unset or `portal`.
- A light guard stops more than 5 orders in 10 minutes from one connection, and a hidden field
  catches simple bots.
