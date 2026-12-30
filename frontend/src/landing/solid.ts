/**
 * Drift's thick 3D look, for the logo, the objects in "where everything goes" and the closing word.
 * Everything is a flat SVG path moved with a 2D matrix, so there is no 3D library and nothing else
 * on the page restyles. Small objects and lines are one path stacked a few times (`solid`); big
 * letters get true sides (`slab`), because at that size the stack would show.
 */
export interface Piece {
  d: string
  /** Stroke width. Lines need one; on a filled piece it rounds the corners. */
  w?: number
  fill?: boolean
  /** Where the piece sits, back to front, and how thick it is. */
  z: number
  thick: number
  /** Which of the set's colours it wears. */
  c: number
}
export type Shade = readonly [face: string, edge: string]

/** Drift's bright colours, each with the darker one its edge takes. */
export const HUES = {
  orange: ['#ff9d5c', '#b4531a'], blue: ['#7fb2ff', '#2b62b8'], lime: ['#c4ec6f', '#6f9a1d'],
  pink: ['#ff9cc0', '#b8446f'], yellow: ['#ffd65c', '#b0830a'], cyan: ['#7de0fb', '#1f8aa8'],
  violet: ['#cba2ff', '#7443b5'], green: ['#7ee0ae', '#26895a'], amber: ['#ffb27a', '#b85f1f'],
} satisfies Record<string, Shade>

/** Smooth 0 to 1 while p goes from a to b. */
export const span = (p: number, a: number, b: number) => { const t = Math.max(0, Math.min(1, (p - a) / (b - a))); return t * t * (3 - 2 * t) }

const tones = new Map<string, string>()
/** A colour with some light on it: 0 is the colour itself, 10 is as bright as it gets, below 0 is in shade. */
function lit(color: string, level: number) {
  if (!level) return color
  const key = color + level, kept = tones.get(key)
  if (kept) return kept
  const n = parseInt(color.length === 4 ? color.slice(1).replace(/./g, '$&$&') : color.slice(1), 16), to = level > 0 ? 255 : 0, by = Math.abs(level) * .055
  const made = `rgb(${[n >> 16, n >> 8 & 255, n & 255].map(v => Math.round(v + (to - v) * by)).join(' ')})`
  tones.set(key, made)
  return made
}
/** The light stands to the left, so a face flashes just before it comes back round to you, and its back is in shade. */
const light = (yaw: number) => Math.cos(yaw) < 0 ? -3 : Math.round(10 * Math.max(0, Math.cos(yaw + .68)) ** 24)

/** Builds the pieces inside `group`, centred on (cx, cy) of their own drawing. */
export function solid(group: SVGGElement, pieces: Piece[], cx: number, cy: number, slices: number) {
  const parts = pieces.flatMap(piece => Array.from({ length: slices }, (_, n) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    el.setAttribute('d', piece.d)
    if (piece.w) el.setAttribute('stroke-width', String(piece.w))
    return { el, piece, depth: (n / (slices - 1) - .5) * piece.thick, flat: n === 0 || n === slices - 1 }
  }))
  group.replaceChildren(...parts.map(p => p.el))
  let flipped = false, worn: readonly Shade[] = [], glow = 0
  const faces = parts.filter(p => p.flat)
  const shine = () => { for (const { el, piece } of faces) { const color = lit(worn[piece.c][0], glow); if (piece.fill) el.setAttribute('fill', color); if (piece.w) el.setAttribute('stroke', color) } }
  // Edge-on, a layer has no width and the stack would show gaps. Never let one get thinner than the step to the next.
  const thin = Math.max(...pieces.map(p => p.thick / (slices - 1) / ((p.w ?? 0) + (p.fill ? 20 : 0))))
  return {
    paint(shades: readonly Shade[]) {
      worn = shades
      for (const { el, piece, flat } of parts) {
        if (flat) continue
        if (piece.fill) el.setAttribute('fill', shades[piece.c][1])
        if (piece.w) el.setAttribute('stroke', shades[piece.c][1])
      }
      shine()
    },
    /** Angles in degrees. `apart` multiplies the distance between pieces: 0 puts them all in one plane. Returns where a depth lands. */
    draw(yaw: number, tilt: number, apart: number) {
      const a = yaw * Math.PI / 180, b = tilt * Math.PI / 180, turn = Math.cos(a), sy = Math.sin(a), ct = Math.cos(b), st = Math.sin(b)
      // Past a quarter turn we look at the back, so what was in front is now behind.
      if ((turn < 0) !== flipped) { flipped = turn < 0; group.replaceChildren(...(flipped ? [...parts].reverse() : parts).map(p => p.el)) }
      const now = light(a)
      if (now !== glow) { glow = now; shine() }
      const wide = (flipped ? -1 : 1) * Math.max(Math.abs(turn), thin)
      const at = (z: number) => [z * sy, -z * turn * st]
      for (const { el, piece, depth } of parts) {
        const [dx, dy] = at(piece.z * apart + depth)
        el.setAttribute('transform', `matrix(${wide.toFixed(4)} ${(sy * st).toFixed(4)} 0 ${ct.toFixed(4)} ${(dx - cx * wide).toFixed(2)} ${(dy - cx * sy * st - cy * ct).toFixed(2)})`)
      }
      return at
    },
  }
}

