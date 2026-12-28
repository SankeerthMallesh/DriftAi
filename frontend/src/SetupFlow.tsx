import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, BriefcaseBusiness, Coffee, Columns2, Dumbbell, Globe, Megaphone, RectangleHorizontal, Rocket, Scissors, Store, TrendingUp } from 'lucide-react'
import { useAuth } from './auth'
import BotAvatar, { useTeamLooks } from './BotAvatar'
import { BOTS } from './fallbackBots'
import { simulate } from './fallbackEngine'
import { EMPTY, exampleFor, GUIDE, planFrom, problem, range, readProgress, STEPS, unitFor, type Answers, type Goal, type NumberKey, type Reaction, type Step } from './setup'
import type { BusinessType } from './types'
import { usd } from './ui'
import './setup-flow.css'

const GOALS: [Goal, string, string, typeof Coffee][] = [
  ['earn', 'Earn more from my business', 'Prices, costs and staffing', TrendingUp],
  ['start', 'Start a new business', 'See if the idea can pay', Rocket],
  ['customers', 'Get more customers', 'Ads and repeat visits', Megaphone],
  ['website', 'Make a website', 'No business numbers needed', Globe],
]
const TYPES: [BusinessType, string, typeof Coffee][] = [
  ['cafe', 'Café or bakery', Coffee], ['retail_shop', 'Shop', Store], ['salon_service', 'Salon or service', Scissors],
  ['fitness_studio', 'Gym or studio', Dumbbell], ['other', 'Something else', BriefcaseBusiness],
]
const REACTIONS: [Reaction, string, string][] = [
  ['few', 'Almost everyone would stay', 'They come for you, not the price'], ['some', 'Some would leave', 'The usual case'], ['many', 'Many would leave', 'There are cheaper options nearby'],
]
/** What a step needs before Continue; every number can be skipped instead. */
const NEEDS: Partial<Record<Step, (keyof Answers)[]>> = {
  goal: ['goal'], type: ['type'], name: ['name'], price: ['avg_price', 'unit_cost'], sales: ['baseline_daily_demand'], reaction: ['reaction'],
  rent: ['monthly_rent'], team: ['hourly_wage', 'shift_hours', 'capacity_per_worker'], ads: ['ads'], plan: ['plan'],
}
const SKIPPABLE: Step[] = ['name', 'price', 'sales', 'reaction', 'rent', 'team', 'ads']

function Choice({ on, pick, icon: Icon, title, note }: { on: boolean; pick: () => void; icon?: typeof Coffee; title: string; note?: string }) {
  return <button type="button" className="setup-choice" aria-pressed={on} onClick={pick}>
    {Icon && <Icon size={24} strokeWidth={1.8} aria-hidden="true" />}<span><strong>{title}</strong>{note && <small>{note}</small>}</span>
  </button>
}

