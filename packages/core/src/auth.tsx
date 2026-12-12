import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import type { Action, Entity, Role, User } from './types'
import { useRows } from './db'
import { CLOUD, SIGN_OUT_URL } from './cloud'

export const ROLE_INFO: Record<Role, { label: string; desc: string; level: number }> = {
  owner: { label: 'Owner', desc: 'Full access: data, team, roles and settings', level: 4 },
  manager: { label: 'Manager', desc: 'Create, edit and approve. Cannot delete or manage roles', level: 3 },
  staff: { label: 'Staff', desc: 'Day-to-day entry and updates. Limited modules', level: 2 },
  viewer: { label: 'Viewer', desc: 'Read-only access for auditors and partners', level: 1 },
}
export const ROLES: Role[] = ['owner', 'manager', 'staff', 'viewer']

const DEFAULT_PERMS: Record<Role, Action[]> = {
  owner: ['view', 'create', 'edit', 'delete'],
  manager: ['view', 'create', 'edit'],
  staff: ['view', 'create', 'edit'],
  viewer: ['view'],
}

export function permsFor(e: Entity, role: Role): Action[] {
  if (e.hideFrom?.includes(role)) return []
  return e.perms?.[role] ?? DEFAULT_PERMS[role]
}

interface Ctx {
  user: User | null
  login: (u: User) => void
  logout: () => void
  can: (e: Entity, a: Action) => boolean
  isAdmin: boolean
  /** Cloud copies: the Google Workspace address the person signed in with. */
  email?: string
}
const AuthCtx = createContext<Ctx>(null as any)
export const useAuth = () => useContext(AuthCtx)

/**
 * Who is using the app. Demo sites: the visitor picks a sample person (kept for the visit only).
 * Cloud copies: the person's Google Workspace sign-in, matched by email to the team list that the
 * Owner keeps on the Team page. Nobody can switch to someone else.
 */
export function AuthProvider({ ns: _ns, email, children }: { ns: string; email?: string; children: ReactNode }) {
  const users = useRows('_users') as unknown as User[]
  const [uid, setUid] = useState<string | null>(null)
  const me = (email ?? '').trim().toLowerCase()
  const user = useMemo(() => CLOUD
    ? users.find((u) => u.active && String(u.email ?? '').trim().toLowerCase() === me) ?? null
    : users.find((u) => u.id === uid && u.active) ?? null, [users, uid, me])
  const value: Ctx = {
    user,
    login: (u) => { if (!CLOUD) setUid(u.id) },
    logout: () => { if (CLOUD) location.href = SIGN_OUT_URL; else setUid(null) },
    can: (e, a) => !!user && permsFor(e, user.role).includes(a),
    isAdmin: user?.role === 'owner',
    email: CLOUD ? me : undefined,
  }
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}
