/* Heatwave WebGL2 background (adapted from React Bits Heatwave for zero-dependency vanilla JS) */
(function () {
  const MAX_COLORS = 8;
  const MAX_WAVES = 3;
  const MAX_RENDER_DIM = 2000;
  const INTRO_SECONDS = 3.0;
  const WAVE_SECONDS = 2.8;

  const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const FRAGMENT = `#version 300 es
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform vec3 uColors[${MAX_COLORS}];
uniform float uColorCount;
uniform vec4 uBackground;
uniform vec2 uOrigin;
uniform float uScale;
uniform float uAngle;
uniform float uSpacing;
uniform float uSpread;
uniform float uStretch;
uniform float uSharpness;
uniform float uHeat;
uniform float uFill;
uniform float uHaze;
uniform float uGrain;
uniform float uSeed;
uniform float uShimmer;
uniform float uFlow;
uniform vec4 uCursor;
uniform vec2 uDrag;
uniform vec2 uWaves[${MAX_WAVES}];
uniform vec2 uIntro;
uniform float uFade;
uniform float uOpacity;
out vec4 outColor;

uint hashu(uint x) {
  x ^= x >> 16u; x *= 0x7feb352du;
  x ^= x >> 15u; x *= 0x846ca68bu;
  x ^= x >> 16u; return x;
}
float hash12(vec2 p) {
  ivec2 c = ivec2(floor(p));
  uint h = hashu(uint(c.x) * 0x9e3779b9u ^ hashu(uint(c.y) + 0x7f4a7c15u));
  return float(h) / 4294967295.0;
}
float speckle(vec2 p) {
  ivec2 c = ivec2(floor(p));
  uint h = hashu(uint(c.x) * 0x9e3779b9u ^ hashu(uint(c.y) + 0x7f4a7c15u + uint(uSeed) * 0x632be5abu));
  return float(h) / 4294967295.0;
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec4 ramp(float v) {
  float x = clamp(v, 0.0, 1.0) * uColorCount;
  vec3 c = vec3(0.0);
  float keep = 1.0;
  for (int i = 0; i < ${MAX_COLORS}; i++) {
    if (float(i) >= uColorCount) break;
    float w = smoothstep(float(i), float(i) + 1.0, x);
    c = mix(c, uColors[i], w);
    keep *= 1.0 - w;
  }
  return vec4(c, 1.0 - keep);
}
float feather(float x, float w) {
  if (w <= 0.0) return 1.0;
  float t = clamp(min(x, 1.0 - x) / w, 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

void main() {
  vec2 R = max(uRes, vec2(1.0));
  vec2 uv = gl_FragCoord.xy / R;
  float t = uTime;

  vec2 P = (uv - uOrigin) * vec2(R.x / R.y, 1.0) * uScale;
  vec2 toCursor = P - uCursor.xy;
  float spot = dot(toCursor, toCursor);
  float near = exp(-spot / 0.035);
  P -= toCursor * uCursor.w * near + uDrag * exp(-spot / 0.07);
  if (uShimmer > 0.0) {
    vec2 drift = vec2(0.0, -uFlow);
    float n1 = noise(P * vec2(6.0, 4.0) + drift) + 0.5 * noise(P * vec2(13.0, 9.0) + drift * 1.7 + 17.0);
    float n2 = noise(P * vec2(5.0, 7.0) + drift * 1.3 + 31.0);
    P += uShimmer * vec2(0.02 * (n1 - 0.75), 0.01 * (n2 - 0.5));
  }
  float ca = cos(uAngle), sa = sin(uAngle);
  P = vec2(ca * P.x - sa * P.y, sa * P.x + ca * P.y);
  vec2 Q = P * vec2(uStretch, 1.0);
  float r = length(Q), th = atan(Q.x, Q.y);

  float rise = pow(max(r, 1e-4), 0.65) * 6.5;
  float f = fract(rise / uSpacing - t * 0.15);
  float sp = f < 0.6 ? 0.5 * f / 0.6 : 0.5 + 0.5 * (f - 0.6) / 0.4;

  float ang = exp(-pow(abs(th) / (0.68 * uSpread), 2.4));
  float wave = pow(sin(3.14159265 * sp), (1.6 + 2.6 * (1.0 - ang)) * uSharpness);

  float amp = 0.55 + 0.10 * smoothstep(0.14, 0.28, r)
                   + 0.10 * smoothstep(0.28, 0.43, r)
                   + 0.13 * smoothstep(0.43, 0.63, r)
                   + 0.12 * smoothstep(0.63, 0.85, r);
  float core = smoothstep(0.02, 0.12, r);
  amp *= core;

  float floorv = uFill * smoothstep(0.45, 0.85, r);
  float v = amp * ang * mix(wave, 1.0, floorv);
  v += uHaze * exp(-pow(th / uSpread, 2.0)) * smoothstep(0.03, 0.3, r);
  v *= uHeat;

  for (int k = 0; k < ${MAX_WAVES}; k++) {
    vec2 pulse = uWaves[k];
    if (pulse.y <= 0.0) continue;
    float band = rise - pulse.x;
    v += pulse.y * exp(-band * band / 0.2) * ang * core * mix(0.35, 1.0, wave);
  }
  v *= 1.0 + uCursor.z * near;
  v += uCursor.z * near * 0.05 * ang;
  v *= 1.0 - smoothstep(uIntro.x - 1.1, uIntro.x, rise);
  v += uIntro.y * exp(-pow((rise - uIntro.x + 0.45) / 0.4, 2.0)) * ang * core * mix(0.3, 1.0, wave) * 0.5;

  vec4 ink = ramp(v);
  ink *= feather(uv.x, uFade * 0.34) * feather(uv.y, uFade * 0.44);
  float speck = (speckle(gl_FragCoord.xy) - 0.5) * uGrain + (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  vec3 col = ink.rgb + speck * ink.a;
  outColor = vec4(clamp(col, 0.0, ink.a), ink.a) * uOpacity;
}`;

  const UNIFORMS = [
    'uRes', 'uTime', 'uColors', 'uColorCount', 'uBackground', 'uOrigin', 'uScale', 'uAngle',
    'uSpacing', 'uSpread', 'uStretch', 'uSharpness', 'uHeat', 'uFill', 'uHaze', 'uGrain',
    'uSeed', 'uShimmer', 'uFlow', 'uCursor', 'uDrag', 'uWaves', 'uIntro', 'uFade', 'uOpacity'
  ];

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

  window.initHeatwave = function (container, opts = {}) {
    if (!container) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'heatwave-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    const gl = canvas.getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'default'
    });
    if (!gl) return;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
    const prog = vs && fs ? gl.createProgram() : null;
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

    const u = {};
    UNIFORMS.forEach(n => { u[n] = gl.getUniformLocation(prog, n); });
    const vao = gl.createVertexArray();

    const colors = (opts.colors || ['#4a3a9c', '#8eb2ea', '#6e8c3c', '#d6f2ef', '#f2d48c']).slice(0, MAX_COLORS);
    const colorData = new Float32Array(MAX_COLORS * 3);
    const probe = document.createElement('canvas');
    probe.width = 1; probe.height = 1;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    colors.forEach((c, idx) => {
      if (!pctx) return;
      pctx.clearRect(0, 0, 1, 1);
      pctx.fillStyle = c;
      pctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = pctx.getImageData(0, 0, 1, 1).data;
      colorData.set([r / 255, g / 255, b / 255], idx * 3);
    });

    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const waveData = new Float32Array(MAX_WAVES * 2);
    const state = {
      time: 0, flow: 0, clock: 0, frame: 0, surge: 0,
      intro: reduce ? INTRO_SECONDS + 1 : 0,
      width: 1, height: 1,
      pointer: { x: 0, y: 0, inside: false, placed: false },
      cursor: { x: 0.5, y: 0.5, glow: 0, energy: 0 },
      trail: { x: 0.5, y: 0.5 },
      drag: { x: 0, y: 0 },
      waves: []
    };

    const s = {
      spacing: opts.spacing ?? 1.05,
      spread: opts.spread ?? 1.25,
      stretch: opts.stretch ?? 1.05,
      sharpness: opts.sharpness ?? 0.95,
      heat: opts.heat ?? 0.95,
      fill: opts.fill ?? 0.35,
      haze: opts.haze ?? 0.25,
      shimmer: opts.shimmer ?? 0.12,
      speed: opts.speed ?? 0.85,
      grain: opts.grain ?? 0.08,
      fade: opts.fade ?? 0.28,
      opacity: opts.opacity ?? 0.62,
      mouseStrength: opts.mouseStrength ?? 1.0
    };

    let raf = 0, last = 0, lost = false;

    const render = () => {
      if (lost) return;
      const w = canvas.width, h = canvas.height, aspect = state.width / state.height;
      const ox = 0.5, oy = 0.06, scale = 1.0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.disable(gl.BLEND);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.uniform2f(u.uRes, w, h);
      gl.uniform1f(u.uTime, state.time);
      gl.uniform3fv(u.uColors, colorData);
      gl.uniform1f(u.uColorCount, colors.length);
      gl.uniform4f(u.uBackground, 0, 0, 0, 0);
      gl.uniform2f(u.uOrigin, ox, oy);
      gl.uniform1f(u.uScale, scale);
      gl.uniform1f(u.uAngle, 0);
      gl.uniform1f(u.uSpacing, s.spacing);
      gl.uniform1f(u.uSpread, s.spread);
      gl.uniform1f(u.uStretch, 0.68 / s.stretch);
      gl.uniform1f(u.uSharpness, s.sharpness);
      gl.uniform1f(u.uHeat, s.heat);
      gl.uniform1f(u.uFill, s.fill);
      gl.uniform1f(u.uHaze, s.haze * 0.1);
      gl.uniform1f(u.uGrain, s.grain);
      gl.uniform1f(u.uSeed, state.frame);
      gl.uniform1f(u.uShimmer, s.shimmer);
      gl.uniform1f(u.uFlow, state.flow);
      const c = state.cursor;
      const lens = c.glow * Math.min(0.3, 0.1 * s.mouseStrength);
      const warmth = c.glow * s.mouseStrength * (0.28 + 0.5 * c.energy);
      gl.uniform4f(u.uCursor, (c.x - ox) * aspect * scale, (c.y - oy) * scale, warmth, lens);
      gl.uniform2f(u.uDrag, state.drag.x * aspect * scale, state.drag.y * scale);
      waveData.fill(0);
      state.waves.forEach((p, i) => {
        const age = state.clock - p.start;
        const life = clamp(1 - age / WAVE_SECONDS, 0, 1);
        waveData[i * 2] = -0.4 + age * 3.8;
        waveData[i * 2 + 1] = 0.7 * Math.pow(life, 1.6) * p.strength;
      });
      gl.uniform2fv(u.uWaves, waveData);
      const ramp = clamp(state.intro / INTRO_SECONDS, 0, 1);
      const eased = 1 - (1 - ramp) * (1 - ramp);
      gl.uniform2f(u.uIntro, ramp >= 1 ? 1000 : -0.6 + eased * 10.6, ramp >= 1 ? 0 : 1 - eased);
      gl.uniform1f(u.uFade, s.fade);
      gl.uniform1f(u.uOpacity, s.opacity);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    };

    const resize = () => {
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      const base = Math.min(window.devicePixelRatio || 1, 1.5);
      const longest = Math.max(width, height) * base;
      const ratio = longest > MAX_RENDER_DIM ? (base * MAX_RENDER_DIM) / longest : base;
      const pw = Math.max(1, Math.round(width * ratio));
      const ph = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      state.width = width; state.height = height;
      render();
    };

    const frame = now => {
      raf = 0;
      if (document.hidden || lost) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      if (!reduce) {
        state.clock += dt;
        state.frame = (state.frame + 1) % 4096;
        state.intro += dt;
        state.surge *= Math.exp(-dt / 0.6);
        state.time += dt * s.speed * (1 + state.surge * 2.5);
        state.flow += dt * (0.7 + Math.abs(s.speed) * 0.3);
        state.waves = state.waves.filter(p => state.clock - p.start < WAVE_SECONDS);
      }
      const active = state.pointer.inside && !reduce;
      const goal = active ? 1 : 0;
      if (dt > 0) {
        const c = state.cursor, tr = state.trail, dg = state.drag;
        if (active) {
          const px = state.pointer.x / state.width, py = 1 - state.pointer.y / state.height;
          const f = 1 - Math.exp(-dt / 0.06), sx = (px - c.x) * f, sy = (py - c.y) * f;
          c.x += sx; c.y += sy;
          const pace = Math.hypot(sx * (state.width / state.height), sy) / dt;
          c.energy += (Math.min(1, pace * 0.8) - c.energy) * (1 - Math.exp(-dt / 0.25));
        } else {
          c.energy *= Math.exp(-dt / 0.4);
        }
        const lag = 1 - Math.exp(-dt / 0.22);
        tr.x += (c.x - tr.x) * lag; tr.y += (c.y - tr.y) * lag;
        const lim = 0.035 * Math.min(s.mouseStrength, 2) * c.glow;
        const aspect = state.width / state.height;
        const px2 = (c.x - tr.x) * 0.7, py2 = (c.y - tr.y) * 0.7, pull = Math.hypot(px2 * aspect, py2);
        const sc = pull > lim ? lim / pull : 1;
        dg.x = px2 * sc; dg.y = py2 * sc;
        c.glow += (goal - c.glow) * (1 - Math.exp(-dt / (active ? 0.3 : 0.55)));
      }
      render();
      if (!reduce) raf = requestAnimationFrame(frame);
    };

    const wake = () => { if (!raf && !document.hidden && !lost) raf = requestAnimationFrame(frame); };

    window.addEventListener('pointermove', e => {
      const r = container.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const inside = x >= 0 && y >= 0 && x <= r.width && y <= r.height;
      if (inside && !state.pointer.placed && state.cursor.glow < 0.05) {
        state.cursor.x = x / Math.max(state.width, 1);
        state.cursor.y = 1 - y / Math.max(state.height, 1);
        state.trail.x = state.cursor.x; state.trail.y = state.cursor.y;
      }
      state.pointer = { x, y, inside, placed: inside };
      wake();
    }, { passive: true });

    window.addEventListener('pointerdown', e => {
      if (e.button !== 0 || reduce) return;
      if (e.target instanceof Element && e.target.closest('a,button,input,textarea,select,label,[role="button"]')) return;
      state.surge = Math.min(1.5, state.surge + 1);
      state.waves.push({ start: state.clock, strength: 1.0 });
      while (state.waves.length > MAX_WAVES) state.waves.shift();
      wake();
    });

    new ResizeObserver(resize).observe(container);
    document.addEventListener('visibilitychange', () => { last = 0; wake(); });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; });
    resize();
    wake();
  };
})();
