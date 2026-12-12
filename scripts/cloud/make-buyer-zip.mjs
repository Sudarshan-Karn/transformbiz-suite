#!/usr/bin/env node
// Makes the zip a buyer uploads to their own Google Cloud (Cloud Shell) and installs with deploy.sh.
//
//   node scripts/cloud/make-buyer-zip.mjs --key TB-XXXXX-XXXXX-XXXXX-XXXXX [--out deliveries]
//
// Reads the key's buyer, apps and mark from your key server (set LICENSE_SERVER_URL and
// LICENSE_ADMIN_TOKEN, same values as in Vercel). Without the server:
//   --mark M --apps crm-360,inventory,... --server URL [--buyer "Name, Business"] [--order REF]
//
// The zip holds only built files: the compiled app (no source code), the small server that keeps
// records in the buyer's BigQuery, deploy.sh, README.txt and LICENSE.txt. The license key itself is
// not in the zip: the buyer enters it on the first-run setup page, which ties it to their web address.
// The buyer's mark is hidden in the page and its styles, so a copy found elsewhere shows who it was
// sold to (node scripts/license/trace-copy.mjs).
//
// Needs: npm install done in this repo, scripts/license/public-key.json, and the zip command.
// Packs the last commit, so commit first.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, cpSync, appendFileSync, chmodSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isKey, isMark, buildVar, metaVersion, ALL_APPS } from '../../services/license-server/src/marks.mjs'
import { scan } from '../license/trace-copy.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]] : a), []))
const die = (m) => { console.error(m); process.exit(1) }

