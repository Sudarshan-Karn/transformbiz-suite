import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import type { Action, Entity, Role, User } from './types'
import { useRows } from './db'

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
}
const AuthCtx = createContext<Ctx>(null as any)
export const useAuth = () => useContext(AuthCtx)

export function AuthProvider({ ns, children }: { ns: string; children: ReactNode }) {
  const key = `tb:${ns}:session`
  const users = useRows('_users') as unknown as User[]
  const [uid, setUid] = useState<string | null>(() => { try { return localStorage.getItem(key) } catch { return null } })
  const user = useMemo(() => users.find((u) => u.id === uid && u.active) ?? null, [users, uid])
  const value: Ctx = {
    user,
    login: (u) => { setUid(u.id); try { localStorage.setItem(key, u.id) } catch {} },
    logout: () => { setUid(null); try { localStorage.removeItem(key) } catch {} },
    can: (e, a) => !!user && permsFor(e, user.role).includes(a),
    isAdmin: user?.role === 'owner',
  }
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}
