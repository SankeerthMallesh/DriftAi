import { useSyncExternalStore } from 'react'
import { useAuth } from '../auth.tsx'
import { CHANGE, NONE, readSkills } from './store.ts'

const subscribe = (f: () => void) => { addEventListener(CHANGE, f); addEventListener('storage', f); return () => { removeEventListener(CHANGE, f); removeEventListener('storage', f) } }
export function useSkills() {
  const { user } = useAuth(), scope = user?.verified ? user.sub : 'guest'
  return { scope, saved: useSyncExternalStore(subscribe, () => readSkills(scope), () => NONE) }
}
