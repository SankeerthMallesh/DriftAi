import { Check, Copy, NotebookPen, Shuffle, ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ArchivedChat, Entry, Recipient } from './teamHistory.ts'
import './workspace-team.css'
import type { Bot, BotId, Inputs, QuickAction } from './types.ts'
import { ADVISORS } from './advisors.ts'
import { BOTS } from './fallbackBots.ts'
import { useTeamLooks } from './BotAvatar.tsx'
import { BotIcon, SHORT_ROLE, botStyle, usd } from './ui.tsx'

const STARTERS: Record<BotId | 'auto', string[]> = {
  auto: ['What should I do first?', 'Should I raise my prices?', 'Can I survive a slow month?'],
  finance_bot: ['Am I making enough profit?', 'What price would the model test next?'],
  analyst_bot: ['What if I raise prices by 10%?', 'How sure is the best price?'],
  marketing_bot: ['Is my ad spend paying off?', 'What if I cut ads by $10?'],
  ops_bot: ['When would I need another worker?', 'Do I need everyone on shift?'],
  risk_bot: ['Can I survive a slow month?', 'What if my rent goes up 10%?'],
  supply_chain_bot: ['What if my supplier raises prices by 10%?', 'Are my costs too high?'],
  cx_bot: ['Will regulars be upset by my price?', 'Is my team stretched too thin?'],
  cfo_bot: ['What should I do first?', 'Give me the big picture.'],
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [state, setState] = useState(label)
  useEffect(() => {
    if (state === label) return
    const timer = setTimeout(() => setState(label), 2000)
    return () => clearTimeout(timer)
  }, [state, label])
  return (
    <button type="button" aria-live="polite" onClick={async () => {try {await navigator.clipboard.writeText(text); setState('Copied')} catch {setState('Could not copy')}}}
      className="flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] text-soft hover:bg-raised hover:text-ink pointer-coarse:h-11">
      {state === 'Copied' ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{state}
    </button>
  )
}

interface Props {
  bots: Bot[]
  log: Entry[]
  archives: ArchivedChat[]
  target: Recipient
  inputs: Inputs
  planName: string
  ask: (message: string) => void
  onAction: (action: QuickAction) => void
  onOpenNote: (id: string) => void
  onWebsite: () => void
}

export default function BotBoardDock({ bots, log, archives, target, inputs, planName, ask, onAction, onOpenNote, onWebsite }: Props) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.focus({preventScroll:true}) }, [])
  const bot = bots.find(b => b.bot_id === target)
  const { nameOf } = useTeamLooks()
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }, [log])

  return (
    <section aria-label="Business chat" className="workspace-chat flex min-h-[280px] flex-1 flex-col">
      {archives.length > 0 && <details className="team-archive">
        <summary>Earlier conversations</summary>
        <p>Read only. These messages stay separate from your business chat.</p>
        {archives.map(({ target: recipient, lines }) => <details key={recipient}>
          <summary>{recipient === 'auto' ? 'Auto' : nameOf(recipient)} · {lines.length} {lines.length === 1 ? 'message' : 'messages'}</summary>
          {lines.map((line, i) => <p key={i}>
            <strong>{line.from === 'owner' ? 'You' : line.from === 'notes' ? 'Notes' : nameOf(line.reply.bot_id)}</strong>
            {' '}{line.from === 'owner' ? line.text : line.from === 'notes' ? line.reply.text : line.reply.reply}
          </p>)}
        </details>)}
      </details>}
      <div ref={list} role="log" aria-label="Conversation" tabIndex={0} className="workspace-chat-log scroll-thin min-h-[100px] flex-1 space-y-6 overflow-y-auto">
        {log.length === 0 && (
          <div className="workspace-chat-empty">
            {bot ? <span className="workspace-mascot-greeting"><BotIcon bot={bot} size={92} /></span> :
              <span className="team-intro" aria-hidden="true">
                {(['finance_bot', 'cfo_bot', 'cx_bot'] as const).map(id => {
                  const member = bots.find(b => b.bot_id === id)
                  return member && <BotIcon key={id} bot={member} size={id === 'cfo_bot' ? 88 : 64} />
                })}
              </span>}
            <p className="text-2xl font-semibold tracking-tight">{bot ? `Hi, I’m ${nameOf(bot.bot_id)}.` : 'What are you working on?'}</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-soft">{bot ? (bot.bot_id === 'cfo_bot' ? 'I’m your team generalist. I can help you set priorities and weigh trade-offs.' : `${bot.role}. ${ADVISORS[bot.bot_id].job}`) : `Ask about ${planName} or your notes. Auto picks a specialist for each question. Choose Team for the big picture.`}</p>
          </div>
        )}
        {log.map(entry => {
          if (entry.from === 'owner') return <p key={entry.id} className="workspace-owner-message ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-raised px-5 py-3">{entry.text}</p>
          if (entry.from === 'notes') {
            return (
              <div key={entry.id}>
                <p className="flex items-center gap-1.5 text-[13px] font-medium text-soft"><NotebookPen size={15} aria-hidden />Your notes</p>
                <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{entry.reply.text}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                  {entry.reply.refs.map(r => (
                    <button key={r.id} type="button" onClick={() => onOpenNote(r.id)} className="min-h-9 max-w-full truncate rounded-full border border-line px-3 text-[13px] hover:bg-raised pointer-coarse:min-h-11">Open {r.title}</button>
                  ))}
                  {entry.reply.refs.length > 0 && <CopyButton text={entry.reply.text} />}
                </div>
              </div>
            )
          }
          const b = bots.find(x => x.bot_id === entry.reply.bot_id) ?? BOTS.find(x => x.bot_id === entry.reply.bot_id)!
          return (
            <div key={entry.id} style={botStyle(b)} className={'bot workspace-reply' + (entry === log[log.length - 1] ? ' workspace-reply-arrive' : '')}>
              <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-bot"><BotIcon bot={b} size={36} /><span className="min-w-0 wrap-anywhere">{nameOf(b.bot_id)} · {b.bot_id === 'cfo_bot' ? 'Team' : entry.reply.role}</span>
                <span className="ml-auto text-xs font-normal text-faint">{entry.reply.source === 'supplied' ? 'Your figures' : entry.reply.source === 'purchases' ? 'Your purchase list' : entry.reply.source === 'evidence' ? 'Evidence' : entry.reply.source === 'clarify' ? 'Needs details' : entry.reply.source === 'reported' ? 'Your counts · local' : entry.reply.source === 'guidance' ? 'Guided suggestion' : entry.reply.source === 'device-model' ? 'On-device calculation' : entry.reply.source === 'server-model' ? 'Model calculation' : entry.reply.source === 'ai-wording' ? ('AI response · '+(entry.reply.providerName??'modeled inputs')) : 'Advisor response'}</span>
              </div>
              {entry.reply.source==='ai-wording' && <p className="text-xs text-soft">Based on plan estimates. Verify the advice before acting.</p>}
              {entry.reply.wording==='local' && entry.reply.source!=='device-model' && <p className="text-xs text-soft">Answered on this device using rules.</p>}
              {entry.reply.wording==='fallback' && <p className="text-xs text-soft">AI unavailable or reply rejected. Showing a rules-based answer.</p>}
              {['unauthenticated','unavailable'].includes(entry.reply.wording||'') && <p className="text-xs text-soft">AI unavailable for this request. Using plan rules.</p>}
              <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{entry.reply.reply}</p>
              {entry.basis && entry.reply.source!=='guidance' && <details><summary>Plan assumptions at reply</summary><p className="workspace-reply-basis text-xs text-faint">{entry.basis.plan} · {usd(entry.basis.price)} per sale · {entry.basis.demand.toLocaleString()} modeled sales · {usd(entry.basis.dailyProfit)}/day profit · whole shifts · 30-day month</p></details>}
              {entry.reply.source==='guidance'&&entry.reply.reply.includes('Divide first-time')&&<p className="text-xs text-soft mt-3">Enter aggregate counts only, in this format: “X of Y returned within 30 days”.</p>}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {entry.reply.destination === 'website' && <button type="button" className="team-website" onClick={onWebsite}>Open website chat</button>}
                {entry.reply.quick_actions.map(a => {
                  const done = Object.entries(a.suggested_inputs).every(([k, v]) => inputs[k as keyof Inputs] === v)
                  return (
                    <button key={a.label} type="button" disabled={done} onClick={() => onAction(a)}
                      className="flex min-h-9 items-center gap-1.5 rounded-full border border-rail px-3 py-1 text-left text-[13px] hover:bg-raised disabled:border-line disabled:text-faint pointer-coarse:min-h-11">
                      {done && <Check size={14} aria-hidden />}{done ? a.label : 'Review: ' + a.label}{done && <span className="sr-only">, already set</span>}
                    </button>
                  )
                })}
                <CopyButton text={entry.reply.reply} />
              </div>
            </div>
          )
        })}
      </div>

      <div className="workspace-chat-starters shrink-0 px-2 pb-2 pt-2">
        {log.length === 0 && <div aria-label="Questions to try" role="group" className="scroll-thin flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
          {STARTERS[target].map(s => (
            <button key={s} type="button" onClick={() => ask(s)} className="min-h-9 rounded-full border border-line px-3 py-1 text-left text-[13px] text-soft hover:bg-raised hover:text-ink disabled:opacity-50 pointer-coarse:min-h-11">{s}</button>
          ))}
        </div>}
        <p className="mt-2.5 text-xs text-faint">Local rules and calculations. Review plan changes before applying. No email sending or publishing.</p>
      </div>
    </section>
  )
}

