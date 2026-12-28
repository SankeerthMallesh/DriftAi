import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { ChatStatus, Credits } from './contract.ts'
import { clock, credits as creditsText } from './say.ts'

export type SheetView = 'about' | 'agree:chat' | 'agree:photo' | 'agree:voice'

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null), top = useRef<HTMLHeadingElement>(null), heading = useId()
  useEffect(() => { const d = dialog.current!; if (!d.open) d.showModal(); top.current?.focus(); return () => d.close() }, [])
  return <dialog ref={dialog} className="ac-sheet" aria-labelledby={heading} onCancel={e => { e.preventDefault(); e.stopPropagation(); onClose() }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div><header><h3 id={heading} ref={top} tabIndex={-1}>{title}</h3><button type="button" className="ac-round" aria-label="Close" onClick={onClose}><X size={20} aria-hidden /></button></header>{children}</div>
  </dialog>
}

const listOf = (names: string[]) => names.length ? new Intl.ListFormat('en', { type: 'disjunction' }).format(names) : 'the company that runs the AI'

export function ChatSheet({ view, status, credits, online, agreedAlready, onOnline, onForget, onAgree, onClose }: {
  view: SheetView; status: ChatStatus | null; credits: Credits | null; online: boolean; agreedAlready: boolean
  onOnline: (on: boolean) => void; onForget: () => void; onAgree: (companies: string[]) => void; onClose: () => void
}) {
  const companies = status?.companies ?? [], who = listOf(companies.map(c => c.name)), ready = !!status?.ready
  if (view !== 'about') {
    const kind = view.slice(6) as 'chat' | 'photo' | 'voice'
    const to = kind === 'photo' ? status?.photos.company || who : kind === 'voice' ? status?.voice.company || who : who
    return <Sheet title={kind === 'photo' ? 'Send photos to the AI?' : kind === 'voice' ? 'Turn your voice into words?' : 'Send your messages to the AI?'} onClose={onClose}>
      {kind === 'chat' && <p>To answer you, Drift’s server passes your message to {to}. The last few messages in this chat go too, with any numbers from your saved plan that fit the question.</p>}
      {kind === 'photo' && <p>Your photo is made smaller here first, which also removes the place and camera details. Then Drift’s server passes it to {to}.</p>}
      {kind === 'voice' && <p>Your recording goes through Drift’s server to {to} and comes back as words. You can change them before you send anything.</p>}
      {companies.filter(c => c.keeps && (kind === 'chat' || c.name === to)).map(c => <p key={c.id}><b>{c.name}.</b> {c.keeps}</p>)}
      <p>Leave out passwords, card numbers and private details about customers.</p>
      <footer><button type="button" className="ac-soft" onClick={onClose}>Not now</button><button type="button" className="ac-main" onClick={() => onAgree(companies.map(c => c.id))}>Agree and continue</button></footer>
    </Sheet>
  }
  return <Sheet title="How your messages are handled" onClose={onClose}>
    <dl>
      <div><dt>Your chats</dt><dd>Kept in this browser only. Drift’s server doesn’t store them, and they don’t follow you to another device.</dd></div>
      {ready ? <>
        <div><dt>AI answers</dt><dd>Your message goes through Drift’s server to {who}, and only after you agree.{companies.filter(c => c.keeps).map(c => ` ${c.keeps}`)}</dd></div>
        <div><dt>Photos and voice</dt><dd>Photos are made smaller first, which removes place and camera details. Your voice is recorded only while the recording bar shows.</dd></div>
      </> : <div><dt>AI answers</dt><dd>Not available right now, so nothing you write here is sent anywhere. Standard replies are worked out on this device.</dd></div>}
      <div><dt>What Drift can’t do here</dt><dd>It drafts and advises. It can’t send email, post, publish or change your accounts.</dd></div>
      {credits && <div><dt>Today’s allowance</dt><dd>{creditsText(credits.remaining)} left of {credits.allowance}. Back to full at {clock(credits.resetsAt)}. There is nothing to buy.</dd></div>}
    </dl>
    {ready && <label className="ac-switch"><span>Use AI answers<small>Off means standard replies, on this device only</small></span><input type="checkbox" role="switch" checked={online} onChange={e => onOnline(e.currentTarget.checked)} /></label>}
    {agreedAlready && <footer><button type="button" className="ac-soft" onClick={onForget}>Ask me again before sending</button></footer>}
  </Sheet>
}
