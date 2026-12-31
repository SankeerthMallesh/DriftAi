/*
 * One scene, one camera. The objects stand in a ring; the camera goes round them once, stops at each,
 * and pulls back at the end so they are all in view. The page's scroll is the film's clock, so it plays,
 * waits and runs backwards with the visitor's finger.
 */
import { core, PI, sin, cos, min, max, abs, hypot, round, down } from './core.js'

const REST = -.5, LENS = .34
const clamp = x => max(0, min(1, x))
/** Starts and lands without a jolt. */
export const ease = x => { const t = clamp(x); return t * t * t * (t * (t * 6 - 15) + 10) }
const mix = (a, b, t) => a + (b - a) * t
/** How each stop is framed: how near and how high. */
const FRAMES = [[.82, .1], [1.04, .4], [.76, .16], [1, .3], [.86, .12]]
/** With one object there is no ring to go round, so the camera takes it from these sides. */
const SIDES = [-.35, .35, -.95, .1]

/** Which stop the film is at. Between two it moves; around each one it only drifts. */
export const place = (p, stops) => {
  const s = clamp(p) * (stops - 1), i = min(stops - 2, down(s)), t = ease((s - i - .2) / .62)
  return { s, i, t, at: i + t }
}

/**
 * `shots` are { model, ink (five linear colours and a shadow), back (three numbers, 0 to 1) }, one per stop; the
 * last stop is the wide one, with `end` behind it. Shots of the same model share one object.
 */