/** An outline (M, L, H, V, Q and Z only) as closed rings of points. */
function rings(d: string) {
  const out: number[][][] = []
  let x = 0, y = 0
  for (const [, op, rest] of d.matchAll(/([MLHVQZ])([^MLHVQZ]*)/g)) {
    const n = (rest.match(/-?[\d.]+/g) ?? []).map(Number)
    if (op === 'M') out.push([])
    const ring = out[out.length - 1]
    for (let i = 0; i < n.length; i += op === 'Q' ? 4 : op === 'H' || op === 'V' ? 1 : 2) {
      if (op === 'Q') {
        for (let k = 1; k <= 4; k++) { const t = k / 4, u = 1 - t; ring.push([u * u * x + 2 * u * t * n[i] + t * t * n[i + 2], u * u * y + 2 * u * t * n[i + 1] + t * t * n[i + 3]]) }
        x = n[i + 2]; y = n[i + 3]
      } else { x = op === 'V' ? x : n[i]; y = op === 'V' ? n[i] : op === 'H' ? y : n[i + 1]; ring.push([x, y]) }
    }
  }
  return out
}

/** One thick shape standing on its own upright axis: its sides drawn as one path, then the face nearest you. */
export function slab(group: SVGGElement, d: string, thick: number) {
  const make = () => document.createElementNS('http://www.w3.org/2000/svg', 'path')
  const side = make(), face = make(), outline = rings(d)
  let color = '', glow = 0
  face.setAttribute('d', d); side.setAttribute('stroke-width', '.25'); group.replaceChildren(side, face)
  return {
    paint([front, edge]: Shade) { color = front; face.setAttribute('fill', lit(front, glow)); side.setAttribute('fill', edge); side.setAttribute('stroke', edge) },
    draw(yaw: number, tilt: number) {
      const a = yaw * Math.PI / 180, b = tilt * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a), ct = Math.cos(b), st = Math.sin(b)
      const near = thick / 2 * (cos < 0 ? -1 : 1), ox = near * sin, oy = -near * cos * st, dx = (-2 * ox).toFixed(2), dy = (-2 * oy).toFixed(2)
      const now = light(a)
      if (now !== glow) { glow = now; face.setAttribute('fill', lit(color, glow)) }
      let walls = ''
      for (const ring of outline) {
        let [px, py] = ring[ring.length - 1]
        for (const [x, y] of ring) {
          const x1 = px * cos + ox, y1 = px * sin * st + py * ct + oy, x2 = x * cos + ox, y2 = x * sin * st + y * ct + oy
          // Every wall is wound the same way, so where two overlap they add up instead of cutting a hole.
          const [ax, ay, bx, by] = (x2 - x1) * -oy + (y2 - y1) * ox > 0 ? [x1, y1, x2, y2] : [x2, y2, x1, y1]
          walls += `M${ax.toFixed(2)} ${ay.toFixed(2)}L${bx.toFixed(2)} ${by.toFixed(2)}l${dx} ${dy}L${(ax - 2 * ox).toFixed(2)} ${(ay - 2 * oy).toFixed(2)}z`
          px = x; py = y
        }
      }
      side.setAttribute('d', walls)
      face.setAttribute('transform', `matrix(${cos.toFixed(4)} ${(sin * st).toFixed(4)} 0 ${ct.toFixed(4)} ${ox.toFixed(2)} ${oy.toFixed(2)})`)
    },
  }
}

/** Runs `frame` when the page scrolls or resizes, and again on the next frame for as long as it returns true. */
export function onScroll(frame: (dt: number, high: number) => boolean) {
  let id = 0, then = 0
  const run = (now: number) => {
    id = 0
    const dt = Math.min(.05, (now - then) / 1000 || .016); then = now
    if (frame(dt, window.innerHeight)) wake()
  }
  const wake = () => { if (!id) id = requestAnimationFrame(run) }
  window.addEventListener('scroll', wake, { passive: true }); window.addEventListener('resize', wake)
  wake()
  return { wake, stop: () => { cancelAnimationFrame(id); window.removeEventListener('scroll', wake); window.removeEventListener('resize', wake) } }
}

