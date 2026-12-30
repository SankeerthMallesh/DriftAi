import { useLayoutEffect, useRef } from 'react'
import BotAvatar from '../BotAvatar'
import { HUES } from '../landing/solid'
import type { Bot } from '../types'

/** One colour for each plan, from Free up. The buttons wear the same ones. */
export const COINS = [HUES.lime, HUES.cyan, HUES.blue, HUES.violet, HUES.pink, HUES.yellow]
const W = 480, H = 246, STEP = 80, FLOOR = 214, RX = 34, RY = 11.5, THICK = 12, RISE = 15
const x = (i: number) => STEP / 2 + STEP * i, top = (i: number) => FLOOR - RISE * i - THICK
const FROG = { bot_id: 'finance_bot' } as Bot

/**
 * The plans as stacks of coins. Each stack is the one before it with a coin on top, because each plan keeps
 * everything from the one below. Penny the frog sits on the plan being read, and hops when that changes.
 */
export default function Coins({ names, at, onPick }: { names: string[]; at: number; onPick: (i: number) => void }) {
  const box = useRef<HTMLDivElement>(null), frog = useRef<HTMLSpanElement>(null), was = useRef(at)
  useLayoutEffect(() => {
    const el = frog.current!, room = box.current!, size = room.clientWidth / W, before = was.current
    was.current = at
    if (before === at || matchMedia('(prefers-reduced-motion:reduce)').matches) return
    // From wherever she is now, even halfway through a hop.
    const old = new DOMMatrix(getComputedStyle(el).transform)
    el.getAnimations().forEach(a => a.cancel())
    const dx = (x(before) - x(at)) * size + old.e, dy = (top(before) - top(at)) * size + old.f, high = (30 + 9 * Math.abs(before - at)) * size
    const frames = Array.from({ length: 17 }, (_, n) => { const t = n / 16; return { transform: `translate(${dx * (1 - t)}px,${dy * (1 - t) - high * 4 * t * (1 - t)}px)` } })
    el.animate(frames, { duration: 380 + 45 * Math.abs(before - at) })
    el.firstElementChild!.animate([{ scale: '1.12 .84' }, { scale: '.93 1.09', offset: .22 }, { scale: '1 1', offset: .8 }, { scale: '1.13 .85', offset: .9 }, { scale: '1 1' }], { duration: 520 + 45 * Math.abs(before - at), easing: 'ease-out' })
  }, [at])
  return <div className="coins">
    <div className="coins-art" ref={box}><svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {names.map((name, i) => <g key={name} className="coins-stack" data-on={i === at || undefined}>
        {COINS.slice(0, i + 1).map(([face, edge], k) => { const y = FLOOR - RISE * k, l = x(i) - RX, r = x(i) + RX
          return <g key={k}><path fill={edge} d={`M${l} ${y - THICK}V${y}A${RX} ${RY} 0 0 0 ${r} ${y}V${y - THICK}Z`} /><ellipse cx={x(i)} cy={y - THICK} rx={RX} ry={RY} fill={face} /><ellipse cx={x(i)} cy={y - THICK} rx={RX * .72} ry={RY * .72} fill="none" stroke={edge} strokeOpacity=".45" strokeWidth="1.6" /></g> })}
      </g>)}
    </svg>
    <span className="coins-frog" ref={frog} aria-hidden="true" style={{ left: `${x(at) / W * 100}%`, top: `${top(at) / H * 100}%` }}><BotAvatar bot={FROG} size={64} /></span></div>
    <div className="coins-names" role="group" aria-label="Jump to a plan">{names.map((name, i) => <button type="button" key={name} aria-current={i === at || undefined} onClick={() => onPick(i)}>{name}</button>)}</div>
  </div>
}
