import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check } from 'lucide-react'
import { useAuth } from '../auth'
import type { AppView } from '../types'
import { arrivedFrom, confirmPlan, loadBilling, openStripe, type Billing, type Mine } from './client.ts'
import { dollars, planOf, PLANS, type PlanId } from './plans.ts'
import './plans.css'

/** The colors of the advisors on the homepage: the field, and the ink on it. */
const FIELD: Record<PlanId, [string, string]> = { go: ['#d3f58f', '#1d2f05'], plus: ['#aacdff', '#071f4d'], pro: ['#e5c6ff', '#33094f'], premium: ['#ffc49c', '#451602'], ultra: ['#ffe07d', '#392500'] }
const day = (s: number) => new Date(s * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
const about = (m: Mine) => m.status === 'past_due' ? 'Your last payment didn’t go through. Update your card to keep the plan.' : m.cancels ? `Cancelled. It works until ${day(m.ends)}.` : `Renews on ${day(m.ends)}.`

export default function Plans({ onNavigate }: { onNavigate: (v: AppView) => void }) {
  const { user } = useAuth(), account = user?.verified ? user.sub : null
  const [billing, setBilling] = useState<Billing>({ state: 'loading' })
  const [picked, setPicked] = useState<PlanId>('plus')
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const working = useRef(false)

  useEffect(() => {
    let here = true
    const from = arrivedFrom(location.hash)
    void loadBilling(account).then(async b => {
      if (!here) return
      setBilling(b)
      if (b.state !== 'ready') return
      if (b.mine) setPicked(b.mine.plan)
      if (from === 'stopped') return setNote({ good: true, text: 'You left before paying. Nothing was charged.' })
      if (!from || !account) return
      if (from === 'paid') setNote({ good: true, text: 'Checking your payment with Stripe…' })
      const mine = await confirmPlan(account, from === 'paid')
      if (!here) return
      if (mine !== undefined) setBilling({ ...b, mine })
      if (mine) setPicked(mine.plan)
      if (from === 'paid') setNote(mine ? { good: true, text: `You’re on ${planOf(mine.plan)!.name}. Thank you.` } : { good: false, text: 'Stripe hasn’t confirmed the payment yet. Reload this page in a minute, and don’t pay again.' })
    })
    // Coming back with the browser's Back button can show this page as it was left, with its buttons still waiting.
    const back = (e: PageTransitionEvent) => { if (e.persisted) { working.current = false; setBusy(false) } }
    addEventListener('pageshow', back)
    return () => { here = false; removeEventListener('pageshow', back) }
  }, [account])

  async function go(plan: PlanId | null) {
    if (!account) return onNavigate('signin')
    if (working.current) return
    working.current = true
    setBusy(true); setNote(null)
    if (arrivedFrom(location.hash)) history.replaceState(null, '', '/#plans')
    const problem = await openStripe(account, plan)
    if (!problem) return
    working.current = false
    setBusy(false); setNote({ good: false, text: problem })
  }

  if (billing.state === 'loading') return <p role="status">Loading the plans…</p>
  const open = billing.state === 'ready' ? billing : null, mine = open?.mine ?? null
  const plan = planOf(picked)!, [field, on] = FIELD[picked], sold = !!open?.plans.includes(picked)
  const now = plan.adds.filter(f => !f.soon), later = plan.adds.filter(f => f.soon), before = PLANS[PLANS.indexOf(plan) - 1]
  return <div className="plans">
    {open?.mode === 'test' && <p className="plans-note">Test mode. No real money moves. Pay with card 4242 4242 4242 4242, any future date and any code.</p>}
    <p className="plans-said" role="status" data-bad={note?.good === false || undefined}>{note?.text}</p>
    {mine && <div className="plans-mine"><p><strong>You’re on {planOf(mine.plan)!.name}.</strong> {about(mine)}</p><button type="button" className="desk-main" disabled={busy} onClick={() => void go(null)}>Change or cancel <ArrowUpRight size={17} aria-hidden /></button></div>}
    <div className="plans-in">
      <fieldset className="plans-pick"><legend className="sr-only">Choose a plan</legend>
        {PLANS.map(p => <label key={p.id}><input type="radio" name="drift-plan" checked={p.id === picked} onChange={() => setPicked(p.id)} /><span>{p.name}</span><small>{dollars(p.cents)}</small></label>)}
      </fieldset>
      <section className="plans-field" style={{ background: field, color: on }} aria-label={`${plan.name} plan`}>
        <div key={plan.id}>
          <p className="plans-price"><b>{dollars(plan.cents)}</b> a month</p>
          <h2>{plan.line}</h2>
          {before && <p>Everything in {before.name}, and:</p>}
          {now.length > 0 && <ul>{now.map(f => <li key={f.text}><Check size={19} aria-hidden />{f.text}</li>)}</ul>}
          {later.length > 0 && <><h3>Still being built</h3><ul className="plans-later">{later.map(f => <li key={f.text}>{f.text}</li>)}</ul></>}
        </div>
        {mine?.plan === picked ? <p className="plans-yours"><Check size={19} aria-hidden />This is your plan</p>
          : <button type="button" className="plans-go" style={{ background: on, color: field }} disabled={busy || !sold} onClick={() => void go(mine ? null : picked)}>
            {!sold ? 'Not on sale yet' : busy ? 'Opening Stripe…' : !account ? `Sign in to get ${plan.name}` : mine ? `Switch to ${plan.name}` : `Get ${plan.name}`}</button>}
        {sold && <p className="plans-small">{dollars(plan.cents)} a month until you cancel. You pay on Stripe’s page, so Drift never sees your card.{open?.mode === 'test' && !plan.agreed ? ' This price is a suggestion.' : ''}</p>}
      </section>
    </div>
  </div>
}
