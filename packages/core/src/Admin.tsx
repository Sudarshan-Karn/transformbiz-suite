import { useState } from 'react'
import { Check, Minus, Plus, Pencil, Trash2, RotateCcw, ShieldCheck } from 'lucide-react'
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
      <PageHeader icon="usercog" title="Team & Roles" subtitle="Control who can see, create, edit and delete across every module."
        actions={isAdmin ? <Button variant="primary" onClick={() => setEdit({ role: 'staff', active: true })}><Plus size={16} />Invite member</Button> : <span className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-500">Only the Owner can change roles</span>} />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {ROLES.map((r) => (
          <div key={r} className="card p-4"><div className="flex items-center justify-between"><Badge value={ROLE_INFO[r].label} tone={ROLE_TONE[r]} /><span className="text-2xl font-bold">{users.filter((u) => u.role === r && u.active).length}</span></div><p className="mt-3 text-xs leading-relaxed text-slate-500">{ROLE_INFO[r].desc}</p></div>
        ))}
      </div>
      <div className="card overflow-hidden">
        <div className="flex gap-1 border-b border-slate-100 px-4 pt-2">
          {([['team', 'Team members'], ['matrix', 'Permission matrix']] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={cn('border-b-2 px-3 py-2.5 text-sm font-semibold', tab === k ? 'border-accent text-accent' : 'border-transparent text-slate-500')}>{l}</button>)}
        </div>
        {tab === 'team' ? (
          <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Member</th><th>Role</th><th>Title</th><th>Status</th><th className="text-right">Actions</th></tr></thead><tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><div className="flex items-center gap-3"><Avatar name={u.name} /><div><p className="font-semibold text-slate-800">{u.name}{u.id === user?.id && <span className="ml-2 text-xs font-medium text-accent">(you)</span>}</p><p className="text-xs text-slate-500">{u.email}</p></div></div></td>
                <td><Badge value={ROLE_INFO[u.role].label} tone={ROLE_TONE[u.role]} /></td>
                <td className="text-slate-600">{u.title}</td>
                <td><Badge value={u.active ? 'Active' : 'Inactive'} /></td>
                <td className="text-right">{isAdmin && <div className="inline-flex gap-1"><button onClick={() => setEdit(u)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-accent"><Pencil size={16} /></button>{u.id !== user?.id && <button onClick={() => setDel(u)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={16} /></button>}</div>}</td>
              </tr>
            ))}
          </tbody></table></div>
        ) : (
          <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Record type</th>{ROLES.map((r) => <th key={r} className="text-center">{ROLE_INFO[r].label}<span className="block text-[10px] font-normal normal-case tracking-normal text-slate-400">view · add · edit · delete</span></th>)}</tr></thead><tbody>
            {entities.map((e) => (
              <tr key={e.key}><td className="font-semibold">{e.plural}</td>
                {ROLES.map((r) => { const p = permsFor(e, r); return <td key={r}><div className="flex justify-center gap-2.5">{(['view', 'create', 'edit', 'delete'] as const).map((a) => p.includes(a) ? <Check key={a} size={16} className="text-emerald-500" /> : <Minus key={a} size={16} className="text-slate-300" />)}</div></td> })}
              </tr>
            ))}
          </tbody></table></div>
        )}
      </div>
      <Drawer open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit member' : 'Invite team member'} subtitle="Roles apply instantly across all modules"
        footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={submit}>{edit?.id ? 'Save' : 'Send invite'}</Button></>}>
        {edit && <div className="space-y-4">
          {([['name', 'Full name'], ['email', 'Email'], ['title', 'Job title']] as const).map(([k, l]) => <div key={k}><label className="mb-1.5 block text-sm font-semibold">{l}</label><input className="input" value={(edit as any)[k] ?? ''} onChange={(ev) => setEdit({ ...edit, [k]: ev.target.value })} /></div>)}
          <div><label className="mb-1.5 block text-sm font-semibold">Role</label>
            <div className="grid gap-2">{ROLES.map((r) => <button key={r} onClick={() => setEdit({ ...edit, role: r })} className={cn('rounded-xl border p-3 text-left transition', edit.role === r ? 'border-accent bg-accent-soft' : 'border-slate-200 hover:bg-slate-50')}><p className="text-sm font-semibold">{ROLE_INFO[r].label}</p><p className="text-xs text-slate-500">{ROLE_INFO[r].desc}</p></button>)}</div></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active !== false} onChange={(ev) => setEdit({ ...edit, active: ev.target.checked })} className="h-4 w-4 accent-[var(--accent)]" />Account active</label>
          {err && <p className="text-sm font-medium text-rose-600">{err}</p>}
        </div>}
      </Drawer>
      <Modal open={!!del} onClose={() => setDel(null)} title="Remove team member?" footer={<><Button onClick={() => setDel(null)}>Cancel</Button><Button variant="danger" onClick={() => { removeUser(del!.id, user!.name); setDel(null) }}>Remove</Button></>}>
        <b>{del?.name}</b> will lose access immediately.
      </Modal>
    </div>
  )
}