export const film = (gl, kit, shots, end) => {
  const { load, body, floor, depth, program, plate, frame, MAP, look, yawed } = kit
  const props = []
  for (const s of shots) { let o = props.findIndex(q => q.text === s.model); if (o < 0) o = props.push({ text: s.model, ink: s.ink, m: load(s.model) }) - 1; s.o = o }
  const many = props.length, ring = many < 2 ? 0 : max(105, many * 38), stops = shots.length + 1
  props.forEach((o, i) => { o.turn = many < 2 ? 0 : i / many * PI * 2; o.home = o.turn > PI ? PI * 2 : 0 })
  const reach = max(...props.map(o => max(o.m.wide, o.m.tall * .7))) + ring

  // The picture is taken with a real lens: what the camera isn't looking at goes soft.
  const lens = program('in vec3 p;out vec2 u;void main(){u=p.xz*.5+.5;gl_Position=vec4(p.xz,0,1);}', `uniform sampler2D A;uniform highp sampler2D Z;uniform vec4 f;uniform vec3 b;uniform vec2 q,h;in vec2 u;out vec4 c;
    float far(vec2 v){float d=texture(Z,v).r;return f.x*f.y/(f.y-d*(f.y-f.x));}
    float soft(float z){return min(1.,abs(z-f.z)/z*2.2)*f.w;}
    void main(){float z=far(u),mine=soft(z),r=.8,g=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))*6.28,n=1.;vec4 s=texture(A,u);
      for(int i=0;i<34;i++){g+=2.39996;r=f.w*sqrt((float(i)+.5)/34.);vec2 v=u+vec2(cos(g),sin(g))*r*q;float y=far(v),k=soft(y);if(y>z)k=min(k,mine*2.);s+=mix(s/n,texture(A,v),smoothstep(r-1.,r+1.,k));n++;}
      s/=n;vec2 e=u-vec2(.4,.62),o=(u-h)*vec2(1,1.7);float night=1.-smoothstep(.09,.2,dot(b,vec3(.2,.7,.1)));vec3 back=b*(1.06-.28*dot(e,e)+night*4.6*exp(-dot(o,o)*6.));float edge=1.-.1*smoothstep(.45,1.,length(u-.5)*1.15);c=vec4((s.rgb+back*(1.-s.a))*edge,1);}`)
  if (!lens) return null
  const keep = (w, h) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); w(); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, h], [gl.TEXTURE_MAG_FILTER, h], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t }
  let W = 0, H = 0, set
  const size = (w, h) => {
    if (w === W && h === H) return
    W = w; H = h
    if (set) { set.b.forEach(x => gl.deleteRenderbuffer(x)); set.t.forEach(x => gl.deleteTexture(x)); set.f.forEach(x => gl.deleteFramebuffer(x)) }
    const f = [gl.createFramebuffer(), gl.createFramebuffer()], b = [gl.createRenderbuffer(), gl.createRenderbuffer()], many = min(4, gl.getParameter(gl.MAX_SAMPLES))
    gl.bindFramebuffer(gl.FRAMEBUFFER, f[0]);
    [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].forEach(([kind, at], i) => { gl.bindRenderbuffer(gl.RENDERBUFFER, b[i]); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, many, kind, W, H); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, b[i]) })
    gl.activeTexture(gl.TEXTURE1)
    const t = [keep(() => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H), gl.LINEAR), keep(() => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, W, H), gl.NEAREST)]
    gl.activeTexture(gl.TEXTURE0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, f[1]); t.forEach((x, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, i ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0))
    set = { f, b, t }
  }

  /** Where the camera stands for a stop, for this shape of screen. */
  const stand = (n, wide) => {
    const shot = shots[n]
    if (!shot) {
      const all = many < 2 ? reach * 1.25 : (ring + reach) * .5
      return { az: many < 2 ? 0 : PI * 2, far: ring * .6 + max(all / (LENS * wide * (wide > 1 ? .55 : .8)), all / LENS * .66), up: .3, mid: many < 2 ? props[0].m.tall / 2 : 30, z: 0, x: wide > 1 ? .36 : 0, y: wide > 1 ? .12 : .2, f: .3, o: -1 }
    }
    const { m, turn } = props[shot.o], [near, up] = FRAMES[n % FRAMES.length], tall = (m.top - m.foot) / 2
    return { az: many < 2 ? SIDES[n % 4] : turn, far: near * max(tall / (LENS * (wide > 1 ? .62 : .5)), m.side / (LENS * wide * (wide > 1 ? .46 : .84))), up, mid: m.tall / 2, z: ring, x: wide > 1 ? .4 : 0, y: wide > 1 ? .12 : .18, f: 1, o: shot.o }
  }

  /** Draws the film at `p` (0 to 1) into the bottom left w by h of the canvas. */
  const draw = (p, w, h) => {
    size(w, h)
    const { s, i, t } = place(p, stops), wide = w / h, a = stand(i, wide), b = stand(i + 1, wide), v = k => mix(a[k], b[k], t), arc = sin(PI * t)
    // It never quite stands still: at a stop it keeps creeping round and in.
    const drift = s - i - t, az = v('az') + drift * .55, back = [0, 1, 2].map(k => mix(shots[i].back[k], (shots[i + 1]?.back ?? end)[k], t))
    const away = v('far') * (1 + arc * .3) * (1 - drift * .22), up = v('up') + arc * .16, to = [0, v('mid'), v('z')], eye = [0, to[1] + sin(up) * away, to[2] + cos(up) * away]
    const n = max(6, away * .12), f = away + ring * 2 + 900, C = look(eye, to, LENS * wide, LENS, n, f, 1, arc * .07 * (i % 2 ? -1 : 1))
    for (let k = 0; k < 4; k++) { C[k * 4] += v('x') * C[k * 4 + 3]; C[k * 4 + 1] += v('y') * C[k * 4 + 3] }
    const L = look([-.5 * 420, .86 * 420, .62 * 420], [0, 20, 0], reach * 1.15, reach * 1.15, 1, 1100)
    const things = props.map((o, k) => {
      // Each one is in pieces as the camera comes round to it, and whole when it arrives.
      const near = shots.findIndex(q => q.o === k), left = near - s, open = many < 2 ? (i === 1 ? ease(1 - abs(s - 1.5) * 2.2) * .8 : 0) : left > .12 && left < 1.2 ? ease((left - .12) / .5) * ease((1.2 - left) / .35) * .75 : 0
      const spot = o.turn - az, face = mix(o.turn, i === stops - 2 ? o.home : o.turn, i === stops - 2 ? t : 0)
      return { o, open, R: yawed(face - az + REST), T: [sin(spot) * ring, -o.m.low + open * 14, cos(spot) * ring] }
    })
    const pieces = q => { for (const { o, open, R, T } of things) { gl.uniformMatrix3fv(q.at('R'), false, R); gl.uniform3fv(q.at('t'), T); for (const k of o.m.parts) { gl.uniform3fv(q.at('o'), k.off.map(x => x * open)); if (q === body) gl.uniform3fv(q.at('b'), o.ink[k.tone]); gl.bindVertexArray(k.vao); gl.drawElements(gl.TRIANGLES, k.size, gl.UNSIGNED_SHORT, 0) } } }
    gl.enable(gl.DEPTH_TEST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.viewport(0, 0, MAP, MAP); gl.clear(gl.DEPTH_BUFFER_BIT); depth.use(); gl.uniformMatrix4fv(depth.at('L'), false, L); pieces(depth)
    gl.bindFramebuffer(gl.FRAMEBUFFER, set.f[0]); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    for (const q of [body, floor]) { q.use(); gl.uniformMatrix4fv(q.at('C'), false, C); gl.uniformMatrix4fv(q.at('L'), false, L) }
    body.use(); gl.uniform3fv(body.at('e'), eye); gl.uniform3f(body.at('g'), 0, 0, 0); pieces(body)
    const big = reach * 1.6, dark = back[1] < .3
    floor.use(); gl.enable(gl.BLEND); gl.uniform3fv(floor.at('b'), back.map(x => x * (dark ? .1 : .3))); gl.uniform3f(floor.at('g'), 0, big * .62, dark ? 1.6 : 1.15); gl.uniformMatrix3fv(floor.at('R'), false, [big, 0, 0, 0, 1, 0, 0, 0, big]); gl.uniform3f(floor.at('o'), 0, 0, 0); gl.uniform3f(floor.at('t'), 0, -.6, 0)
    gl.bindVertexArray(plate); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, set.f[0]); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, set.f[1]); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST)
    // Focus stays on the thing we are looking at and is pulled across to the next one.
    const sharp = x => { const q = x.o < 0 ? null : things[x.o].T; return q ? hypot(q[0], eye[1] - 30, eye[2] - q[2]) : hypot(eye[1], eye[2]) }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, gl.drawingBufferHeight - h, w, h); gl.disable(gl.DEPTH_TEST)
    lens.use(); set.t.forEach((x, k) => { gl.activeTexture(gl.TEXTURE1 + k); gl.bindTexture(gl.TEXTURE_2D, x); gl.uniform1i(lens.at(k ? 'Z' : 'A'), 1 + k) }); gl.activeTexture(gl.TEXTURE0)
    gl.uniform4f(lens.at('f'), n, f, mix(sharp(a), sharp(b), t), h * .024 * v('f')); gl.uniform3fv(lens.at('b'), back); gl.uniform2f(lens.at('q'), 1 / w, 1 / h); gl.uniform2f(lens.at('h'), .5 + v('x') / 2, .5 + v('y') / 2)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.enable(gl.DEPTH_TEST)
  }
  // Try it small. A device that needs this long has no graphics chip to speak of, and the film would slow its whole page down.
  const time = () => { const t = Date.now(); draw(.3, 480, 300); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return Date.now() - t }
  time()
  return min(time(), time()) > 40 ? null : { draw, stops }
}

