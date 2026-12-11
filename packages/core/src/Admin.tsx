import { getBusinessUpi, setBusinessUpi, UPI_RE } from './paylink'
import { useState } from 'react'
import { Check, Minus, Plus, Pencil, Trash2, RotateCcw } from 'lucide-react'
import type { Entity, Role, User } from './types'
import { removeUser, resetDB, saveUser, useRows } from './db'
import { ROLES, ROLE_INFO, permsFor, useAuth } from './auth'
import { Avatar, Badge, Button, Drawer, Modal, PageHeader } from './ui'
import { cn, fmtTime } from './util'

const ROLE_TONE: Record<Role, any> = { owner: 'violet', manager: 'blue', staff: 'teal', viewer: 'slate' }

export function TeamPage({ entities }: { entities: Entity[] }) {
  const users = useRows('_users') as unknown as User[]
  const { user, isAdmin } = useAuth()
  const [tab, setTab] = useState<'team' | 'matrix'>('team')
  const [edit, setEdit] = useState<Partial<User> | null>(null)
  const [del, setDel] = useState<User | null>(null)
  const [err, setErr] = useState('')
  const submit = () => {
    if (!edit?.name?.trim() || !edit?.email?.trim()) return setErr('Name and email are required')
    saveUser({ role: 'staff', title: '', ...edit }, user!.name); setEdit(null); setErr('')
  }
  return (
    <div className="fade-in">
      <PageHeader kicker="Administration" title="Team & roles" subtitle="Decide who can see, add, change and delete — module by module."
        actions={isAdmin ? <Button variant="primary" onClick={() => setEdit({ role: 'staff', active: true })}><Plus size={15} />Invite member</Button> : <span className="border border-line2 px-3 py-1.5 text-[12.5px] text-mute">Only the Owner can change roles</span>} />
      <div className="mb-6 grid divide-line2 border-b border-line2 pb-5 sm:grid-cols-4 sm:divide-x">
        {ROLES.map((r) => (
          <div key={r} className="py-2 sm:px-6 sm:first:pl-0"><div className="flex items-baseline justify-between"><Badge value={ROLE_INFO[r].label} tone={ROLE_TONE[r]} /><span className="display text-[28px] font-semibold leading-none">{users.filter((u) => u.role === r && u.active).length}</span></div><p className="mt-2 text-[12.5px] leading-snug text-mute">{ROLE_INFO[r].desc}</p></div>
        ))}
      </div>
      <div className="card overflow-hidden">
        <div className="flex gap-0.5 border-b border-line px-3">
          {([['team', 'Team members'], ['matrix', 'Permission matrix']] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={cn('border-b-2 px-3 py-2.5 text-[13px]', tab === k ? 'border-accent font-semibold' : 'border-transparent text-mute hover:text-ink')}>{l}</button>)}
        </div>
        {tab === 'team' ? (
          <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Member</th><th>Role</th><th>Title</th><th>Status</th><th className="text-right">Actions</th></tr></thead><tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><div className="flex items-center gap-3"><Avatar name={u.name} /><div><p className="font-medium">{u.name}{u.id === user?.id && <span className="ml-2 text-[12px] font-normal text-accent-ink">you</span>}</p><p className="text-[12px] text-faint">{u.email}</p></div></div></td>
                <td><Badge value={ROLE_INFO[u.role].label} tone={ROLE_TONE[u.role]} /></td>
                <td className="text-mute">{u.title}</td>
                <td><Badge value={u.active ? 'Active' : 'Inactive'} /></td>
                <td className="text-right">{isAdmin && <div className="inline-flex gap-1"><button aria-label="Edit member" onClick={() => setEdit(u)} className="rounded p-1.5 text-faint hover:bg-paper hover:text-ink"><Pencil size={15} /></button>{u.id !== user?.id && <button aria-label="Remove member" onClick={() => setDel(u)} className="rounded p-1.5 text-faint hover:bg-red-50 hover:text-red-700"><Trash2 size={15} /></button>}</div>}</td>
              </tr>
            ))}
          </tbody></table></div>
        ) : (
          <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Record type</th>{ROLES.map((r) => <th key={r} className="text-center">{ROLE_INFO[r].label}<span className="block text-[10px] font-normal normal-case tracking-normal text-faint">view · add · edit · delete</span></th>)}</tr></thead><tbody>
            {entities.map((e) => (
              <tr key={e.key}><td className="font-medium">{e.plural}</td>
                {ROLES.map((r) => { const p = permsFor(e, r); return <td key={r}><div className="flex justify-center gap-3">{(['view', 'create', 'edit', 'delete'] as const).map((a) => p.includes(a) ? <Check key={a} size={15} className="text-emerald-700" /> : <Minus key={a} size={15} className="text-line2" />)}</div></td> })}
              </tr>
            ))}
          </tbody></table></div>
        )}
      </div>
      <Drawer open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit member' : 'Invite a team member'} subtitle="Roles apply instantly across every module"
        footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={submit}>{edit?.id ? 'Save' : 'Send invite'}</Button></>}>
        {edit && <div className="space-y-4">
          {([['name', 'Full name'], ['email', 'Email'], ['title', 'Job title']] as const).map(([k, l]) => <div key={k}><label className="mb-1.5 block text-[12.5px] font-semibold">{l}</label><input className="input" value={(edit as any)[k] ?? ''} onChange={(ev) => setEdit({ ...edit, [k]: ev.target.value })} /></div>)}
          <div><label className="mb-1.5 block text-[12.5px] font-semibold">Role</label>
            <div className="grid gap-2">{ROLES.map((r) => <button key={r} onClick={() => setEdit({ ...edit, role: r })} className={cn('border p-3 text-left transition', edit.role === r ? 'border-ink bg-accent-soft' : 'border-line2 hover:border-ink')}><p className="text-[13.5px] font-semibold">{ROLE_INFO[r].label}</p><p className="text-[12.5px] text-mute">{ROLE_INFO[r].desc}</p></button>)}</div></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active !== false} onChange={(ev) => setEdit({ ...edit, active: ev.target.checked })} className="h-4 w-4 accent-[var(--accent)]" />Account active</label>
          {err && <p className="text-[13px] font-medium text-red-700">{err}</p>}
        </div>}
      </Drawer>
      <Modal open={!!del} onClose={() => setDel(null)} title="Remove team member?" footer={<><Button onClick={() => setDel(null)}>Cancel</Button><Button variant="danger" onClick={() => { removeUser(del!.id, user!.name); setDel(null) }}>Remove</Button></>}>
        <b className="text-ink">{del?.name}</b> will lose access immediately.
      </Modal>
    </div>
  )
}