/**
 * Follows a number instead of jumping to it. A mouse wheel moves the page in steps; anything tied straight
 * to the scroll moves in steps too. This eases in and out of each one, so the motion never stops and starts.
 */
export function glide(rate = 15) {
  let first = NaN, value = NaN
  return {
    /** Moves towards the target and returns where it is now. */
    to(target: number, dt: number) {
      if (Number.isNaN(value)) return first = value = target
      const k = 1 - Math.exp(-rate * dt)
      first += (target - first) * k; value += (first - value) * k
      if (Math.abs(target - first) + Math.abs(target - value) < .0006) first = value = target
      return value
    },
    /** For something off screen: be there already when it comes back. */
    jump(target: number) { first = value = target },
    settled: (target: number) => value === target,
  }
}

/** Spins on a spring: it winds up, whips round, and rocks a little as it lands. Each extra press adds a turn. */
export function whirl() {
  let angle = 0, speed = 0, goal = 0, done = 0
  return {
    spin() { goal += 360 },
    /** A knock from next door: it rocks and comes back. */
    nudge(by: number) { speed += by },
    get angle() { return angle },
    get speed() { return Math.abs(speed) },
    get spinning() { return goal > 0 },
    /** Turns finished or past edge-on, which is where the colour changes: there is no face to see. */
    get turns() { return done + Math.max(0, Math.floor((angle + 270) / 360)) },
    /** Returns true while it is still moving. */
    step(dt: number) {
      if (!goal && !speed && !angle) return false
      for (let left = dt; left > 0; left -= 1 / 240) { const h = Math.min(left, 1 / 240); speed += ((goal - angle) * 44 - speed * 9) * h; angle += speed * h }
      if (Math.abs(goal - angle) < .15 && Math.abs(speed) < 2) { done += goal / 360; angle = speed = goal = 0; return false }
      return true
    },
  }
}

/** Small solid chips, cut from the same dots and strokes as the logo, that burst out from behind something as it spins. */
export function sparks(group: SVGGElement, count: number, size: number) {
  const make = (name: string) => document.createElementNS('http://www.w3.org/2000/svg', name)
  const DRAWN = ['M0 0h.01', 'M-3.4 0h6.8', 'M-3.6 1.6C-1.6 -3 2.4 -2.6 3.4 1.4']
  const chips = Array.from({ length: count }, (_, i) => {
    const el = make('g'), edge = make('path'), face = make('path')
    for (const part of [edge, face]) { part.setAttribute('d', DRAWN[i % 3]); part.setAttribute('stroke-width', i % 3 ? '3.4' : '5.4') }
    edge.setAttribute('transform', 'translate(-1.1 .9)'); el.append(edge, face); el.style.display = 'none'; group.append(el)
    return { el, edge, face, x: 0, y: 0, vx: 0, vy: 0, turn: 0, spin: 0, age: 1, life: 1 }
  })
  let next = 0
  return {
    /** `reach` is how far the chips fly, in the drawing's own units. */
    fire(shades: readonly Shade[], x: number, y: number, reach: number, many = count) {
      const from = Math.random() * 7
      for (let i = 0; i < many; i++) {
        const c = chips[next++ % count], shade = shades[i % shades.length], way = from + (i + Math.random() * .7) / many * Math.PI * 2, push = reach * (3 + Math.random() * 2.2)
        c.face.setAttribute('stroke', shade[0]); c.edge.setAttribute('stroke', shade[1]); c.el.style.display = ''
        Object.assign(c, { x: x + Math.cos(way) * reach * .3, y: y + Math.sin(way) * reach * .3, vx: Math.cos(way) * push, vy: Math.sin(way) * push - reach, turn: way * 57, spin: (Math.random() - .5) * 700, age: 0, life: .75 + Math.random() * .45 })
      }
    },
    step(dt: number) {
      let busy = false
      for (const c of chips) {
        if (c.age >= c.life) continue
        c.age += dt
        if (c.age >= c.life) { c.el.style.display = 'none'; continue }
        busy = true
        const drag = Math.exp(-3.4 * dt)
        c.vx *= drag; c.vy = c.vy * drag + size * 95 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.turn += c.spin * dt
        const left = c.age / c.life, big = size * Math.min(1, left * 9) * (1 - Math.max(0, (left - .55) / .45) ** 2)
        c.el.setAttribute('transform', `translate(${c.x.toFixed(2)} ${c.y.toFixed(2)}) rotate(${c.turn.toFixed(1)}) scale(${big.toFixed(3)})`)
      }
      return busy
    },
  }
}