interface SelectorProps {
  bots: Bot[]
  target: Recipient
  onTarget: (recipient: Recipient) => void
}

function shortRole(bot: Bot) {
  return bot.bot_id === 'cfo_bot' ? 'Team' : SHORT_ROLE[bot.bot_id] ?? bot.name
}

export function MobileRecipient({ bots, target, onTarget }: SelectorProps) {
  const { nameOf } = useTeamLooks()
  const bot = bots.find(b => b.bot_id === target)
  return <label className="workspace-recipient lg:hidden">
    {bot ? <BotIcon bot={bot} size={32} /> : <Shuffle size={18} aria-hidden />}
    <select aria-label="Who answers" value={target} onChange={e => onTarget(e.target.value as Recipient)}>
      <option value="auto">Auto · Pick a specialist for me</option>
      {bots.map(b => <option key={b.bot_id} value={b.bot_id}>{shortRole(b)} · {nameOf(b.bot_id)}</option>)}
    </select>
    <ChevronDown size={18} aria-hidden />
  </label>
}

export function BotSelector({ bots, target, onTarget, compact = false }: SelectorProps & { compact?: boolean }) {
  const { nameOf } = useTeamLooks()
  const primary: BotId[] = ['cfo_bot', 'finance_bot', 'analyst_bot']
  const rank = (bot: Bot) => primary.includes(bot.bot_id) ? primary.indexOf(bot.bot_id) : primary.length
  const ordered = [...bots].sort((a,b) => rank(a) - rank(b))
  return (
    <section aria-label="Advisory team" className="shrink-0">
      <div className="flex min-h-11 items-center justify-between gap-2 px-1">
        <h2 className="text-sm font-semibold">Who answers</h2>
        <button type="button" title="Auto picks a specialist for each question" aria-pressed={target === 'auto'} onClick={() => onTarget('auto')} className="team-auto">
          <Shuffle size={14} aria-hidden /> Auto
        </button>
      </div>
      <div role="group" aria-label="Choose a specialist" className={compact ? "workspace-mobile-team" : "workspace-team-grid"}>
        {ordered.map((b, i) => {
          const name = nameOf(b.bot_id)
          const role = shortRole(b)
          const label = b.bot_id === 'cfo_bot' ? `Team · ${name}, general advisor` : `${role} · ${name}, ${b.role}`
          return <button key={b.bot_id} type="button" aria-label={label} aria-pressed={target === b.bot_id} title={label}
            onClick={() => onTarget(b.bot_id)} style={botStyle(b)}
            className={`bot workspace-bot ${compact || i < 3 ? 'workspace-bot-tile' : 'workspace-bot-row'}`}>
            <BotIcon bot={b} size={compact ? 65 : i < 3 ? 46 : 37} />
            <span className="min-w-0 max-w-full">
              <span className="block truncate font-medium">{compact || i < 3 ? role : name}</span>
              {!compact && <span className="block truncate text-[11px] text-faint">{i < 3 ? name : b.role}</span>}
            </span>
          </button>
        })}
      </div>
    </section>
  )
}
