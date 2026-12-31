/*
 * The 3D objects on the sites Drift makes. Runs inside the finished page, with no library and no download.
 * Every drawing marked data-m is replaced by the same thing as a real model: rounded shapes, one light,
 * a shadow on the floor. If anything here can't run, the drawing simply stays.
 *
 * A model is a line of text (see src/intelligence/site/solids.ts). Build with: npm run build:solids
 * It also runs the film, where a camera goes round the things on sale (film.js).
 */
import { core, PI, sin, cos, min, max, abs, round } from './core.js'
import { film, play } from './film.js'
(() => {
  const arts = [...document.querySelectorAll('svg[data-m]')]
  if (!arts.length) return
  const sheet = document.createElement('canvas')
  const gl = sheet.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true })
  if (!gl) return
  const kit = core(gl)
  if (!kit) return
  const { load, body, floor, depth, plate, frame, MAP, look, rgb, yawed } = kit
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches

  let rough = 1
  const draw = (o, fine) => {
    // While something moves on a slow device it is drawn smaller and stretched, then once more in full when it stops.
    const k = fine ? 1 : rough, W = round(o.can.width * k), H = round(o.can.height * k), q = o.model
    if (!W || !H) return
    if (sheet.width < W || sheet.height < H) { sheet.width = max(sheet.width, W); sheet.height = max(sheet.height, H) }
    // Stand back far enough that the whole thing fits however it is turned.
    const lift = .27 + o.pitch.v, size = max((q.top - q.foot) * .56 + 3, q.side * 1.12 * H / W) * (1 + max(0, o.open.v) * .34) * o.near.v, far = size / .2, to = [0, (q.top + q.foot) / 2 - size * .035, 0]
    const eye = [0, to[1] + sin(lift) * far, cos(lift) * far], C = look(eye, to, .2 * W / H, .2, far * .3, far * 3, 1), reach = max(q.wide, q.tall) * 1.25 * (1 + max(0, o.open.v) * .4)
    const L = look([-.5 * 300, q.mid + .86 * 300, .62 * 300], [0, q.mid, 0], reach, reach, 1, 700), a = o.yaw.v, R = yawed(a)
    const pieces = p => { gl.uniformMatrix3fv(p.at('R'), false, R); gl.uniform3f(p.at('t'), 0, 0, 0); for (const k of q.parts) { gl.uniform3fv(p.at('o'), k.off.map(x => x * o.open.v)); if (p === body) gl.uniform3fv(p.at('b'), o.ink[k.tone]); gl.bindVertexArray(k.vao); gl.drawElements(gl.TRIANGLES, k.size, gl.UNSIGNED_SHORT, 0) } }
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.viewport(0, 0, MAP, MAP); gl.clear(gl.DEPTH_BUFFER_BIT); depth.use(); gl.uniformMatrix4fv(depth.at('L'), false, L); pieces(depth)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, sheet.height - H, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    for (const p of [body, floor]) { p.use(); gl.uniformMatrix4fv(p.at('C'), false, C); gl.uniformMatrix4fv(p.at('L'), false, L) }
    body.use(); gl.uniform3fv(body.at('e'), eye); gl.uniform3f(body.at('g'), q.low, 0, 0); pieces(body)
    floor.use(); gl.uniform3f(floor.at('t'), 0, 0, 0); gl.enable(gl.BLEND); const wide = max(q.wide, 40) * 2.2
    gl.uniform3fv(floor.at('b'), o.ink[5]); gl.uniform3f(floor.at('g'), 0, wide * .5, o.dark ? 1.5 : 1); gl.uniformMatrix3fv(floor.at('R'), false, [wide, 0, 0, 0, 1, 0, 0, 0, wide]); gl.uniform3f(floor.at('o'), 0, q.low - 1 - max(0, o.open.v) * 22, 0)
    gl.bindVertexArray(plate); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND)
    o.pen.clearRect(0, 0, o.can.width, o.can.height); o.pen.drawImage(sheet, 0, 0, W, H, 0, 0, o.can.width, o.can.height); o.soft = k < 1; o.stale = false
  }

  const spring = v => ({ v, to: v, s: 0 })
  const move = (q, dt, k, c) => { q.s += ((q.to - q.v) * k - q.s * c) * dt; q.v += q.s * dt; if (abs(q.to - q.v) < .0008 && abs(q.s) < .004) { q.v = q.to; q.s = 0; return false } return true }
  const REST = -.5
  const all = arts.map(svg => {
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'path'); svg.append(probe)
    const ink = ['i-1', 'i-2', 'i-3', 'i-ink', 'i-paper'].map(k => { probe.setAttribute('class', k); return rgb(getComputedStyle(probe).fill) })
    probe.remove()
    const paper = rgb(getComputedStyle(document.body).backgroundColor), dark = paper[1] < .2
    ink.push(dark ? [0, 0, 0] : ink[1].map((x, i) => (x * .35 + ink[0][i] * .15) ** .4545 * .55))
    const can = document.createElement('canvas'); can.className = svg.getAttribute('class') + ' solid'; for (const k of ['role', 'aria-label', 'aria-hidden']) if (svg.hasAttribute(k)) can.setAttribute(k, svg.getAttribute(k)); can.width = 240; can.height = 180
    const model = load(svg.dataset.m)
    svg.parentNode.classList.add('is-solid'); svg.closest('.turn')?.classList.add('is-solid'); svg.replaceWith(can)
    // The opening one is handed over in pieces and puts itself together, once.
    const hero = !calm && !!can.closest('.hero')
    return { can, model, ink, dark, pen: can.getContext('2d'), one: /\bf\d/.test(can.className), yaw: spring(hero ? REST - 1.7 : REST), pitch: spring(hero ? -.2 : 0), near: spring(hero ? .5 : 1), open: spring(hero ? 1 : 0), hero, lead: hero, tap: +hero, turns: 0, drag: 0, pull: 0, seen: false, stale: true }
  })

  // ---- moving: nothing runs unless something is on its way somewhere
  const sharp = min(devicePixelRatio || 1, 2)
  let ticking = 0, then = 0, slow = 0, mx = 0, my = 0
  const fit = o => { const w = round(o.can.clientWidth * sharp), h = round(o.can.clientHeight * sharp); if (w && (abs(w - o.can.width) > 1 || abs(h - o.can.height) > 1)) { o.can.width = w; o.can.height = h; o.stale = true } }
  const aim = o => {
    const b = o.can.getBoundingClientRect(), up = (b.top + b.height / 2) / innerHeight - .5
    o.yaw.to = REST + o.turns * PI * 2 + (calm ? 0 : max(-.6, min(.6, up)) * -.55 + (mx ? (mx - b.left - b.width / 2) / innerWidth * .8 : 0)) + o.pull
    if (!calm) {
      // The camera moves in on the opening one as the page leaves it. The others arrive in pieces and close as they rise.
      o.near.to = o.lead ? o.tap && o.hero !== 1 ? .5 : 1 - max(0, min(1, -up - .05)) * .3 : 1
      o.open.to = max(o.tap, o.lead ? 0 : max(0, min(1, (up - .2) / .3)) * .85)
    }
    o.pitch.to = calm || !my ? 0 : (my - b.top - b.height / 2) / innerHeight * .22
  }
  const step = now => {
    const dt = min(.12, (now - then) / 1000 || .016), parts = Math.ceil(dt / .012); then = now
    let busy = false, spare = 1
    for (const o of all) {
      // Of several products in one place only one shows. It and anything out of sight wait their turn, one a frame.
      const shown = o.seen && (!o.one || o.can.classList.contains('on'))
      if (!shown && o.stale) { if (spare) { spare = 0; draw(o, 1) } else busy = true }
      if (!o.seen) continue
      aim(o)
      let on = false
      for (let i = 0; i < parts; i++) on = move(o.yaw, dt / parts, o.drag ? 420 : 46, o.drag ? 40 : 11.5) | move(o.pitch, dt / parts, 60, 14) | move(o.open, dt / parts, 70, 12.5) | move(o.near, dt / parts, 16, 8)
      if (shown && (on || o.stale || o.soft)) draw(o, !on)
      busy = busy || on
    }
    slow = busy && dt > .03 ? slow + 1 : max(0, slow - .2)
    if (slow > 5 && rough > .5) { rough *= .7; slow = 0 }
    ticking = busy ? requestAnimationFrame(step) : 0
  }
  const wake = () => { if (!ticking) { then = performance.now(); ticking = requestAnimationFrame(step) } }
  const sizes = new ResizeObserver(list => { for (const e of list) fit(all.find(o => o.can === e.target)); wake() })
  const sight = new IntersectionObserver(list => {
    for (const e of list) {
      const o = all.find(x => x.can === e.target)
      o.seen = e.isIntersecting
      if (o.seen && o.hero === true) { o.hero = 0; setTimeout(() => { o.tap = 0; o.hero = 1; wake() }, 420) }
    }
    wake()
  }, { rootMargin: '8%' })
  for (const o of all) {
    fit(o)
    const b = o.can.getBoundingClientRect()
    if (b.top < innerHeight && b.bottom > 0 && (!o.one || o.can.classList.contains('on'))) { const t = performance.now(); draw(o, 1); draw(o, 1); if (performance.now() - t > 90) rough = .5 }
    sizes.observe(o.can); sight.observe(o.can)
  }
  addEventListener('beforeprint', () => all.forEach(o => o.stale && draw(o, 1)))
  if (calm) return
  // The film. Its section stays hidden unless it can play, and says nothing the page doesn't say elsewhere.
  const reel = document.querySelector('.film')
  if (reel) {
    const caps = [...reel.querySelectorAll('.film-cap')], can = reel.querySelector('canvas'), pen = can.getContext('2d')
    const backs = caps.map(c => rgb(getComputedStyle(c).borderTopColor).map(x => x ** .4545)), end = backs.pop()
    let text
    const reeled = film(gl, kit, backs.map((back, i) => ({ model: text = caps[i].dataset.film || text, ink: all[0].ink, back })), end)
    if (reeled) {
      reel.classList.add('live')
      const stop = play(reel, can.parentNode, caps, reeled.stops, (p, w, h) => {
        if (sheet.width < w || sheet.height < h) { sheet.width = max(sheet.width, w); sheet.height = max(sheet.height, h) }
        reeled.draw(p, w, h)
        if (can.width !== w || can.height !== h) { can.width = w; can.height = h }
        pen.drawImage(sheet, 0, 0, w, h, 0, 0, w, h)
      })
      sheet.addEventListener('webglcontextlost', () => { stop(); reel.classList.remove('live') })
    }
  }
  addEventListener('scroll', wake, { passive: true })
  if (matchMedia('(hover:hover) and (pointer:fine)').matches) addEventListener('pointermove', e => { mx = e.clientX; my = e.clientY; wake() }, { passive: true })
  for (const o of all) {
    let from = 0, base = 0, far = 0
    o.can.addEventListener('pointerdown', e => { if (e.button) return; o.drag = 1; from = e.clientX; base = o.pull; far = 0; try { o.can.setPointerCapture(e.pointerId) } catch {} })
    o.can.addEventListener('pointermove', e => { if (!o.drag) return; const d = e.clientX - from; far = max(far, abs(d)); o.pull = base + d / max(120, o.can.clientWidth) * PI * 1.5; wake() })
    const drop = tap => {
      if (!o.drag) return
      o.drag = 0
      // Let go, it carries on to the nearest whole turn. Pressed without dragging, it comes apart and goes back.
      if (far > 6) { o.turns += round((o.pull + o.yaw.s * .12) / (PI * 2)); o.pull = 0 }
      else if (tap) { o.tap = 1; setTimeout(() => { o.tap = 0; wake() }, 900) }
      wake()
    }
    o.can.addEventListener('pointerup', () => drop(1)); o.can.addEventListener('pointercancel', () => drop(0))
  }
  // Picking another product turns the object right round; the page swaps it while it is side on.
  for (const root of document.querySelectorAll('[data-spin]')) for (const b of root.querySelectorAll('.pick')) b.addEventListener('click', () => { if (b.getAttribute('aria-pressed') !== 'true') { for (const o of all) if (root.contains(o.can)) o.turns++; wake() } })
})()
