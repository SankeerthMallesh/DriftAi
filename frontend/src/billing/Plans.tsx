import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Calculator, Check, ChevronDown, CircleDashed, Eye, FileDown, ShieldCheck, type LucideIcon } from 'lucide-react'
import { useAuth } from '../auth'
import { ADVISORS } from '../advisors.ts'
import BotAvatar from '../BotAvatar'
import type { AppView, Bot, BotId } from '../types'
import { arrivedFrom, confirmPlan, loadBilling, openStripe, type Billing, type Mine } from './client.ts'
import { dollars, planOf, PLANS, type Feature, type PlanId } from './plans.ts'
import './plans.css'

type Pick = PlanId | 'free'
const TEAM = Object.keys(ADVISORS) as BotId[]
/** The card that stands out. It says "Recommended", because nobody has bought a plan yet and "Most popular" would not be true. */
const BEST: Pick = 'plus'
/** What everyone has today. It isn't sold, so it isn't in plans.ts. */
const FREE = { id: 'free' as const, name: 'Free', cents: 0, line: 'For trying out an idea.', adds: ['Website builder, with a file you can keep', 'All eight advisors', 'Free AI credits to start with', 'Price and cost calculator', 'Calendar and skills'].map((text): Feature => ({ text })) }
const EVERY: [LucideIcon, string, string][] = [
  [FileDown, 'Your site is a file you own', 'Download it any time and put it online wherever you like.'],
  [Calculator, 'See what you keep', 'Change a price or a cost and watch your profit move.'],
  [ShieldCheck, 'Nothing goes out for you', 'Drift never publishes, emails or posts in your name.'],
  [Eye, 'You see where things go', 'Chats and notes stay in your browser. Your calendar and business plan are saved to your account.'],
]
const QUESTIONS: [string, string][] = [
  ['Is Drift free?', 'Yes. The website builder, calculator, calendar and advisors are free, and you don’t need a card. AI answers use free credits, which can run out.'],
  ['Does Drift take a cut of my sales?', 'No. Drift doesn’t handle your sales.'],
  ['Can I switch plans?', 'Yes. Moving up starts right away and you pay the difference. Moving down starts when the month you paid for ends.'],
  ['What happens when I cancel?', 'Your plan keeps working until the month you paid for ends. Then you’re back on Free.'],
  ['Does Drift see my card?', 'No. You type it on Stripe’s page, and Stripe takes the payment.'],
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

  if (billing.state === 'loading') return <p role="status">Loading the prices…</p>
  const open = billing.state === 'ready' ? billing : null, mine = open?.mine ?? null
  /** The one button on a card. */
  const act = (id: Pick, name: string) => {
    if (id === 'free' ? account && !mine : mine?.plan === id) return <p className="tier-yours"><Check size={19} aria-hidden />Your plan</p>
    if (id === 'free') return <button type="button" className="tier-go" disabled={!!busy} onClick={() => mine ? void go(null, id) : onNavigate('landing')}>{busy === id ? 'Opening Stripe…' : mine ? 'Go back to Free' : 'Start for free'}</button>
    const sold = !!open?.plans.includes(id)
    return <button type="button" className="tier-go" disabled={!!busy || !sold} onClick={() => void go(mine ? null : id, id)}>{!sold ? 'Not on sale yet' : busy === id ? 'Opening Stripe…' : `${mine ? 'Switch to' : 'Get'} ${name}`}</button>
  }
  return <div className="plans">
    {open?.mode === 'test' && <p className="plans-note">Test mode. No real money moves. Pay with card 4242 4242 4242 4242, any future date and any code.</p>}
    <p className="plans-said" role="status" data-bad={note?.good === false || undefined}>{note?.text}</p>
    {mine && <div className="plans-mine"><p><strong>You’re on {planOf(mine.plan)!.name}.</strong> {about(mine)}</p><button type="button" className="desk-main" disabled={!!busy} onClick={() => void go(null, 'change')}>Change or cancel <ArrowUpRight size={17} aria-hidden /></button></div>}
    <div className="tiers">
      {[FREE, ...PLANS].map((p, i, all) => {
        const now = p.adds.filter(f => !f.soon), later = p.adds.filter(f => f.soon)
        return <section key={p.id} className="tier" data-plan={p.id} data-best={p.id === BEST || undefined} aria-labelledby={`tier-${p.id}`}>
          {p.id === BEST && <p className="tier-best">Recommended</p>}
          <h2 id={`tier-${p.id}`}>{p.name}</h2>
          <p>{p.line}</p>
          <p className="tier-price"><b>{dollars(p.cents)}</b> / month</p>
          {act(p.id, p.name)}
          <div>
            {i > 0 && <h3>Everything in {all[i - 1].name}{now.length > 0 ? ', and:' : '. Still being built:'}</h3>}
            {now.length > 0 && <ul>{now.map(f => <li key={f.text}><Check size={18} strokeWidth={2.6} aria-hidden />{f.text}</li>)}</ul>}
            {later.length > 0 && <>{now.length > 0 && <h3>Still being built:</h3>}<ul className="tier-later">{later.map(f => <li key={f.text}><CircleDashed size={18} aria-hidden />{f.text}</li>)}</ul></>}
          </div>
        </section>
      })}
    </div>
    <p className="plans-small">Prices are in US dollars and charged every month until you cancel. You pay on Stripe’s page, so Drift never sees your card.{open?.mode === 'test' && <> {new Intl.ListFormat('en').format(PLANS.filter(p => !p.agreed).map(p => p.name))} prices are suggestions.</>}</p>
    <section className="plans-every" aria-labelledby="plans-every"><h2 id="plans-every">Every plan includes</h2>
      <div className="every-big"><div className="every-site"><img src={`${import.meta.env.BASE_URL}look/build.webp`} width={1280} height={800} alt="" loading="lazy" /></div><h3>Drift builds your website</h3><p>Describe your business and get a page you can edit. No code needed.</p></div>
      <div className="every-big"><div className="every-team" aria-hidden="true">{TEAM.map(b => <BotAvatar key={b} bot={{ bot_id: b } as Bot} size={104} />)}</div><h3>Eight advisors, one job each</h3><p>Ask about money, prices, marketing, risk, suppliers, customers and more.</p></div>
      {EVERY.map(([Icon, what, how]) => <div key={what}><Icon size={24} aria-hidden /><h3>{what}</h3><p>{how}</p></div>)}
    </section>
    <section className="plans-ask" aria-labelledby="plans-ask"><h2 id="plans-ask">Questions</h2>{QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}<i><ChevronDown size={18} aria-hidden /></i></summary><p>{a}</p></details>)}</section>
    <p className="plans-legal"><a href="/privacy">Privacy</a><a href="/terms">Terms</a></p>
  </div>
}