export function ActivityPage() {
  const rows = useRows('_activity') as any[]
  const COL: Record<string, string> = { created: '#16a34a', updated: '#2563eb', deleted: '#dc2626', approved: '#7c3aed', rejected: '#dc2626' }
  return (
    <div className="fade-in">
      <PageHeader kicker="Administration" title="Audit trail" subtitle="Every addition, change, approval and deletion — who did it and when." />
      <div className="card divide-y divide-line">
        {rows.map((a) => (
          <div key={a.id} className="flex items-center gap-4 px-5 py-3">
            <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: COL[a.action] ?? '#98a2b3' }} />
            <Avatar name={a.user} size={26} />
            <p className="min-w-0 flex-1 text-[13.5px] text-mute"><b className="font-medium text-ink">{a.user}</b> {a.action} {a.entity?.toLowerCase()} <b className="font-medium text-ink">{a.label}</b></p>
            <span className="mono shrink-0 text-[12px] text-faint">{fmtTime(a.at)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function SettingsPage() {
  const { user, isAdmin } = useAuth()
  const [ok, setOk] = useState(false)
  const [confirm, setConfirm] = useState(false)
  return (
    <div className="fade-in max-w-3xl">
      <PageHeader kicker="Administration" title="Settings" subtitle="Company profile and demo controls." />
      <div className="card mb-5 p-6">
        <h3 className="display mb-4 text-[19px] font-semibold">Company profile</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {[['Business name', 'TransformBiz Demo Pvt. Ltd.'], ['GSTIN', '27ABCDE1234F1Z5'], ['Contact email', 'accounts@demo.transformbiz.in'], ['City', 'Mumbai, Maharashtra']].map(([l, v]) => (
            <div key={l}><label className="mb-1.5 block text-[12.5px] font-semibold">{l}</label><input className="input" defaultValue={v} disabled={!isAdmin} /></div>
          ))}
        </div>
        {!isAdmin && <p className="mt-3 text-[12.5px] text-mute">Only the Owner can edit company settings.</p>}
        {isAdmin && <div className="mt-4 flex items-center gap-3"><Button variant="primary" onClick={() => { setOk(true); setTimeout(() => setOk(false), 2000) }}>Save changes</Button>{ok && <span className="text-[13px] font-medium text-emerald-700">Saved</span>}</div>}
      </div>
      <UpiCard canEdit={isAdmin} />
      <div className="card p-6">
        <h3 className="display text-[19px] font-semibold">Demo data</h3>
        <p className="mt-1 text-[13.5px] text-mute">Changes are saved only in your browser. Reset any time to restore the original sample data before your next client meeting.</p>
        <Button className="mt-4" onClick={() => setConfirm(true)} disabled={!isAdmin}><RotateCcw size={15} />Reset demo data</Button>
        {!isAdmin && <p className="mt-2 text-[12px] text-faint">Signed in as {user?.role}. Switch to Owner to reset.</p>}
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Reset all demo data?" footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" onClick={() => { resetDB(); setConfirm(false) }}>Reset</Button></>}>Everything you added or changed will be replaced with the original sample data.</Modal>
    </div>
  )
}

function UpiCard({ canEdit }: { canEdit: boolean }) {
  const [v, setV] = useState(getBusinessUpi())
  const [ok, setOk] = useState(false)
  const bad = !!v && !UPI_RE.test(v)
  return (
    <div className="card mb-5 p-6">
      <h3 className="display text-[19px] font-semibold">Payments by UPI</h3>
      <p className="mt-1 text-[13.5px] text-mute">Invoices with money due show a scan-to-pay QR and a UPI payment link for this ID, on screen and on the printed invoice.</p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] flex-1"><label htmlFor="biz-upi" className="mb-1.5 block text-[12.5px] font-semibold">Business UPI ID</label><input id="biz-upi" className="input" placeholder="yourname@okhdfcbank" value={v} disabled={!canEdit} onChange={(e) => setV(e.target.value.trim())} /></div>
        {canEdit && <Button variant="primary" disabled={bad} onClick={() => { setBusinessUpi(v); setOk(true); setTimeout(() => setOk(false), 2000) }}>Save</Button>}
        {ok && <span className="text-[13px] font-medium text-emerald-700">Saved</span>}
      </div>
      {bad && <p className="mt-2 text-[12px] font-medium text-red-700">A UPI ID looks like name@bank.</p>}
    </div>
  )
}
