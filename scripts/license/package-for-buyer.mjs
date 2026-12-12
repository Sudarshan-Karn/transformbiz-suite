#!/usr/bin/env node
// Makes the zip you send one buyer: only the apps they bought, their license key switched on,
// and their mark hidden in three places so a leaked copy shows who it came from.
//
//   node scripts/license/package-for-buyer.mjs --key TB-XXXXX-XXXXX-XXXXX-XXXXX [--out deliveries]
//
// It reads the key's buyer, apps and mark from your key server, so set these first (same values
// as in Vercel):   LICENSE_SERVER_URL=https://tb-license.<you>.workers.dev   LICENSE_ADMIN_TOKEN=...
// Without the server:  --key K --mark M --apps inventory|crm-360,...|* --server URL [--buyer "Name, Business"] [--order REF]
//
// Needs scripts/license/public-key.json (from make-keys.mjs). Packs the last commit (git archive),
// so commit first. Never edit the zip's license.config.json by hand: the marks must match the key.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isKey, isMark, buildVar, metaVersion, ALL_APPS } from '../../services/license-server/src/marks.mjs'
import { scan } from './trace-copy.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]] : a), []))
const die = (m) => { console.error(m); process.exit(1) }

const key = String(args.key || '').toUpperCase()
if (!isKey(key)) die('Give the buyer\'s key: --key TB-XXXXX-XXXXX-XXXXX-XXXXX')

let lic
const server = (args.server || process.env.LICENSE_SERVER_URL || '').replace(/\/$/, '')
if (args.mark) {
  lic = { key, mark: String(args.mark).toUpperCase(), apps: String(args.apps || '').split(',').map((s) => s.trim()).filter(Boolean), buyer_name: args.buyer || '', business: '', order_ref: args.order || '' }
} else {
  if (!server || !process.env.LICENSE_ADMIN_TOKEN) die('Set LICENSE_SERVER_URL and LICENSE_ADMIN_TOKEN, or pass --mark, --apps and --server.')
  const r = await fetch(`${server}/v1/admin/keys/${key}`, { headers: { Authorization: `Bearer ${process.env.LICENSE_ADMIN_TOKEN}` } })
  if (!r.ok) die(`Key server said ${r.status}: ${(await r.text()).slice(0, 200)}`)
  lic = await r.json()
  if (lic.status !== 'active') die(`Key ${key} is ${lic.status}.`)
}
if (!server) die('Give the key server\'s address: --server or LICENSE_SERVER_URL.')
if (!isMark(lic.mark)) die('The mark must be 8 characters.')
const apps = lic.apps.includes('*') ? ALL_APPS : lic.apps.filter((a) => ALL_APPS.includes(a))
if (!apps.length) die(`No known apps in ${JSON.stringify(lic.apps)}. Use folder names: ${ALL_APPS.join(', ')}, or *.`)

const pubFile = args['public-key'] || join(root, 'scripts/license/public-key.json')
if (!existsSync(pubFile)) die(`No public key at ${pubFile}. Run node scripts/license/make-keys.mjs once first.`)
const publicKey = JSON.parse(readFileSync(pubFile, 'utf8'))
if (publicKey.d) die('That file holds a PRIVATE key. The apps must only get the public one.')

