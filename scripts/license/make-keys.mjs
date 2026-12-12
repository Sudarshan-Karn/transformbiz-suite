#!/usr/bin/env node
// Makes the key pair the license server signs with. Run once, on your own computer:
//   node scripts/license/make-keys.mjs
// It prints the private key (goes ONLY into the Worker: npx wrangler secret put SIGNING_KEY) and
// writes the public key to scripts/license/public-key.json, which every sold copy carries so it can
// check that answers really come from your server. Keep the private key out of git and out of the apps.
import { writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const out = join(dirname(fileURLToPath(import.meta.url)), 'public-key.json')
if (existsSync(out) && !process.argv.includes('--force')) {
  console.error(`${out} already exists. Copies already sold trust that key; making a new one locks them out.\nRun with --force only if you mean to replace it.`)
  process.exit(1)
}
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const priv = await crypto.subtle.exportKey('jwk', pair.privateKey)
const pub = await crypto.subtle.exportKey('jwk', pair.publicKey)
writeFileSync(out, JSON.stringify({ kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }, null, 2) + '\n')
console.log(`Public key written to ${out} (safe to commit).\n`)
console.log('Private key: paste this as the SIGNING_KEY secret (npx wrangler secret put SIGNING_KEY), then clear your terminal:\n')
console.log(JSON.stringify(priv))
