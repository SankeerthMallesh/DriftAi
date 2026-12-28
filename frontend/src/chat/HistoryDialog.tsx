import { Check, Pencil, Trash2, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import BotAvatar from '../BotAvatar.tsx'
import type { Bot } from '../types.ts'
import { deleteAllChats, deleteChat, keeping, listChats, matches, MAX_CHATS, renameChat, setKeeping, when, type ChatLine } from './history.ts'

interface Props {
  scope: string
  bots: Bot[]
  /** The chat on screen. */
  now: string
  onOpen: (id: string) => void
  /** Null means all of them. */
  onGone: (id: string | null) => void
  onClose: () => void
}

export default function HistoryDialog({ scope, bots, now, onOpen, onGone, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null)
  const [chats, setChats] = useState<ChatLine[] | null>(null)
  const [problem, setProblem] = useState('')
  const [search, setSearch] = useState('')
  const [naming, setNaming] = useState<{ id: string; title: string } | null>(null)
  const [keep, setKeep] = useState(keeping)
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
    // On the heading, so a phone's keyboard doesn't cover the list.
    title.current?.focus()
    let gone = false
    listChats(scope).then(c => { if (!gone) setChats(c) }, () => { if (!gone) { setChats([]); setProblem('This browser didn’t let Drift open your saved chats. Private windows often block this.') } })
    return () => { gone = true }
  }, [scope])

  const attempt = async (work: Promise<void>, then: () => void) => {
    setProblem('')
    try { await work; then() } catch { setProblem('That didn’t work. Try again.') }
  }
  const remove = (c: ChatLine) => {
    if (!window.confirm(`Delete “${c.title}”? This can’t be undone.`)) return
    void attempt(deleteChat(scope, c.id), () => { setChats(l => l && l.filter(x => x.id !== c.id)); onGone(c.id); title.current?.focus() })
  }
  const removeAll = () => {
    if (!window.confirm('Delete all your past chats on this device? This can’t be undone.')) return
    void attempt(deleteAllChats(scope), () => { setChats([]); onGone(null); title.current?.focus() })
  }
  const rename = () => {
    if (!naming) return
    const name = naming.title.trim(), { id } = naming
    setNaming(null)
    if (name) void attempt(renameChat(scope, id, name), () => setChats(l => l && l.map(x => x.id === id ? { ...x, title: name } : x)))
  }
  const shown = (chats ?? []).filter(c => !search.trim() || matches(c, search.trim()))

  return (
    <dialog ref={dialog} className="dplug dpast" aria-labelledby="dpast-title" onCancel={e => { e.preventDefault(); if (naming) setNaming(null); else onClose() }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dplug-in">
        <header>
          <h2 id="dpast-title" ref={title} tabIndex={-1}>Past chats</h2>
          <button type="button" aria-label="Close past chats" onClick={onClose}><X size={20} aria-hidden /></button>
        </header>
        {problem && <p role="alert">{problem}</p>}
        {!!chats?.length && <input type="search" aria-label="Search past chats" placeholder="Search" autoComplete="off" value={search} onChange={e => setSearch(e.target.value)} />}
        <div className="dpast-list">
          {shown.map((c, n) => {
            const label = when(c.at), bot = bots.find(b => b.bot_id === c.target)
            return <Fragment key={c.id}>
              {(n === 0 || when(shown[n - 1].at) !== label) && <h3>{label}</h3>}
              {naming?.id === c.id ? (
                <form className="dpast-row" onSubmit={e => { e.preventDefault(); rename() }}>
                  <input autoFocus aria-label="Chat name" maxLength={80} value={naming.title} onFocus={e => e.target.select()} onChange={e => setNaming({ id: c.id, title: e.target.value })} />
                  <button type="submit" aria-label="Save name"><Check size={18} aria-hidden /></button>
                  <button type="button" aria-label="Keep the old name" onClick={() => setNaming(null)}><X size={18} aria-hidden /></button>
                </form>
              ) : (
                <div className="dpast-row" data-now={c.id === now}>
                  <button type="button" className="dpast-open" aria-current={c.id === now || undefined} onClick={() => onOpen(c.id)}>
                    <BotAvatar bot={bot ?? bots.find(b => b.bot_id === 'cfo_bot') ?? bots[0]} size={30} />
                    <span><strong>{c.title}</strong><small>{bot?.role ?? 'Whole team'}{c.id === now ? ' · open now' : ''}</small></span>
                  </button>
                  <button type="button" aria-label={`Rename ${c.title}`} title="Rename" onClick={() => setNaming({ id: c.id, title: c.title })}><Pencil size={16} aria-hidden /></button>
                  <button type="button" aria-label={`Delete ${c.title}`} title="Delete" onClick={() => remove(c)}><Trash2 size={16} aria-hidden /></button>
                </div>
              )}
            </Fragment>
          })}
          {chats && !shown.length && !problem && <p>{search.trim() ? 'No chats match that.' : 'Nothing here yet. Your chats will show up after Drift answers.'}</p>}
        </div>
        <label className="dpast-keep"><input type="checkbox" checked={keep} onChange={e => { setKeep(e.target.checked); setKeeping(e.target.checked) }} /><span>Save my chats on this device</span></label>
        <p>{keep ? `Your latest ${MAX_CHATS} chats stay in this browser, even after you sign out. They don’t show up on your other devices.` : 'New messages won’t be saved. Chats saved before stay until you delete them.'}</p>
        {!!chats?.length && <button type="button" className="dpast-all" onClick={removeAll}>Delete all past chats</button>}
      </div>
    </dialog>
  )
}