/** One question at a time after sign-in. The plan choice is one of the questions, near the end. */
export default function SetupFlow({ scope, openWebsite, finish }: { scope: string; openWebsite: () => void; finish: () => void }) {
  const { user, signOut } = useAuth()
  const { nameOf } = useTeamLooks()
  const key = 'drift-setup:' + scope
  const [{ step, answers }, set] = useState(() => { try { return readProgress(localStorage.getItem(key)) } catch { return { step: 'goal' as Step, answers: EMPTY } } })
  const [failed, setFailed] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)
  const at = STEPS.indexOf(step)
  const bot = BOTS.find(b => b.bot_id === GUIDE[step])!
  const example = exampleFor(answers.type)
  const unit = unitFor(answers.type)
  const plan = planFrom(answers)

  useEffect(() => { try { localStorage.setItem(key, JSON.stringify({ step, answers })) } catch { /* the setup still works, it just can't resume */ } }, [key, step, answers])
  useEffect(() => { if (moved.current) heading.current?.focus({ preventScroll: true }); window.scrollTo(0, 0) }, [step])

  const go = (to: number, change: Partial<Answers> = {}) => { moved.current = true; set(old => ({ step: STEPS[to], answers: { ...old.answers, ...change } })) }
  const answer = (change: Partial<Answers>) => set(old => ({ ...old, answers: { ...old.answers, ...change } }))
  const needs = NEEDS[step] ?? []
  const filled = needs.every(k => answers[k] !== null && answers[k] !== '')
  const numbers = (step === 'ads' && answers.ads ? (['daily_ad_spend'] as NumberKey[]) : needs.filter((k): k is NumberKey => typeof EMPTY[k] !== 'string' && k in example))
  const wrong = numbers.some(k => problem(k, answers[k]) !== null)
  const ready = filled && !wrong && (step !== 'ads' || answers.ads !== true || answers.daily_ad_spend !== null)

  function next() {
    if (step === 'done') return save()
    if (!ready) return
    if (step === 'goal' && answers.goal === 'website') return openWebsite()
    go(at + 1)
  }
  function save() {
    try {
      const { examples: _examples, ...doc } = plan
      localStorage.setItem('drift-plans:' + scope, JSON.stringify(doc))
      localStorage.removeItem(key)
    } catch { return setFailed(true) }
    finish()
  }
  const skip = () => go(at + 1, Object.fromEntries(needs.map(k => [k, EMPTY[k]])))

  const field = (k: NumberKey, label: string, money = false, after?: string) => {
    const issue = problem(k, answers[k])
    return <label className="setup-number" key={k}><span>{label}</span>
      <span className="setup-input" data-wrong={issue ? '' : undefined}>{money && <i aria-hidden="true">$</i>}
        <input type="number" inputMode="decimal" min={range(k)[0]} max={range(k)[1]} step={k === 'capacity_per_worker' ? 1 : 'any'} placeholder={String(example[k])} value={answers[k] ?? ''}
          aria-invalid={!!issue} aria-describedby={issue ? 'setup-issue-' + k : undefined} onChange={e => answer({ [k]: e.target.value === '' ? null : Number(e.target.value) })} />
        {after && <i aria-hidden="true">{after}</i>}</span>
      {issue && <small id={'setup-issue-' + k} role="alert">{issue}</small>}
    </label>
  }
  const first = user?.name?.split(' ')[0]
  const profit = step === 'done' ? simulate(plan.plans.A).net_daily_profit : 0

  const screens: Record<Step, { ask: string; more?: string; body: ReactNode }> = {
    goal: { ask: first ? `Welcome, ${first}. What brings you here?` : 'Welcome. What brings you here?', more: `I’m ${nameOf('cfo_bot')}. A few quick questions and your workspace is ready.`,
      body: <div className="setup-choices">{GOALS.map(([v, t, n, i]) => <Choice key={v} on={answers.goal === v} pick={() => answer({ goal: v })} icon={i} title={t} note={n} />)}</div> },
    type: { ask: answers.goal === 'start' ? 'What kind of business will it be?' : 'What kind of business is it?',
      body: <div className="setup-choices">{TYPES.map(([v, t, i]) => <Choice key={v} on={answers.type === v} pick={() => answer({ type: v })} icon={i} title={t} />)}</div> },
    name: { ask: 'What’s it called?', more: 'A working title is fine. You can change it later.',
      body: <label className="setup-number"><span className="sr-only">Business name</span><span className="setup-input"><input type="text" value={answers.name} maxLength={80} autoComplete="organization" placeholder="Business name" onChange={e => answer({ name: e.target.value })} /></span></label> },
    price: { ask: `What does one ${unit} bring in?`, more: 'Pick the thing you sell most.', body: <>{field('avg_price', 'You charge', true)}{field('unit_cost', 'It costs you', true)}</> },
    sales: { ask: `How many ${unit === 'class visit' ? 'class visits' : unit + 's'} on a normal day?`, more: 'A rough count is fine. Leave out anything ads bring in.', body: field('baseline_daily_demand', 'Per day') },
    reaction: { ask: 'If you raised prices by 10%, what would happen?',
      body: <div className="setup-choices one">{REACTIONS.map(([v, t, n]) => <Choice key={v} on={answers.reaction === v} pick={() => answer({ reaction: v })} title={t} note={n} />)}</div> },
    rent: { ask: 'What’s the rent each month?', more: 'Enter 0 if you work from home.', body: field('monthly_rent', 'Rent per month', true) },
    team: { ask: 'How does a working day look?', more: 'Count yourself if you work the shift.', body: <>{field('hourly_wage', 'Pay per hour', true)}{field('shift_hours', 'Hours in a shift')}{field('capacity_per_worker', 'Sales one person can handle in a day')}</> },
    ads: { ask: 'Do you pay for ads?',
      body: <><div className="setup-choices"><Choice on={answers.ads === false} pick={() => answer({ ads: false })} title="Not right now" /><Choice on={answers.ads === true} pick={() => answer({ ads: true })} title="Yes" /></div>{answers.ads && field('daily_ad_spend', 'About how much per day', true)}</> },
    plan: { ask: 'How do you want to plan?', more: 'You can switch at any time.',
      body: <div className="setup-choices"><Choice on={answers.plan === 'one'} pick={() => answer({ plan: 'one' })} icon={RectangleHorizontal} title="One plan" note="Start with today’s numbers" />
        <Choice on={answers.plan === 'two'} pick={() => answer({ plan: 'two' })} icon={Columns2} title="Compare two" note="Today’s price next to one 10% higher" /></div> },
    done: { ask: `${plan.name} is ready.`, more: 'Ask the team anything about your plan. Auto picks a specialist for each question.',
      body: <div className="setup-result"><span>Estimated {profit < 0 ? 'loss' : 'profit'} per day</span><strong>{usd(Math.abs(profit))}</strong>
        <p>{plan.examples.length ? `Still using example figures for: ${plan.examples.join(', ')}. Change them any time with Edit numbers.` : 'Worked out from your answers. It’s an estimate, not a forecast.'}</p></div> },
  }
  const screen = screens[step]
  return <main className="setup-flow">
    <header>
      <button type="button" aria-label="Back" disabled={at === 0} onClick={() => go(at - 1)}><ArrowLeft size={21} /></button>
      <div className="setup-bar" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={STEPS.length - 1} aria-valuenow={at}><span style={{ transform: `scaleX(${Math.max(0.04, at / (STEPS.length - 1))})` }} /></div>
      <button type="button" className="setup-out" onClick={signOut}>Sign out</button>
    </header>
    <form noValidate onSubmit={e => { e.preventDefault(); next() }}>
      <section key={step}>
        <div className="setup-ask"><BotAvatar bot={bot} size={112} /><div className="setup-bubble"><h1 ref={heading} tabIndex={-1}>{screen.ask}</h1>{screen.more && <p>{screen.more}</p>}</div></div>
        {screen.body}
        {numbers.length > 0 && <p className="setup-hint">Not sure? Skip it and Drift uses an example figure, clearly marked, until you change it.</p>}
        {failed && <p className="setup-hint" role="alert">Your browser blocked saving. Allow storage for this site, then try again.</p>}
      </section>
      <footer>
        {SKIPPABLE.includes(step) && <button type="button" className="setup-skip" onClick={skip}>Skip</button>}
        <button type="submit" className="setup-next" disabled={step !== 'done' && !ready}>{step === 'done' ? 'Open my workspace' : step === 'goal' && answers.goal === 'website' ? 'Make my website' : 'Continue'}</button>
      </footer>
    </form>
  </main>
}
