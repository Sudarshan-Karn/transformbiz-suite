// Builds ONE app and copies its output to ./dist so a Vercel project can use the repo root.
// Pick the app with the TB_APP env var (folder name under apps/), e.g. TB_APP=crm-360. Defaults to the portal.
import { execSync } from 'node:child_process'
import { cpSync, existsSync, rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

const app = process.env.TB_APP || 'portal'
const dir = `apps/${app}`
if (!existsSync(dir)) {
  console.error(`Unknown TB_APP "${app}". Available: ${readdirSync('apps').join(', ')}`)
  process.exit(1)
}
console.log(`Building ${dir}…`)
execSync('npx vite build', { cwd: dir, stdio: 'inherit' })
rmSync('dist', { recursive: true, force: true })
cpSync(`${dir}/dist`, 'dist', { recursive: true })
console.log(`Copied ${dir}/dist -> dist`)

// Let people add the app to their phone's home screen: it then opens full screen with its own icon.
const html = readFileSync('dist/index.html', 'utf8')
const title = (html.match(/<title>([^<]*)<\/title>/)?.[1] ?? 'TransformBiz').replace(/&amp;/g, '&')
const short = title.split(' · ')[0]
cpSync('scripts/pwa', 'dist', { recursive: true })
writeFileSync('dist/manifest.webmanifest', JSON.stringify({
  name: title, short_name: short.length > 20 ? short.split(' ').slice(0, 2).join(' ') : short, start_url: '/', scope: '/', display: 'standalone',
  background_color: '#f4f6fa', theme_color: '#0f1a33',
  icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
}, null, 2))
writeFileSync('dist/index.html', html.replace('</head>', '  <link rel="manifest" href="/manifest.webmanifest" />\n    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />\n    <meta name="theme-color" content="#0f1a33" />\n    <meta name="apple-mobile-web-app-capable" content="yes" />\n    <meta name="mobile-web-app-capable" content="yes" />\n  </head>'))
console.log(`Added home-screen manifest for "${title}"`)
