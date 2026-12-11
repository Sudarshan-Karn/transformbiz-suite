# TransformBiz design system

One look across the portal and all nine apps. Everything below lives in
`packages/core/src/styles.css` and `packages/core/src/viz.tsx`, so every app picks it
up through `@transformbiz/core`. Build new screens from these pieces; ask for a
shared change rather than adding colours or fonts inside one module.

## Why it looks this way
Indian SMB owners already use Zoho Books, Zoho CRM, greytHR, Odoo and Freshworks.
Those products share a cool grey canvas, a dark navy sidebar, one strong primary
colour for buttons, plain sans headings and tabular figures. We match that so the
suite feels familiar and trustworthy at first glance, and win on clarity: one
command-centre view per module, plain-English briefs, and fewer clicks.

## Colours (Tailwind tokens)
| Token | Value | Use |
|---|---|---|
| `paper` | #f4f6fa | page canvas |
| `paper2` | #eaeef4 | wells, hover fills |
| `surface` | #ffffff | cards, tables, inputs |
| `ink` | #101828 | primary text |
| `mute` | #586174 | secondary text, table headers |
| `faint` | #98a2b3 | hints, placeholders |
| `line` / `line2` | #e6e9f0 / #d5dae3 | dividers / input borders |
| `navy` | #0f1a33 | sidebar |
| `brand` | #4338ca | portal and suite-level primary |
| `accent`, `accent-ink`, `accent-soft` | per module | buttons, focus, highlights |

Status colours come from `C` in `viz.tsx`: good #16803c, warn #c2750c,
bad #c42b2b, info #2563eb. Use them for meaning only, never decoration.

Each module sets its own `accent` in its module definition (for example Payments
#15803D, Inventory #1F5F99). Use `bg-accent`, `text-accent-ink`, `bg-accent-soft`
or `var(--accent)`; never hard-code a module's hex in a component.

## Type
- IBM Plex Sans for everything, including headings (`.display`).
- Fraunces only for the TransformBiz wordmark (`.wordmark`). No serif headings.
- Figures: `.mono` gives tabular lining figures in the sans face, as Zoho Books
  and Odoo do. Use it for money, counts and dates in tables and KPI tiles.
- Rupees: `₹` with Indian grouping (₹2,40,000) via the shared formatters.

## Components (CSS classes)
- `.card`: white, 1px `line` border, 12px radius, soft shadow.
- `.btn` plus `.btn-primary` (accent fill, white text), `.btn-ghost` (white,
  bordered), `.btn-danger` (red outline). One primary button per view.
- `.input`: 8px radius, accent focus ring.
- `.tbl`: sticky uppercase headers on #f8f9fc, 13.5px rows, accent bar on hover,
  `td.num` right-aligned tabular figures. Hide low-value columns below `2xl`
  rather than letting the last column clip at 1360px.
- `.kicker`: small uppercase label above a section.
- `.tag` with an `<i>` dot: status chips.
- `.side`: navy sidebar; inner text colours are remapped automatically.
- Motion: `.fade-in`, `.slide-in`, `.grow-x` only.

## The 60 to 90 second test
A buyer should see, without scrolling at 1360x850: what needs attention today,
the money or time at stake (one large figure), and the one next action as a
primary button. Charts come from `viz.tsx` so they share colours and spacing.

## Shared building blocks (`packages/core/src/blocks.tsx`, exported from `@tb/core`)
- `MetricRow({ metrics })` / `MetricCard({ m })`: the key numbers on a module home.
  A `Metric` has `label`, `value`, optional `sub`, `delta` (percent), `goodWhen`
  ('up' or 'down'), `deltaLabel`, `spark` (numbers), `tone`, `icon`, and `to` (route).
  Four or five cards per row.
- `WorkArea({ children, aside })`: the working column with a 340px rail beside it
  (stacks below 1280px). Put `AlertList` and `Timeline` panels in the rail.
- Alerts: give a module `alerts: () => Alert[]` in its `ModuleDef` (read rows with
  `getRows`). They show in the top-bar bell across the suite, most urgent first, with
  "remind me tomorrow" and "done". Show the same list on the home with
  `<Panel title="Alerts" pad={false}><AlertList alerts={mod.alerts!()} /></Panel>`.
  An `Alert` has a stable `id`, `level` ('critical' | 'warn' | 'info'), `title`,
  optional `detail`, `due` (ISO date) and `to` (route to fix it).
- `Timeline({ items })`: events grouped Today / Yesterday / date. A `TimelineItem` has
  `id`, `at` (ISO date or date-time), `title`, optional `detail`, `who`, `tone`, `to`.
  Use `ascending` for upcoming items.
- `useDataVersion()`: re-render when any record changes.
- `createApp({ ..., home })`: optional landing page for the suite's `/` route.

## Collect, share and import (shared)
- `collect: (r) => Collectable | null` on an entity puts a UPI scan-to-pay QR, a copyable
  UPI link and WhatsApp / email buttons in the record drawer, and the QR on the print.
  Invoices use it. The business UPI ID is set once in Settings (or in the drawer).
- `upiLink`, `waLink`, `mailLink`, `<QR text />` are exported for other screens (for
  example a reminder's "Send now" can open `waLink(phone, body)`).
- `importer: Importer` on an entity adds an Import button that reads a file the user
  picks; `bankStatementCsv` (from `@tb/modules`) reads HDFC, ICICI, SBI, Axis and Kotak
  CSV statements, keeps credits and matches them to open invoices.
- Invoices also export e-invoice JSON (IRP schema 1.1) and e-way bill bulk JSON.
