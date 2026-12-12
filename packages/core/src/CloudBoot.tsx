import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, KeyRound, LogOut } from 'lucide-react'
import { api, SIGN_OUT_URL, type Session } from './cloud'
import { loadCloud, getSetting } from './db'
import { Logo } from './Login'
import { SELLER } from './util'

/** Support contacts shown on every setup and lock screen of a buyer's copy. */
export const SUPPORT = { email: 'sudarshankarn.works@gmail.com', whatsapp: '918789356816', whatsappShown: '+91 87893 56816' }

/** Copies the company profile saved in the buyer's store into the details printed on invoices. */
export function applyCompany() {
  const c = getSetting<Partial<typeof SELLER>>('company')
  if (c) Object.assign(SELLER, Object.fromEntries(Object.entries(c).filter(([, v]) => typeof v === 'string' && v.trim())))
}

function Frame({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="grid h-full min-h-screen place-items-center overflow-y-auto bg-paper p-6">
      <div className={wide ? 'w-full max-w-xl' : 'w-full max-w-md text-center'}>
        <div className={`mb-7 flex ${wide ? '' : 'justify-center'}`}><Logo /></div>
        {children}
        <p className="mt-8 text-[12.5px] text-faint">
          Help: <a className="underline underline-offset-2" href={`mailto:${SUPPORT.email}`}>{SUPPORT.email}</a> ·{' '}
          <a className="underline underline-offset-2" href={`https://wa.me/${SUPPORT.whatsapp}`} target="_blank" rel="noreferrer">WhatsApp {SUPPORT.whatsappShown}</a>
        </p>
      </div>
    </div>
  )
}

const LOCK: Record<string, string> = {
  invalid: 'This license key is not recognised.',
  revoked: 'This license has been switched off.',
  wrong_domain: 'This license key is already in use on another web address.',
  app_not_licensed: 'This license does not include this app.',
  bad_signature: 'The license server’s answer could not be verified.',
}

/**
 * Starts a cloud copy: asks the buyer's server who is signed in, shows the first-run setup to the
 * person who deployed it, checks the license, then loads every record before the app appears.
 */
export function CloudBoot({ children }: { children: (s: Session) => ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    setError('')
    api.session().then(async (s) => {
      if (!live) return
      setSession(s)
      if (s.setupDone && s.license.s === 'ok') { await loadCloud(); applyCompany(); if (live) setReady(true) }
    }).catch((e) => { if (live) setError(e?.message || 'Could not reach the server') })
    return () => { live = false }
  }, [attempt])

  if (error) return (
    <Frame>
      <h1 className="display text-2xl font-semibold">Can’t reach your TransformBiz server</h1>
      <p className="mt-2 text-sm text-mute">{error}. Check the internet connection and try again. If this keeps happening, your Google Cloud project may be paused or out of its billing account.</p>
      <button className="btn btn-primary mt-5" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
    </Frame>
  )
  if (!session) return <Frame><p className="text-sm text-mute">Opening TransformBiz…</p></Frame>
  if (!session.setupDone) return session.admin
    ? <SetupPage session={session} onDone={(s) => { setSession(s); setAttempt((n) => n + 1) }} />
    : <Frame><h1 className="display text-2xl font-semibold">Setup isn’t finished yet</h1><p className="mt-2 text-sm text-mute">The person who installed TransformBiz in your Google Cloud needs to open this address once to activate the license. You’re signed in as {session.email}.</p></Frame>
  if (session.license.s !== 'ok') return <LicenseLock session={session} onRetry={setSession} />
  if (!ready) return <Frame><p className="text-sm text-mute">Loading your records…</p></Frame>
  return <>{children(session)}</>
}

function LicenseLock({ session, onRetry }: { session: Session; onRetry: (s: Session) => void }) {
  const [busy, setBusy] = useState(false)
  const l = session.license
  const retry = async () => { setBusy(true); try { onRetry(await api.recheckLicense()) } catch { /* stays on this screen */ } setBusy(false) }
  return (
    <Frame>
      <h1 className="display text-2xl font-semibold">{l.s === 'offline' ? 'Can’t reach the license server' : 'This copy isn’t licensed here'}</h1>
      <p className="mt-2 text-sm text-mute">
        {l.s === 'offline' ? 'Your copy checks its license about twice a day and keeps working for 7 days without reaching the license server. That time has run out. Your records are safe in your own BigQuery.'
          : l.s === 'locked' ? `${LOCK[l.reason] ?? LOCK.invalid}${l.message ? ` ${l.message}` : ''} Your records are safe in your own BigQuery.`
          : 'The license has not been activated.'}
      </p>
      <button className="btn btn-primary mt-5" disabled={busy} onClick={retry}>{busy ? 'Checking…' : 'Check again'}</button>
    </Frame>
  )
}

const STATES: [string, string][] = [['01', 'Jammu and Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'], ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'], ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'], ['17', 'Meghalaya'], ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'], ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'], ['24', 'Gujarat'], ['26', 'Dadra and Nagar Haveli and Daman and Diu'], ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'], ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'], ['34', 'Puducherry'], ['35', 'Andaman and Nicobar Islands'], ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh']]
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