if (execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' }).trim()) console.warn('Note: you have uncommitted changes; the zip holds the last commit only.')
const commit = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()

// 1. A clean copy of the last commit
const work = mkdtempSync(join(tmpdir(), 'tb-pack-'))
const dir = join(work, 'transformbiz')
mkdirSync(dir)
const tar = join(work, 'src.tar')
execFileSync('git', ['-C', root, 'archive', '--format=tar', '-o', tar, 'HEAD'])
execFileSync('tar', ['-xf', tar, '-C', dir])
rmSync(tar)

// 2. Only what this buyer gets
for (const a of readdirSync(join(dir, 'apps'))) if (!apps.includes(a)) rmSync(join(dir, 'apps', a), { recursive: true, force: true })
for (const p of ['api', 'services', 'scripts/license', 'qa', 'LICENSING.md', 'DEPLOY.md']) rmSync(join(dir, p), { recursive: true, force: true })

// 3. Switch the license check on
const cfg = { _how: 'License settings for this copy. The app checks this key each time it starts; changing anything here stops it from starting.', mode: 'on', key, mark: lic.mark, server, publicKey, buyer: [lic.buyer_name, lic.business].filter(Boolean).join(', ') }
writeFileSync(join(dir, 'packages/core/src/license.config.json'), JSON.stringify(cfg, null, 2) + '\n')

// 4. Hide the mark in the CSS and in each app's page
appendFileSync(join(dir, 'packages/core/src/styles.css'), `\n:root { --tb-build: ${buildVar(lic.mark)}; }\n`)
for (const a of apps) {
  const f = join(dir, 'apps', a, 'index.html')
  const html = readFileSync(f, 'utf8')
  writeFileSync(f, html.replace(/(<meta charset[^>]*>)/i, `$1\n    <meta name="generator" content="tb-core ${metaVersion(lic.mark)}" />`))
}

// 5. Build the buyer's main app by default
const vb = join(dir, 'scripts/vercel-build.mjs')
writeFileSync(vb, readFileSync(vb, 'utf8').replace("process.env.TB_APP || 'portal'", `process.env.TB_APP || '${apps[0]}'`))

// 6. Their README and license
const names = apps.join(', ')
writeFileSync(join(dir, 'README.md'), `# TransformBiz: ${names}

Licensed to ${cfg.buyer || 'the buyer named in your order'}${lic.order_ref ? `, order ${lic.order_ref}` : ''}. See LICENSE.txt.

## Put it live

1. Make a free Vercel account and import this folder as a project (from GitHub, or with \`npx vercel\`).
2. Leave Root Directory empty. If you bought more than one app, make one Vercel project per app and add the
   environment variable \`TB_APP\` with the app's folder name (${names}).
3. Deploy, then open the app on the web address you will use. The first address it opens on is saved to your
   license key, so open it on its real address first. To move it to a new address later, contact TransformBiz.

The app checks its license each time it starts, and keeps working for up to 7 days if it can't reach the
license server. It needs to be opened over https. On your own computer (localhost) no check is made.

## Develop

\`\`\`bash
npm install
npm run dev --workspace @tb/app-${apps[0]}
\`\`\`
`)
writeFileSync(join(dir, 'LICENSE.txt'), `TransformBiz software license

Licensed to: ${cfg.buyer || '(see order)'}
Order: ${lic.order_ref || '-'}
License key: ${key}
Apps: ${names}

${readFileSync(join(root, 'scripts/license/LICENSE-TERMS.txt'), 'utf8').trim()}
`)

// 7. Zip it and check the marks are there
const outDir = resolve(args.out || join(root, '..', 'transformbiz-deliveries'))
mkdirSync(outDir, { recursive: true })
const name = `TransformBiz-${(lic.order_ref || key).replace(/[^A-Za-z0-9-]/g, '')}-${commit}.zip`
const zip = join(outDir, name)
rmSync(zip, { force: true })
execFileSync('zip', ['-qr', zip, 'transformbiz'], { cwd: work })
const found = scan(dir).filter((f) => f.mark)
rmSync(work, { recursive: true, force: true })
const marks = new Set(found.map((f) => f.mark))
if (marks.size !== 1 || !marks.has(lic.mark) || found.length < 2 + apps.length) die(`Mark check failed: ${JSON.stringify(found)}`)

console.log(`Made ${zip}
  Buyer: ${cfg.buyer || '-'}${lic.order_ref ? ` · order ${lic.order_ref}` : ''}
  Apps:  ${names}
  Key:   ${key}
  Mark:  ${lic.mark} (found in ${found.length} places)
Send the buyer the zip and their key. Keep this mark: node scripts/license/trace-copy.mjs finds it in a leaked copy.`)
