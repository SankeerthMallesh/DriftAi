import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, CircleDashed, Plus } from 'lucide-react'
import { ADVISORS } from '../advisors.ts'
import { useAuth } from '../auth'
import BotAvatar from '../BotAvatar'
import type { AppView, Bot, BotId } from '../types'
import { arrivedFrom, confirmPlan, loadBilling, openStripe, type Billing, type Mine } from './client.ts'
import Coins, { COINS } from './Coins'
import { dollars, planOf, PLANS, type Feature, type PlanId } from './plans.ts'
import './plans.css'

type Pick = PlanId | 'free'
const TEAM = Object.keys(ADVISORS) as BotId[]
/** Drift's own suggestion. It never says "most popular", because nobody has bought a plan yet. */
const OURS: Pick = 'plus'
/** What everyone has today. It isn't sold, so it isn't in plans.ts. */
const FREE = { id: 'free' as const, name: 'Free', cents: 0, line: 'Test an idea before you spend on it.', adds: ['A website you can edit and keep', 'All eight advisors', 'Some AI credits to begin with', 'The price and cost calculator', 'A calendar and skills'].map((text): Feature => ({ text })) }
const ALL = [FREE, ...PLANS]
const SAME: [string, string][] = [
  ['The website is yours', 'It’s one file. Download it and put it online wherever you like.'],
  ['Eight advisors, one job each', 'Money, prices, marketing, risk, suppliers, customers and more.'],
  ['Numbers you can push around', 'Change a price or a cost and see what you’d keep.'],
  ['Nothing leaves in your name', 'Drift never publishes, emails or posts for you.'],
  ['You know where it’s kept', 'Chats and notes stay in your browser. Your calendar and business plan are saved to your account.'],
]
const ASKED: [string, string][] = [
  ['Can I use Drift without paying?', 'Yes, for as long as you like, and without a card. AI answers use free credits, and those can run out.'],
  ['Will I lose my work if I cancel?', 'No. Nothing is deleted. Your plan runs to the end of the month you paid for, and then you’re back on Free.'],
  ['Can I change plans halfway through a month?', 'Yes. Going up starts right away and you pay the difference. Going down waits until the month you paid for ends.'],
  ['Do I get an invoice?', 'Yes, one for every payment. Press “Plan and invoices” on this page to download them, or to add your company name and tax number.'],
  ['Why are some things still being built?', 'Because they don’t work yet, and we’d rather say so. A plan can’t be sold for real money until everything in it works.'],
  ['Who sees my card number?', 'Only Stripe, the company that takes the payment. You type it on their page, not on ours.'],
]
const day = (s: number) => new Date(s * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
const about = (m: Mine) => m.status === 'past_due' ? 'Your last payment didn’t go through. Update your card to keep the plan.' : m.cancels ? `Cancelled. It works until ${day(m.ends)}.` : `Renews on ${day(m.ends)}.`

export default function Plans({ onNavigate }: { onNavigate: (v: AppView) => void }) {
  const { user } = useAuth(), account = user?.verified ? user.sub : null
  const [billing, setBilling] = useState<Billing>({ state: 'loading' })
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState<Pick | 'change' | null>(null)
  const working = useRef(false)

  useEffect(() => {
    let here = true
    const from = arrivedFrom(location.hash)
    void loadBilling(account).then(async b => {
      if (!here) return
      setBilling(b)
      if (b.state !== 'ready') return
      if (from === 'stopped') return setNote({ good: true, text: 'You left before paying. Nothing was charged.' })
      if (!from || !account) return
      if (from === 'paid') setNote({ good: true, text: 'Checking your payment with Stripe…' })
      const mine = await confirmPlan(account, from === 'paid')
      if (!here) return
      if (mine !== undefined) setBilling({ ...b, mine })
      if (from === 'paid') setNote(mine ? { good: true, text: `You’re on ${planOf(mine.plan)!.name}. Thank you.` } : { good: false, text: 'Stripe hasn’t confirmed the payment yet. Reload this page in a minute, and don’t pay again.' })
    })
    // Coming back with the browser's Back button can show this page as it was left, with its buttons still waiting.
    const back = (e: PageTransitionEvent) => { if (e.persisted) { working.current = false; setBusy(null) } }
    addEventListener('pageshow', back)
    return () => { here = false; removeEventListener('pageshow', back) }
  }, [account])

  /** `from` is the button that was pressed, so only that one says it is working. */
  async function go(plan: PlanId | null, from: Pick | 'change') {
    if (!account) return onNavigate('signin')
    if (working.current) return
    working.current = true
    setBusy(from); setNote(null)
    if (arrivedFrom(location.hash)) history.replaceState(null, '', '/#plans')
    const problem = await openStripe(account, plan)
    if (!problem) return
    working.current = false
    setBusy(null); setNote({ good: false, text: problem })
  }

  /** The plan in the middle of the screen is the one Penny sits on. */
  const list = useRef<HTMLDivElement>(null), aim = useRef(0), [at, setAt] = useState(0)
  useEffect(() => {
    document.getElementById('plans-title')?.focus({ preventScroll: true })
    const seen = new IntersectionObserver(all => { if (performance.now() > aim.current) for (const e of all) if (e.isIntersecting) setAt(Number((e.target as HTMLElement).dataset.n)) }, { rootMargin: '-38% 0px -58%' })
    list.current!.querySelectorAll('.plan').forEach(el => seen.observe(el))
    return () => seen.disconnect()
  }, [])
  // A jump goes straight there, not by way of every plan the page scrolls past.
  const show = (i: number) => { setAt(i); aim.current = performance.now() + 900; document.getElementById('plan-' + ALL[i].id)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth' }) }

  const open = billing.state === 'ready' ? billing : null, mine = open?.mine ?? null
  /** The one button on a plan. */
  const act = (id: Pick, name: string, [face, edge]: readonly [string, string]) => {
    const coin = { '--face': face, '--side': edge } as React.CSSProperties
    if (billing.state !== 'loading' && (id === 'free' ? account && !mine : mine?.plan === id)) return <p className="plan-yours"><Check size={19} aria-hidden />You’re on this one</p>
    if (id === 'free') return <button type="button" className="plan-go" style={coin} disabled={!!busy} onClick={() => mine ? void go(null, id) : onNavigate('landing')}>{busy === id ? 'Opening Stripe…' : mine ? 'Go back to Free' : 'Start for free'}</button>
    const sold = !!open?.plans.includes(id)
    return <button type="button" className="plan-go" style={coin} disabled={!!busy || !sold} onClick={() => void go(mine ? null : id, id)}>{billing.state === 'loading' ? 'One moment…' : !sold ? 'Not for sale yet' : busy === id ? 'Opening Stripe…' : `${mine ? 'Switch to' : 'Choose'} ${name}`}</button>
  }
  return <div className="plans">
    <div className="plans-in">
      <div className="plans-side">
        <h1 id="plans-title" tabIndex={-1}>Start at $0. Stay there if you like.</h1>
        <p>Each plan is the one before it with more on top. Pay only if you want the next one up.</p>
        <Coins names={ALL.map(p => p.name)} at={at} onPick={show} />
      </div>
      <div className="plans-list" ref={list}>
        {open?.mode === 'test' && <p className="plans-note">This is a test, so no real money moves. Pay with card 4242 4242 4242 4242, any future date and any code.</p>}
        <p className="plans-said" role="status" data-bad={note?.good === false || undefined}>{note?.text}</p>
        {mine && <div className="plans-mine"><p><strong>You’re on {planOf(mine.plan)!.name}.</strong> {about(mine)}</p><button type="button" className="desk-main" disabled={!!busy} onClick={() => void go(null, 'change')}>Plan and invoices <ArrowUpRight size={17} aria-hidden /></button></div>}
        {ALL.map((p, i) => {
          const now = p.adds.filter(f => !f.soon), later = p.adds.filter(f => f.soon)
          return <section key={p.id} id={`plan-${p.id}`} className="plan" data-n={i} data-on={i === at || undefined} aria-labelledby={`plan-${p.id}-name`}>
            <div className="plan-top"><h2 id={`plan-${p.id}-name`}>{p.name}</h2><p className="plan-price"><b>{dollars(p.cents)}</b> a month</p></div>
            <p className="plan-line">{p.line}{p.id === OURS && <strong> Where we’d start.</strong>}</p>
            {i > 0 && <h3>All of {ALL[i - 1].name}{now.length > 0 ? ', with' : '. Still being built'}</h3>}
            {now.length > 0 && <ul>{now.map(f => <li key={f.text}><Check size={18} strokeWidth={2.6} aria-hidden />{f.text}</li>)}</ul>}
            {later.length > 0 && <>{now.length > 0 && <h3>Still being built</h3>}<ul className="plan-later">{later.map(f => <li key={f.text}><CircleDashed size={18} aria-hidden />{f.text}</li>)}</ul></>}
            {act(p.id, p.name, COINS[i])}
          </section>
        })}
        <p className="plans-small">US dollars, charged every month until you cancel.{open?.mode === 'test' && <> {new Intl.ListFormat('en').format(PLANS.filter(p => !p.agreed).map(p => p.name))} prices are suggestions.</>}</p>
      </div>
    </div>
    <section className="plans-row" aria-labelledby="plans-same"><h2 id="plans-same">The same on all of them</h2>
      <div><div className="plans-team" aria-hidden="true">{TEAM.map(b => <BotAvatar key={b} bot={{ bot_id: b } as Bot} size={72} />)}</div><dl>{SAME.map(([what, how]) => <div key={what}><dt>{what}</dt><dd>{how}</dd></div>)}</dl></div></section>
    <section className="plans-row" aria-labelledby="plans-asked"><h2 id="plans-asked">Before you pay</h2>
      <div>{ASKED.map(([q, a]) => <details key={q}><summary>{q}<Plus size={20} aria-hidden /></summary><p>{a}</p></details>)}
        <p className="plans-legal"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></p></div></section>
  </div>
}