/** First-run setup: activate the license, enter the company details, then open an empty system. */
function SetupPage({ session, onDone }: { session: Session; onDone: (s: Session) => void }) {
  const [key, setKey] = useState('')
  const [adminName, setAdminName] = useState('')
  const [c, setC] = useState({ name: '', address: '', gstin: '', state: '', email: session.email, phone: '' })
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const k = key.trim().toUpperCase()
  const keyOk = /^TB-[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/.test(k)
  const gstOk = !c.gstin || GSTIN_RE.test(c.gstin.trim().toUpperCase())
  const ok = keyOk && adminName.trim().length > 1 && c.name.trim().length > 1 && c.state && gstOk

  async function submit(ev: React.FormEvent) {
    ev.preventDefault(); if (!ok || busy) return
    setErr(''); setBusy('Activating your license…')
    try {
      const company = { ...c, gstin: c.gstin.trim().toUpperCase(), state: c.gstin.trim() ? c.gstin.trim().slice(0, 2) : c.state }
      const s = await api.setup({ key: k, company, adminName: adminName.trim() })
      onDone(s)
    } catch (e: any) {
      setErr(e?.message || 'Setup did not finish. Try again.')
      setBusy('')
    }
  }

  const field = (label: string, el: ReactNode, hint?: string) => <label className="block text-[13px] font-medium">{label}{el}{hint && <span className="mt-1 block text-[12px] font-normal text-faint">{hint}</span>}</label>
  return (
    <Frame wide>
      <p className="kicker mb-2">First-time setup</p>
      <h1 className="display text-[30px] font-semibold leading-tight">Welcome. Two minutes and your team can start.</h1>
      <p className="mt-2 text-[14.5px] text-mute">Everything you enter here, and every record your team adds, is stored in BigQuery in your own Google Cloud project. You own that data. TransformBiz never receives it.</p>
      <form onSubmit={submit} className="mt-7 space-y-6">
        <section className="border border-line2 bg-surface p-5">
          <p className="mb-3 flex items-center gap-2 text-[14.5px] font-semibold"><KeyRound size={16} />1. Activate your license</p>
          {field('License key', <input className="input mono mt-1 uppercase" placeholder="TB-xxxxx-xxxxx-xxxxx-xxxxx" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />, 'It is in the email we sent when your payment was confirmed. This web address is saved to the key.')}
        </section>
        <section className="border border-line2 bg-surface p-5">
          <p className="mb-3 text-[14.5px] font-semibold">2. Your company</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {field('Your name', <input className="input mt-1" autoComplete="name" value={adminName} onChange={(e) => setAdminName(e.target.value)} />, `You will be the Owner, signed in as ${session.email}.`)}
            {field('Business name', <input className="input mt-1" autoComplete="organization" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />)}
            <div className="sm:col-span-2">{field('Address on invoices', <input className="input mt-1" value={c.address} onChange={(e) => setC({ ...c, address: e.target.value })} />)}</div>
            {field('GSTIN (optional)', <input className="input mono mt-1 uppercase" maxLength={15} value={c.gstin} onChange={(e) => setC({ ...c, gstin: e.target.value, state: GSTIN_RE.test(e.target.value.trim().toUpperCase()) ? e.target.value.trim().slice(0, 2) : c.state })} />, gstOk ? undefined : 'A GSTIN has 15 characters, like 27ABCDE1234F1Z5.')}
            {field('State', <select className="input mt-1" value={c.state} onChange={(e) => setC({ ...c, state: e.target.value })}><option value="">Choose…</option>{STATES.map(([code, n]) => <option key={code} value={code}>{n}</option>)}</select>, 'Decides CGST and SGST or IGST on invoices.')}
            {field('Accounts email', <input className="input mt-1" type="email" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} />)}
            {field('Phone', <input className="input mt-1" type="tel" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} />)}
          </div>
        </section>
        <p className="text-[13px] text-mute">Your system starts empty. Bring in your customers, items and people from Excel or Tally on each list page.</p>
        {err && <p className="text-[13.5px] font-medium text-[#c42b2b]">{err}</p>}
        <div className="flex flex-wrap items-center gap-4">
          <button disabled={!ok || !!busy} className="btn btn-primary !px-6 !py-2.5">{busy || <>Activate and open TransformBiz<ArrowRight size={15} /></>}</button>
          <a href={SIGN_OUT_URL} className="inline-flex items-center gap-1 text-[13px] text-mute hover:text-ink"><LogOut size={14} />Not {session.email}?</a>
        </div>
      </form>
    </Frame>
  )
}

/** Shown to a Workspace user who signed in but isn't on the Owner's team list yet. */
export function NotOnTeam({ email }: { email: string }) {
  return (
    <Frame>
      <h1 className="display text-2xl font-semibold">Ask your Owner to add you</h1>
      <p className="mt-2 text-sm text-mute">You’re signed in as <b className="text-ink">{email}</b>, but this address isn’t on the team list yet. Your Owner can add it under Team &amp; roles, then reload this page.</p>
      <a href={SIGN_OUT_URL} className="btn btn-ghost mt-5 inline-flex"><LogOut size={15} />Use another account</a>
    </Frame>
  )
}
