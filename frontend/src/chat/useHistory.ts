import { useEffect, useState } from 'react'
import { listChats, watchChats, type ChatLine, type Project } from './history.ts'

export interface History { chats: ChatLine[]; projects: Project[]; ready: boolean; blocked: boolean }

/** The saved chats and projects, kept up to date with this tab and others. */
export function useHistory(scope: string, on: boolean): History {
  const [all, setAll] = useState<History>({ chats: [], projects: [], ready: false, blocked: false })
  useEffect(() => {
    if (!on) return
    let gone = false, turn = 0
    const load = () => { const mine = ++turn; listChats(scope).then(x => { if (!gone && mine === turn) setAll({ ...x, ready: true, blocked: false }) }, () => { if (!gone && mine === turn) setAll(a => ({ ...a, ready: true, blocked: true })) }) }
    load()
    const stop = watchChats(load)
    return () => { gone = true; stop() }
  }, [scope, on])
  return all
}