export function ActivityPage() {
  const rows = useRows('_activity') as any[]
  const COL: Record<string, string> = { created: 'bg-emerald-500', updated: 'bg-sky-500', deleted: 'bg-rose-500', approved: 'bg-violet-500' }
  return (
    <div className="fade-in">
      <PageHeader icon="history" title="Activity & Audit Trail" subtitle="Every create, edit and delete is logged with who did it and when." />
      <div className="card p-2">
        {rows.map((a) => (
          <div key={a.id} className="flex items-center gap-4 rounded-xl px-4 py-3 hover:bg-slate-50">
            <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', COL[a.action] ?? 'bg-slate-400')} />
            <Avatar name={a.user} size={30} />
            <p className="min-w-0 flex-1 text-sm text-slate-600"><b className="text-slate-900">{a.user}</b> {a.action} {a.entity?.toLowerCase()} <b className="text-slate-900">{a.label}</b></p>
            <span className="shrink-0 text-xs text-slate-400">{fmtTime(a.at)}</span>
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
      <PageHeader icon="settings" title="Settings" subtitle="Company profile and demo controls." />
      <div className="card mb-5 p-6">
        <h3 className="mb-4 font-semibold">Company profile</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {[['Business name', 'TransformBiz Demo Pvt. Ltd.'], ['GSTIN', '27ABCDE1234F1Z5'], ['Contact email', 'accounts@demo.transformbiz.in'], ['City', 'Mumbai, Maharashtra']].map(([l, v]) => (
            <div key={l}><label className="mb-1.5 block text-sm font-semibold">{l}</label><input className="input" defaultValue={v} disabled={!isAdmin} /></div>
          ))}
        </div>
        {!isAdmin && <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><ShieldCheck size={14} />Only the Owner can edit company settings.</p>}
        {isAdmin && <div className="mt-4 flex items-center gap-3"><Button variant="primary" onClick={() => { setOk(true); setTimeout(() => setOk(false), 2000) }}>Save changes</Button>{ok && <span className="text-sm font-medium text-emerald-600">Saved ✓</span>}</div>}
      </div>
      <div className="card p-6">
        <h3 className="font-semibold">Demo data</h3>
        <p className="mt-1 text-sm text-slate-500">This is a sales demo — changes are saved only in your browser. Reset any time to restore the original sample data before your next client meeting.</p>
        <Button className="mt-4" onClick={() => setConfirm(true)} disabled={!isAdmin}><RotateCcw size={16} />Reset demo data</Button>
        {!isAdmin && <p className="mt-2 text-xs text-slate-400">Signed in as {user?.role} — switch to Owner to reset.</p>}
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Reset all demo data?" footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" onClick={() => { resetDB(); setConfirm(false) }}>Reset</Button></>}>Everything you added or changed will be replaced with the original sample data.</Modal>
    </div>
  )
}
