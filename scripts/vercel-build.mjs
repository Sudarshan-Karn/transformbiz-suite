// Builds ONE app and copies its output to ./dist so a Vercel project can use the repo root.
// Pick the app with the TB_APP env var (folder name under apps/), e.g. TB_APP=crm-360. Defaults to the portal.
import { execSync } from 'node:child_process'
import { cpSync, existsSync, rmSync, readdirSync } from 'node:fs'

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