/**
 * Plays a film in a tall section with a part that stays put (`pin`). `caps` are the words for each stop.
 * `show(p, w, h)` draws. Returns a way to stop.
 */
export const play = (root, pin, caps, stops, show) => {
  const sharp = min(devicePixelRatio || 1, 1.6)
  let id = 0, then = 0, now = NaN, rough = 1, slow = 0, last = ''
  const step = time => {
    id = 0
    const dt = min(.1, (time - then) / 1000 || .016); then = time
    const box = root.getBoundingClientRect(), high = pin.clientHeight, to = clamp(-box.top / (box.height - high))
    if (box.top > innerHeight * 1.1 || box.bottom < -innerHeight * .1) { now = to; return }
    // Follow the scroll like a hand on a heavy camera: it never jumps with a mouse wheel's steps.
    if (now !== now) now = to
    now += (to - now) * (1 - Math.exp(-dt * 7)); const still = abs(to - now) < .0004; if (still) now = to
    // It opens from a window to the full width as it arrives, and closes again as it leaves.
    const shut = max(clamp(box.top / innerHeight), clamp(1 - box.bottom / innerHeight) * .8), wide = pin.clientWidth
    pin.style.clipPath = shut > .001 ? `inset(${(shut * 7).toFixed(2)}% ${(shut * 6).toFixed(2)}% round ${round(min(1, shut * 4) * 32)}px)` : 'none'
    const { at } = place(now, stops)
    caps.forEach((c, k) => { const d = at - k, on = clamp(1 - abs(d) * 2.6); c.style.opacity = on.toFixed(3); c.style.translate = `0 ${(-d * 90).toFixed(1)}px`; c.style.visibility = on ? 'visible' : 'hidden' })
    const k = still ? 1 : rough, w = round(wide * sharp * k), h = round(high * sharp * k), key = `${now} ${w} ${h}`
    if (key !== last && w && h) { last = key; show(now, w, h) }
    if (still) return
    slow = dt > .034 ? slow + 1 : max(0, slow - .25)
    if (slow > 5 && rough > .4) { rough *= .75; slow = 0 }
    wake()
  }
  const wake = () => { if (!id) id = requestAnimationFrame(step) }
  const sizes = new ResizeObserver(wake); sizes.observe(pin)
  addEventListener('scroll', wake, { passive: true }); wake()
  return () => { cancelAnimationFrame(id); sizes.disconnect(); removeEventListener('scroll', wake); pin.style.clipPath = ''; for (const c of caps) c.removeAttribute('style') }
}