const server = (args.server || process.env.LICENSE_SERVER_URL || '').replace(/\/$/, '')
let lic
if (args.mark) {
  lic = { key: '', mark: String(args.mark).toUpperCase(), apps: String(args.apps || '').split(',').map((s) => s.trim()).filter(Boolean), buyer_name: args.buyer || '', business: '', order_ref: args.order || '' }
} else {
  const key = String(args.key || '').toUpperCase()
  if (!isKey(key)) die('Give the buyer\'s key: --key TB-XXXXX-XXXXX-XXXXX-XXXXX (or --mark, --apps and --server).')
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
// One app per buyer: the 360° CRM shell when they have it or more than one module, otherwise their one module.
const modules = apps.filter((a) => a !== 'crm-360')
const main = apps.includes('crm-360') || modules.length > 1 ? 'crm-360' : modules[0]

const pubFile = args['public-key'] || join(root, 'scripts/license/public-key.json')
if (!existsSync(pubFile)) die(`No public key at ${pubFile}. Run node scripts/license/make-keys.mjs once first.`)
const publicKey = JSON.parse(readFileSync(pubFile, 'utf8'))
if (publicKey.d) die('That file holds a PRIVATE key. The apps must only get the public one.')
if (!existsSync(join(root, 'node_modules'))) die('Run npm install in this repo first.')

if (execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' }).trim()) console.warn('Note: you have uncommitted changes; the zip holds the last commit only.')
const commit = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()

// 1. A clean copy of the last commit, built with the buyer's mark and in cloud mode
const work = mkdtempSync(join(tmpdir(), 'tb-cloud-'))
const src = join(work, 'src')
mkdirSync(src)
const tar = join(work, 'src.tar')
execFileSync('git', ['-C', root, 'archive', '--format=tar', '-o', tar, 'HEAD'])
execFileSync('tar', ['-xf', tar, '-C', src])
rmSync(tar)
cpSync(join(root, 'node_modules'), join(src, 'node_modules'), { recursive: true, verbatimSymlinks: true })
appendFileSync(join(src, 'packages/core/src/styles.css'), `\n:root { --tb-build: ${buildVar(lic.mark)}; }\n`)
const html = join(src, 'apps', main, 'index.html')
// The buyer's page title (and home-screen name) drops the demo label.
writeFileSync(html, readFileSync(html, 'utf8').replace(/ · TransformBiz Demo<\/title>/, '</title>').replace(/(<meta charset[^>]*>)/i, `$1\n    <meta name="generator" content="tb-core ${metaVersion(lic.mark)}" />`))
console.log(`Building ${main} for ${lic.buyer_name || lic.mark}…`)
execFileSync(process.execPath, ['scripts/vercel-build.mjs'], { cwd: src, stdio: 'inherit', env: { ...process.env, TB_APP: main, VITE_TB_MODE: 'cloud' } })

// 2. The folder the buyer gets
const out = join(work, 'transformbiz')
mkdirSync(out)
cpSync(join(src, 'dist'), join(out, 'public'), { recursive: true })
cpSync(join(root, 'services/cloud-server/server.mjs'), join(out, 'server.mjs'))
for (const f of readdirSync(join(root, 'services/cloud-server/bundle'))) cpSync(join(root, 'services/cloud-server/bundle', f), join(out, f))
chmodSync(join(out, 'deploy.sh'), 0o755)
const buyer = [lic.buyer_name, lic.business].filter(Boolean).join(', ')
writeFileSync(join(out, 'tb-config.json'), JSON.stringify({
  _how: 'Settings for this copy. The server checks the license with TransformBiz using these; changing anything here stops it from starting.',
  app: main, apps, mark: lic.mark, build: buildVar(lic.mark), server, publicKey, buyer,
}, null, 2) + '\n')
writeFileSync(join(out, 'README.txt'), `TransformBiz for ${buyer || 'your business'}${lic.order_ref ? ` (order ${lic.order_ref})` : ''}

Put it live in your own Google Cloud (about 10 minutes)
--------------------------------------------------------
1. Go to https://console.cloud.google.com and sign in with your Google Workspace account
   (the one you use for company email).
2. Click the Cloud Shell button (>_) at the top right. A terminal opens at the bottom.
3. In Cloud Shell's menu (three dots), choose Upload, and upload this zip.
4. Type this and press Enter:

     unzip -o TransformBiz-*.zip && cd transformbiz && bash deploy.sh

5. When it finishes it prints your web address. Open it, enter your license key and company
   details on the setup page, then add your team under Team & roles.

What it sets up in your Google account
--------------------------------------
- A BigQuery data set called transformbiz that holds every record your team enters. It is yours:
  TransformBiz never receives a copy. You can query, export or back it up any time.
- A Cloud Run service that runs the app. Only people with your Workspace email addresses can open it,
  and only those you add on the Team page can use it.
Google asks for a billing account on the project. Everyday use by a small team normally stays inside
Google's free tier (Cloud Run and BigQuery both have free monthly allowances).

Updates: upload the new zip and run deploy.sh again. Your records stay where they are.
You paid a one-time fee plus setup, with no monthly fee. New features or new reports are a
separate payment.

Help: sudarshankarn.works@gmail.com or WhatsApp +91 87893 56816
`)
writeFileSync(join(out, 'LICENSE.txt'), `TransformBiz software license

Licensed to: ${buyer || '(see order)'}
Order: ${lic.order_ref || '-'}
Apps: ${apps.join(', ')}

Your data is yours: every record your business enters is stored in your own Google Cloud project,
and you keep all rights to it. The software itself is licensed to you, as set out below.

${readFileSync(join(root, 'scripts/license/LICENSE-TERMS.txt'), 'utf8').trim()}
`)

// 3. Check the marks made it into the build, then zip
const found = scan(out).filter((f) => f.mark)
const marks = new Set(found.map((f) => f.mark))
if (marks.size !== 1 || !marks.has(lic.mark) || found.length < 2) die(`Mark check failed: ${JSON.stringify(found)}`)
if (scan(out).some((f) => f.key)) die('A license key ended up in the zip. Stop and check.')
const outDir = resolve(args.out || join(root, '..', 'transformbiz-deliveries'))
mkdirSync(outDir, { recursive: true })
const name = `TransformBiz-${(lic.order_ref || lic.mark).replace(/[^A-Za-z0-9-]/g, '')}-${commit}.zip`
const zip = join(outDir, name)
rmSync(zip, { force: true })
execFileSync('zip', ['-qr', zip, 'transformbiz'], { cwd: work })
rmSync(work, { recursive: true, force: true })
console.log(`Made ${zip}
  Buyer: ${buyer || '-'}${lic.order_ref ? ` · order ${lic.order_ref}` : ''}
  App:   ${main}${main === 'crm-360' ? ` with ${modules.join(', ') || 'every module'}` : ''}
  Mark:  ${lic.mark} (found in ${found.length} places)
Send the buyer the zip and, separately, their license key.`)
