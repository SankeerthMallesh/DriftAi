/*
 * What the 3D objects are made of: shapes, light, shadow and a way to look at them. Used by engine.js (one
 * object at a time) and film.js (a whole scene with a moving camera). No library and no download.
 */
export const { PI, sin, cos, min, max, abs, hypot, exp, round, floor: down } = Math
const RAD = PI / 180

/** Everything needs one graphics context. Returns null if the shaders won't build there. */
export const core = gl => {
  // ---- shapes: each returns [positions, normals, triangles]
  const grid = (rows, cols, at) => {
    const p = [], n = [], t = []
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) { const [a, b] = at(i / rows, j / cols); p.push(...a); n.push(...b) }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = i * (cols + 1) + j, b = a + cols + 1; t.push(a, b, a + 1, b, b + 1, a + 1) }
    return [p, n, t]
  }
  const unit = v => { const l = hypot(...v) || 1; return v.map(x => x / l) }
  // A ball pulled apart at the middle is a rounded box; with nothing to pull it is a ball or an egg.
  const box = (hx, hy, hz, r) => {
    const h = [hx, hy, hz], k = h.map(x => min(x, r))
    // 13 steps up each half and round each quarter, and a middle point to close the top and the bottom.
    return grid(27, 52, (i, j) => {
      const I = round(i * 27), J = round(j * 52) % 52, q = J / 13 | 0, up = I > 13 ? 1 : -1
      if (!I || I === 27) return [[0, up * hy, 0], [0, up, 0]]
      const a = (I < 14 ? I - 13 : I - 14) / 12 * PI / 2, f = (J % 13 / 12 + q) * PI / 2
      const c = [cos(a) * sin(f), sin(a), cos(a) * cos(f)], s = [q < 2 ? 1 : -1, up, q % 3 ? -1 : 1]
      return [c.map((x, m) => x * k[m] + s[m] * (h[m] - k[m])), unit(c.map((x, m) => x / k[m]))]
    })
  }
  const soften = (pts, times, closed) => {
    for (; times--;) {
      const out = closed ? [] : [pts[0]], last = pts.length - (closed ? 0 : 1)
      for (let i = 0; i < last; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; out.push(a.map((x, k) => x * .75 + b[k] * .25), a.map((x, k) => x * .25 + b[k] * .75)) }
      if (!closed) out.push(pts[pts.length - 1])
      pts = out
    }
    return pts
  }
  // Turned on a wheel: cups, bowls, vases, wheels.
  const lathe = nums => {
    const line = soften(nums.reduce((o, x, i) => (i % 2 ? o[o.length - 1].push(x) : o.push([x]), o), []), 3)
    return grid(line.length - 1, 56, (i, j) => {
      const k = round(i * (line.length - 1)), [r, y] = line[k], a = line[max(0, k - 1)], b = line[min(line.length - 1, k + 1)], [nr, ny] = unit([b[1] - a[1], a[0] - b[0]]), f = j * PI * 2
      return [[r * sin(f), y, r * cos(f)], [nr * sin(f), ny, nr * cos(f)]]
    })
  }
  const trace = (d, step) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', d)
    const long = path.getTotalLength(), shut = /z\s*$/i.test(d), n = max(6, min(150, round(long / step))), pts = []
    for (let i = 0; i < n + (shut ? 0 : 1); i++) { const q = path.getPointAtLength(long * i / n); pts.push([q.x - 120, 90 - q.y, 0]) }
    return [pts, shut]
  }
  // A bent rod with round ends.
  const tube = (d, r) => {
    const [pts, shut] = trace(d, 2.5), n = pts.length, rows = shut ? n : n + 7
    const way = k => unit([0, 1, 2].map(m => pts[shut ? (k + 1) % n : min(n - 1, k + 1)][m] - pts[shut ? (k + n - 1) % n : max(0, k - 1)][m]))
    return grid(rows, 14, (i, j) => {
      let k = round(i * rows), end = 0
      if (shut) k %= n; else { k -= 4; if (k < 0) { end = k; k = 0 } else if (k > n - 1) { end = k - n + 1; k = n - 1 } }
      const w = way(k), side = [w[1], -w[0], 0], f = j * PI * 2, e = end / 4 * PI / 2, v = [0, 1, 2].map(m => (side[m] * cos(f) + (m === 2 ? sin(f) : 0)) * cos(e) + w[m] * sin(e))
      return [pts[k].map((x, m) => x + v[m] * r), v]
    })
  }
  // A flat outline given depth and a rounded rim.
  const slab = (d, half, rim) => {
    let [pts] = trace(d, 2.6)
    if (pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + a[0] * b[1] - b[0] * a[1] }, 0) < 0) pts = pts.reverse()
    const n = pts.length, near = (list, w) => list.map((q, i) => q.map((x, m) => (list[(i + n - 1) % n][m] + x * w + list[(i + 1) % n][m]) / (w + 2)))
    for (let k = 0; k < 3; k++) pts = near(pts, 2)
    let out = pts.map((_, i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n]; return unit([b[1] - a[1], a[0] - b[0]]) })
    for (let k = 0; k < 2; k++) out = near(out, 1).map(unit)
    // The rim gets thinner towards a sharp point, so the two sides never cross.
    let edge = pts.map((q, i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], u = unit([q[0] - a[0], q[1] - a[1]]), v = unit([b[0] - q[0], b[1] - q[1]]), bend = u[0] * v[1] - u[1] * v[0]; return bend > .02 ? min(rim, .75 * hypot(b[0] - a[0], b[1] - a[1]) / 2 / bend) : rim })
    for (let k = 0; k < 24; k++) edge = edge.map((x, i) => min(x, edge[(i + 1) % n] + .7, edge[(i + n - 1) % n] + .7))
    const mesh = grid(13, n, (i, j) => {
      const k = round(i * 13), top = k > 6 ? 1 : -1, e = (k > 6 ? k - 7 : 6 - k) / 6 * PI / 2, m = round(j * n) % n
      return [[pts[m][0] - out[m][0] * edge[m] * (1 - cos(e)), pts[m][1] - out[m][1] * edge[m] * (1 - cos(e)), top * (half - edge[m] + edge[m] * sin(e))], [out[m][0] * cos(e), out[m][1] * cos(e), top * sin(e)]]
    })
    // Fill the two faces by cutting off one ear at a time.
    const at = pts, left = at.map((_, i) => i), cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    for (let tries = 0; left.length > 2 && tries < left.length;) {
      const [ia, ib, ic] = left, a = at[ia], b = at[ib], c = at[ic]
      if (cross(a, b, c) >= 0 && !left.some((q, k) => k > 2 && cross(a, b, at[q]) > 0 && cross(b, c, at[q]) > 0 && cross(c, a, at[q]) > 0)) {
        const f = 13 * (n + 1); mesh[2].push(f + ia, f + ib, f + ic, ia, ic, ib); left.splice(1, 1); tries = 0
      } else { left.push(left.shift()); tries++ }
    }
    return mesh
  }

  // ---- a model's text into parts on the graphics card
  const store = new Map()
  const turnBy = (rx, ry, rz) => {
    const [a, b, c] = [rx, ry, rz].map(x => (x || 0) * RAD), X = v => [v[0], v[1] * cos(a) - v[2] * sin(a), v[1] * sin(a) + v[2] * cos(a)], Y = v => [v[0] * cos(b) + v[2] * sin(b), v[1], v[2] * cos(b) - v[0] * sin(b)], Z = v => [v[0] * cos(c) - v[1] * sin(c), v[0] * sin(c) + v[1] * cos(c), v[2]]
    return v => Z(Y(X(v)))
  }
  const load = text => {
    if (store.has(text)) return store.get(text)
    let low = 1e9, high = -1e9, wide = 0, side = 0, top = -1e9, foot = 1e9
    const parts = text.split('|').map(line => {
      const [head, tail] = line.split(':'), kind = head[0], tone = +head[1] - 1, v = head.slice(2).trim().split(/\s+/).map(Number)
      let mesh, spot = [0, 0, 0], spin = x => x
      if (kind === 'b') { mesh = box(v[3], v[4], v[5], v[6]); spot = v.slice(0, 3); spin = turnBy(...v.slice(7)) }
      else if (kind === 'l') { mesh = lathe(tail.trim().split(/\s+/).map(Number)); spot = v.slice(0, 3); spin = turnBy(...v.slice(3)) }
      else { mesh = kind === 't' ? tube(tail, v[1]) : slab(tail, v[1], v[2]); spot = [0, 0, v[0]]; const about = v.slice(kind === 't' ? 2 : 3); if (about.length) spin = turnBy(...about) }
      const [p, n, t] = mesh, mid = [0, 0, 0], data = new Float32Array(p.length * 2)
      for (let i = 0; i < p.length; i += 3) {
        const a = spin(p.slice(i, i + 3)).map((x, k) => x + spot[k]), b = spin(n.slice(i, i + 3))
        data.set([...a, ...b], i * 2); a.forEach((x, k) => { mid[k] += x * 3 / p.length })
        low = min(low, a[1]); high = max(high, a[1]); wide = max(wide, hypot(a[0], a[2]))
        // How much room it takes as it is seen: turned a little either way, from slightly above.
        for (const y of [-1, -.5, 0]) { const near = a[2] * cos(y) - a[0] * sin(y), big = 1 + near * .0016; side = max(side, abs(a[0] * cos(y) + a[2] * sin(y)) * big); top = max(top, (a[1] * .964 - near * .267) * big); foot = min(foot, (a[1] * .964 - near * .267) * big) }
      }
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(t), gl.STATIC_DRAW)
      for (const k of [0, 1]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 3, gl.FLOAT, false, 24, k * 12) }
      return { vao, size: t.length, tone, mid }
    })
    const model = { parts, low, mid: (low + high) / 2, tall: high - low, wide, side, top, foot }
    // Taken apart, each piece moves out from the middle, and pieces at the front come further forward.
    parts.forEach((q, i) => { q.off = [q.mid[0] * .55, (q.mid[1] - model.mid) * .6, q.mid[2] * 1.1 + (parts.length > 1 ? i / (parts.length - 1) - .5 : 0) * 46] })
    store.set(text, model)
    return model
  }

  // ---- drawing
  const HEAD = '#version 300 es\nprecision highp float;'
  const program = (vs, fs) => {
    const p = gl.createProgram()
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, HEAD + src); gl.compileShader(s); gl.attachShader(p, s) }
    gl.bindAttribLocation(p, 0, 'p'); gl.bindAttribLocation(p, 1, 'n'); gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null
    const at = {}
    return { use: () => gl.useProgram(p), at: k => at[k] ??= gl.getUniformLocation(p, k) }
  }
  const PLACE = 'in vec3 p,n;uniform mat4 C,L;uniform mat3 R;uniform vec3 o,t;out vec3 w,m;out vec4 l;void main(){w=R*(p+o)+t;m=R*n;l=L*vec4(w,1);gl_Position=C*vec4(w,1);}'
  const SHADE = 'uniform highp sampler2DShadow S;in vec3 w,m;in vec4 l;out vec4 c;const vec2 K[16]=vec2[](vec2(-.94,-.4),vec2(.95,-.77),vec2(-.09,-.93),vec2(.34,.29),vec2(-.92,.46),vec2(-.82,-.88),vec2(-.38,.28),vec2(.97,.76),vec2(.44,-.98),vec2(.54,-.47),vec2(-.26,-.42),vec2(.79,.19),vec2(-.24,1.),vec2(-.81,.91),vec2(.2,.79),vec2(.14,-.14));float lit(float r,float b){float g=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))*6.28;mat2 q=mat2(cos(g),sin(g),-sin(g),cos(g));vec3 a=l.xyz*.5+.5;float s=0.;for(int i=0;i<16;i++)s+=texture(S,vec3(a.xy+q*K[i]*r,a.z-b));return s/16.;}'
  const body = program(PLACE, SHADE + `uniform vec3 b,e,g;void main(){
    vec3 N=normalize(m),V=normalize(e-w),K=normalize(vec3(-.5,.86,.62)),F=normalize(vec3(.9,.1,.5));
    float s=lit(.006,.0035),d=clamp((dot(N,K)+.18)/1.18,0.,1.);
    float up=N.y*.5+.5,near=clamp((w.y-g.x)/60.,0.,1.);
    float ambient=mix(.3,.62,up)*mix(.72,1.,near),light=ambient+d*mix(.12,1.,s)*.66+max(dot(N,F),0.)*.1;
    vec3 col=b*mix(b*.5+.42,vec3(1),clamp(light*1.15-.12,0.,1.))*light;
    vec3 H=normalize(K+V),r=reflect(-V,N);float f=pow(1.-max(dot(N,V),0.),4.);
    float pane=smoothstep(.62,.8,r.y)*smoothstep(-.75,-.45,r.x)*(1.-smoothstep(.05,.35,r.x));
    col+=pow(max(dot(N,H),0.),70.)*.34*s+pane*.085*mix(.4,1.,s)+f*.2*up;
    c=vec4(pow(clamp(col,0.,1.),vec3(.4545)),1);}`)
  const floor = program(PLACE, SHADE + `uniform vec3 b,g;void main(){float r=length(w.xz*vec2(1,1.25))/g.y,s=1.-lit(.03,.002),t=1.-lit(.008,.002);
    float a=(s*.34+t*.16)*(1.-smoothstep(.75,1.5,r))*g.z;c=vec4(b*a,a);}`)
  const depth = program('in vec3 p,n;uniform mat4 L;uniform mat3 R;uniform vec3 o,t;void main(){gl_Position=L*vec4(R*(p+o)+t,1);}', 'void main(){}')
  if (!body || !floor || !depth) return null
  const MAP = 1024, map = gl.createTexture(), frame = gl.createFramebuffer()
  gl.bindTexture(gl.TEXTURE_2D, map); gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, MAP, MAP, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null)
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE)
  gl.enable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  const plate = gl.createVertexArray(); gl.bindVertexArray(plate); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, 0, -1, 0, 1, 0, 1, 0, -1, 0, 1, 0, -1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0]), gl.STATIC_DRAW)
  for (const k of [0, 1]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 3, gl.FLOAT, false, 24, k * 12) }

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  /** Look from `eye` to `to`: flat for the light, with perspective for the viewer. */
  const look = (eye, to, w, h, n, f, deep, bank = 0) => {
    const z = unit(eye.map((x, i) => x - to[i])), x = unit(cross([sin(bank), cos(bank), 0], z)), y = cross(z, x), t = [-dot(x, eye), -dot(y, eye), -dot(z, eye)]
    const row = deep ? (f + n) / (n - f) : 2 / (n - f), last = deep ? 2 * f * n / (n - f) : (f + n) / (n - f), out = []
    for (let i = 0; i < 4; i++) { const v = i < 3 ? [x[i], y[i], z[i]] : t; out.push(v[0] / w, v[1] / h, v[2] * row + (i === 3 ? last : 0), deep ? -v[2] : +(i === 3)) }
    return out
  }
  /** The turn every object uses: `a` radians to its left or right. */
  const yawed = a => [cos(a), 0, -sin(a), 0, 1, 0, sin(a), 0, cos(a)]
  // ---- colours come from the page, whatever way it wrote them
  const tiny = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const rgb = color => { tiny.clearRect(0, 0, 1, 1); tiny.fillStyle = color; tiny.fillRect(0, 0, 1, 1); return [...tiny.getImageData(0, 0, 1, 1).data].slice(0, 3).map(x => (x / 255) ** 2.2) }
  return { load, body, floor, depth, program, plate, frame, MAP, look, rgb, yawed }
}
