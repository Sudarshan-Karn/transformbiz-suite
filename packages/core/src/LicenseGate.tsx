import { useEffect, useState, type ReactNode } from 'react'
import config from './license.config.json'
import { runLicenseCheck, type LicenseConfig, type LicenseState } from './license'
import { Logo, BRAND_URL } from './Login'

const cfg = config as unknown as LicenseConfig

const MESSAGES: Record<string, (domain: string) => string> = {
  invalid: () => 'This license key is not recognised.',
  revoked: () => 'This license has been switched off.',
  wrong_domain: (d) => `This copy is licensed for another web address, not ${d}.`,
  app_not_licensed: () => 'This license does not include this app.',
  bad_signature: () => 'The license server’s answer could not be verified.',
  no_crypto: () => 'This app needs to be opened over https to check its license.',
}

/** Shows the app only while its license is valid. With mode "off" (the demos) it renders the app straight away. */
export function LicenseGate({ app, children }: { app: string; children: ReactNode }) {
  const [state, setState] = useState<LicenseState>(cfg.mode === 'on' ? { s: 'checking' } : { s: 'ok' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (cfg.mode !== 'on') return
    let live = true
    runLicenseCheck(cfg, app, {
      hostname: location.hostname,
      now: () => Date.now(),
      fetch: (...a) => fetch(...a),
      storage: localStorage,
      subtle: globalThis.crypto?.subtle,
      buildMark: () => getComputedStyle(document.documentElement).getPropertyValue('--tb-build'),
    }, (s) => { if (live) setState(s) })
    return () => { live = false }
  }, [app, attempt])

  if (state.s === 'ok') return <>{children}</>

  const key = cfg.mode === 'on' ? cfg.key : ''
  const body =
    state.s === 'checking' ? <p className="text-sm text-mute">Checking the license…</p>
    : state.s === 'offline' ? (
      <>
        <h1 className="display text-2xl font-semibold">Can’t reach the license server</h1>
        <p className="mt-2 text-sm text-mute">Check the internet connection and try again. Once the license has been checked, the app keeps working offline for up to 7 days.</p>
        <button className="btn btn-primary mt-5" onClick={() => { setState({ s: 'checking' }); setAttempt((n) => n + 1) }}>Try again</button>
      </>
    ) : (
      <>
        <h1 className="display text-2xl font-semibold">This copy isn’t licensed here</h1>
        <p className="mt-2 text-sm text-mute">{(MESSAGES[state.reason] ?? MESSAGES.invalid)(state.domain)}{state.message ? ` ${state.message}` : ''}</p>
        <p className="mt-2 text-sm text-mute">If you bought this app, contact TransformBiz with your license key{key ? ` (ending ${key.slice(-5)})` : ''} and the web address you use, and we’ll sort it out.</p>
        <a className="btn btn-primary mt-5" href={`${BRAND_URL}/contact-us/`} target="_blank" rel="noreferrer">Contact TransformBiz</a>
      </>
    )

  return (
    <div className="grid h-full min-h-screen place-items-center bg-paper p-6 text-center">
      <div className="max-w-md"><div className="mb-6 flex justify-center"><Logo /></div>{body}</div>
    </div>
  )
}
