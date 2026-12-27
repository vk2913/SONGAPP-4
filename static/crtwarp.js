/* CRTWarp WebGL2 background (adapted from React Bits CRTWarp for zero-dependency vanilla JS) */
(function () {
  const MASKS = { none: 0, aperture: 1, shadow: 2, slot: 3 };
  const CELL_ASPECT = 0.56;
  const INTRO_SECONDS = 1.6;
  const FLIP_SECONDS = 0.8;
  const TAU = Math.PI * 2;

  const VERTEX = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

  const CONTENT = `#version 300 es
precision highp float;
uniform vec2 uGrid;
uniform float uTime;
uniform float uAmplitude;
uniform float uFrequency;
uniform float uLevels;
uniform float uDecay;
uniform float uReveal;
uniform float uRise;
uniform vec4 uSeed;
uniform sampler2D uPrevious;
out vec4 outColor;

float field(vec2 uv, float t) {
  uv = (uv - 0.5) * uFrequency + 0.5;
  float f = 0.0;
  f += 0.7 * sin(0.5 * uv.x + t / 5.0 + uSeed.x);
  f += 3.0 * sin(1.6 * uv.y + t / 5.0 + uSeed.y);
  f += sin(10.0 * (uv.y * sin(t / 2.0 + uSeed.z) + uv.x * cos(t / 5.0)) + t / 2.0);
  float cx = uv.x + 0.5 * sin(t / 2.0 + uSeed.w);
  float cy = uv.y + 0.5 * cos(t / 4.0 + uSeed.x * 0.7);
  f += 0.4 * sin(sqrt(100.0 * cx * cx + 100.0 * cy * cy + 1.0) + t);
  f += 0.9 * sin(sqrt(75.0 * cx * cx + 25.0 * cy * cy + 1.0) + t);
  f -= 1.4 * sin(sqrt(256.0 * cx * cx + 25.0 * cy * cy + 1.0) + t);
  f += 0.3 * sin(0.5 * uv.y + uv.x + sin(t));
  return f;
}

void main() {
  vec2 cell = floor(gl_FragCoord.xy);
  vec2 uv = (cell + 0.5) / uGrid;
  float s = (0.5 + 0.499 * sin(field(uv, uTime) * uAmplitude)) * mix(1.0 / uLevels, 1.0, uReveal);
  float level = floor(s * uLevels) / max(uLevels - 1.0, 1.0);
  float previous = texelFetch(uPrevious, ivec2(cell), 0).r;
  float lifted = min(level, previous + uRise);
  outColor = vec4(max(lifted, previous * uDecay - 0.004), level, 0.0, 1.0);
}`;

  const GLOW = `#version 300 es
precision highp float;
uniform sampler2D uContent;
uniform vec2 uSize;
out vec4 outColor;
void main() {
  float v = texture(uContent, gl_FragCoord.xy / uSize).r;
  outColor = vec4(v * v, 0.0, 0.0, 1.0);
}`;

  const BLUR = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uSize;
uniform vec2 uDirection;
uniform float uSigma;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float stride = max(uSigma * 0.55, 0.5);
  float total = 0.0, sum = 0.0;
  for (int i = -7; i <= 7; i++) {
    float x = float(i) * stride;
    float w = exp(-0.5 * x * x / (uSigma * uSigma));
    sum += texture(uSource, uv + uDirection * x / uSize).r * w;
    total += w;
  }
  outColor = vec4(sum / total, 0.0, 0.0, 1.0);
}`;

  const DISPLAY = `#version 300 es
precision highp float;
uniform sampler2D uContent;
uniform sampler2D uGlow;
uniform vec2 uGrid;
uniform vec2 uResolution;
uniform float uPixel;
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uBackground;
uniform float uOpaque;
uniform float uLight;
uniform float uLines;
uniform float uScanline;
uniform float uCurve;
uniform float uCorners;
uniform int uMaskType;
uniform float uMask;
uniform float uBloom;
uniform float uBrightness;
uniform float uNoise;
uniform float uFlicker;
uniform float uInterference;
uniform float uVignette;
uniform float uShift;
uniform float uWarm;
uniform float uFocus;
uniform float uStatic;
uniform float uRoll;
uniform float uTear;
uniform float uGain;
uniform vec4 uMagnet;
uniform float uPurity;
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec2 curve(vec2 uv) {
  if (uCurve <= 0.0) return uv;
  vec2 p = (uv - 0.5) * 2.0;
  float corner = uCurve / sqrt(max(uCurve * uCurve - 2.0, 0.001));
  p = uCurve * p / sqrt(max(uCurve * uCurve - dot(p, p), 0.001));
  p /= corner;
  return p * 0.5 + 0.5;
}
float lineValue(float x, float y) {
  if (x < 0.0 || x > 1.0 || y < 0.0 || y > 1.0) return 0.0;
  float cx = x * uGrid.x - 0.5;
  float c0 = floor(cx);
  int row = int(clamp(floor(y * uGrid.y), 0.0, uGrid.y - 1.0));
  float a = texelFetch(uContent, ivec2(int(clamp(c0, 0.0, uGrid.x - 1.0)), row), 0).r;
  float b = texelFetch(uContent, ivec2(int(clamp(c0 + 1.0, 0.0, uGrid.x - 1.0)), row), 0).r;
  float soft = mix(0.5, 0.14, uFocus);
  return pow(mix(a, b, smoothstep(0.5 - soft, 0.5 + soft, cx - c0)), 1.25);
}
float beam(vec2 uv) {
  float ly = uv.y * uLines - 0.5;
  float r0 = floor(ly), f = ly - r0;
  float a = lineValue(uv.x, (r0 + 0.5) / uLines);
  float b = lineValue(uv.x, (r0 + 1.5) / uLines);
  float nearest = f < 0.5 ? a : b;
  float sa = mix(0.16, 0.34, sqrt(a)), sb = mix(0.16, 0.34, sqrt(b));
  float lit = a * exp(-0.5 * f * f / (sa * sa)) + b * exp(-0.5 * (1.0 - f) * (1.0 - f) / (sb * sb));
  return mix(nearest, lit * 1.18, uScanline * mix(0.3, 1.0, uFocus));
}
vec3 maskAt(vec2 px) {
  if (uMaskType == 0 || uMask <= 0.0) return vec3(1.0);
  float size = max(1.0, floor(uPixel + 0.5));
  vec2 q = floor(px / size);
  float low = 1.0 - uMask;
  vec3 m = vec3(low);
  float column = q.x;
  if (uMaskType == 2) column += mod(floor(q.y / 2.0), 2.0) * 1.5;
  int stripe = int(mod(floor(column), 3.0));
  if (stripe == 0) m.r = 1.0;
  else if (stripe == 1) m.g = 1.0;
  else m.b = 1.0;
  if (uMaskType == 2 && mod(q.y, 2.0) > 0.5) m *= mix(1.0, 0.72, uMask);
  if (uMaskType == 3) {
    float slot = mod(q.y + mod(floor(q.x / 3.0), 2.0) * 2.0, 4.0);
    if (slot < 1.0) m *= mix(1.0, 0.45, uMask);
  }
  return m / sqrt((1.0 + 2.0 * low) / 3.0);
}
vec3 phosphor(vec3 cov) {
  float peak = max(max(uColor.r, uColor.g), max(uColor.b, 0.001));
  vec3 weight = 1.0 - uColor / peak;
  return uColor * cov * pow(max(cov, vec3(0.0001)), 0.7 * weight);
}
void main() {
  vec2 frag = gl_FragCoord.xy / uResolution;
  float aspect = uResolution.x / uResolution.y;
  vec2 uv = curve(frag);
  float shape = 1.0;
  float rolling = step(0.0001, abs(uRoll));
  uv.y += uRoll;
  float wrapped = fract(uv.y);
  uv.y = mix(uv.y, wrapped, rolling);
  float offset = fract(uRoll);
  float reach = smoothstep(0.0, 0.08, min(offset, 1.0 - offset));
  float blank = mix(1.0, smoothstep(0.0, 0.05, wrapped) * smoothstep(1.0, 0.95, wrapped), rolling * reach);

  float line = floor(uv.y * uLines), tick = floor(uTime * 30.0);
  uv.x += uTear * (sin(uv.y * 21.0 + uTime * 37.0) * 0.6 + hash(vec2(line, tick)) - 0.5) * 0.05;
  uv.x += uInterference * 0.003 * (hash(vec2(line * 0.37, floor(uTime * 24.0))) - 0.5);

  vec2 dp = (frag - uMagnet.xy) * vec2(aspect, 1.0);
  float fall = exp(-dot(dp, dp) / max(uMagnet.w * uMagnet.w, 0.0001));
  vec2 swirl = vec2(-dp.y, dp.x) / vec2(aspect, 1.0) * fall * uMagnet.z * 0.5;
  vec3 spread = mix(vec3(0.85), vec3(1.0, 0.6, 0.2), uPurity);

  vec3 level = vec3(
    beam(uv + swirl * spread.r + vec2(uShift, 0.0)),
    beam(uv + swirl * spread.g),
    beam(uv + swirl * spread.b - vec2(uShift, 0.0))
  );

  float turn = uTime * 0.35;
  vec2 axis = vec2(cos(turn), sin(turn));
  float lobe = dot(dp, axis) / max(uMagnet.w, 0.0001);
  float side = dot(dp, vec2(-axis.y, axis.x)) / max(uMagnet.w, 0.0001);
  vec3 purity = vec3(lobe, -0.35 * lobe + 0.6 * side, -lobe);
  level *= 1.0 + uPurity * fall * uMagnet.z * 0.9 * purity;

  float glow = texture(uGlow, uv).r * uBloom;
  float hum = 1.0 - uInterference * 0.24 * smoothstep(0.2, 1.0, 0.5 + 0.5 * sin((frag.y - uTime * 0.09) * 6.2831853));
  float flick = 1.0 + uFlicker * 0.1 * (hash(vec2(floor(uTime * 60.0), 7.3)) - 0.5);
  float grain = hash(gl_FragCoord.xy + fract(uTime) * 173.0) - 0.5;
  vec2 v = frag - 0.5;
  float vignette = mix(1.0, smoothstep(0.0, 1.0, clamp(1.0 - dot(v, v) * 2.0, 0.0, 1.0)), uVignette);
  float gain = uBrightness * hum * flick * vignette * blank * uGain * uWarm;

  float noise = hash(floor(gl_FragCoord.xy / (uPixel * 1.5)) + fract(uTime * 13.7) * 91.0);
  level = mix(level, vec3(noise * noise * 1.15), uStatic);
  level *= gain * (1.0 + grain * uNoise * 2.0);
  level *= maskAt(gl_FragCoord.xy);
  glow *= gain * shape * (1.0 + 0.6 * (1.0 - uFocus));
  level *= shape;

  vec3 cov = clamp(level, 0.0, 1.0);
  vec3 light = phosphor(cov) + uColor * glow * 0.5 * (1.0 - cov);
  vec3 excess = max(level - 1.1, 0.0);
  light += (1.0 - light) * (1.0 - exp(-excess * 0.6));
  light = clamp(light, 0.0, 1.0);
  vec3 color = uBackground + light * (1.0 - uBackground);
  outColor = vec4(color, 1.0);
}`;

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const smooth = t => t * t * (3 - 2 * t);
  const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

  const parseHex = (hex, fallback) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return fallback;
    const n = parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  };

  const seedFor = ch => {
    const a = Math.sin(ch * 12.9898 + 1.7) * 43758.5453;
    const b = Math.sin(ch * 78.233 + 4.1) * 24634.6345;
    const c = Math.sin(ch * 37.719 + 2.9) * 17431.7731;
    const d = Math.sin(ch * 91.113 + 0.3) * 31337.1337;
    const f = v => (v - Math.floor(v)) * TAU;
    return ch === 0 ? [0, 0, 0, 0] : [f(a), f(b), f(c), f(d)];
  };

  const introAt = t => {
    if (t >= INTRO_SECONDS) return [1, 1, 1];
    return [
      smooth(clamp(t / INTRO_SECONDS, 0, 1)),
      smooth(clamp(t / 0.6, 0, 1)),
      smooth(clamp((t - 0.15) / (INTRO_SECONDS - 0.15), 0, 1))
    ];
  };

  const compile = (gl, type, src) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { gl.deleteShader(s); return null; }
    return s;
  };

  const createProgram = (gl, frag, names) => {
    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl, gl.FRAGMENT_SHADER, frag);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    if (!p) return null;
    gl.attachShader(p, vs); gl.attachShader(p, fs);
    gl.bindAttribLocation(p, 0, 'aPosition');
    gl.linkProgram(p);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { gl.deleteProgram(p); return null; }
    const u = {};
    names.forEach(n => { u[n] = gl.getUniformLocation(p, n); });
    return { program: p, uniforms: u };
  };

  const createTarget = (gl, w, h) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, framebuffer, width: w, height: h };
  };

  window.initCRTWarp = function (container, opts = {}) {
    if (!container) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'crt-warp-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    const gl = canvas.getContext('webgl2', {
      alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: 'high-performance'
    });
    if (!gl) { canvas.remove(); return; }

    const content = createProgram(gl, CONTENT, ['uGrid', 'uTime', 'uAmplitude', 'uFrequency', 'uLevels', 'uDecay', 'uReveal', 'uRise', 'uSeed', 'uPrevious']);
    const glowSource = createProgram(gl, GLOW, ['uContent', 'uSize']);
    const blur = createProgram(gl, BLUR, ['uSource', 'uSize', 'uDirection', 'uSigma']);
    const display = createProgram(gl, DISPLAY, [
      'uContent', 'uGlow', 'uGrid', 'uResolution', 'uPixel', 'uTime', 'uColor', 'uBackground', 'uOpaque', 'uLight',
      'uLines', 'uScanline', 'uCurve', 'uCorners', 'uMaskType', 'uMask', 'uBloom', 'uBrightness', 'uNoise',
      'uFlicker', 'uInterference', 'uVignette', 'uShift', 'uWarm', 'uFocus', 'uStatic', 'uRoll', 'uTear', 'uGain', 'uMagnet', 'uPurity'
    ]);
    if (!content || !glowSource || !blur || !display) { canvas.remove(); return; }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const s = {
      ink: parseHex(opts.color || '#9AE600', [0.60, 0.90, 0.0]),
      paper: parseHex(opts.backgroundColor || '#0B0B0C', [0.043, 0.043, 0.047]),
      speed: opts.speed ?? 0.45,
      amplitude: (opts.waveAmplitude ?? 0.3) / 0.28,
      frequency: (opts.waveFrequency ?? 2.5) / 2.2,
      levels: clamp(Math.round(opts.levels ?? 3), 2, 12),
      columns: clamp(Math.round(opts.columns ?? 80), 8, 400),
      persistence: clamp(opts.persistence ?? 0.4, 0, 0.98),
      curve: (opts.curvature ?? 0.22) > 0.001 ? 1.1 + 0.42 / (opts.curvature ?? 0.22) : 0,
      scanline: clamp(opts.scanlineStrength ?? 0.55, 0, 1),
      lines: clamp(opts.scanlineFrequency ?? 180, 20, 1200),
      mask: MASKS[opts.mask || 'aperture'] ?? 1,
      maskStrength: clamp(opts.maskStrength ?? 0.3, 0, 1),
      bloom: opts.bloom ?? 1.1,
      bloomRadius: opts.bloomRadius ?? 1.0,
      rgbShift: opts.rgbShift ?? 0.0025,
      noise: opts.noise ?? 0.08,
      flicker: opts.flicker ?? 0.1,
      interference: opts.interference ?? 0.15,
      vignette: clamp(opts.vignette ?? 0.42, 0, 1),
      brightness: opts.brightness ?? 0.52,
      mouseStrength: opts.mouseStrength ?? 0.45,
      dpr: Math.min(window.devicePixelRatio || 1, 1.5),
      fps: 45
    };

    const state = {
      width: 1, height: 1, pixel: 1, grid: [0, 0], cells: [null, null], glows: [null, null],
      flip: 0, time: 0, clock: 0, last: 0, introAt: -1, flipAt: -1, flipped: true, channel: 0,
      pointer: [0.5, 0.5], magnet: [0.5, 0.5, 0, 0, 0], magnetGoal: 0, lost: false
    };
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ensureTargets = () => {
      const cols = s.columns;
      const rows = clamp(Math.round((cols * CELL_ASPECT * state.height) / Math.max(state.width, 1)), 4, 300);
      if (cols !== state.grid[0] || rows !== state.grid[1]) {
        state.cells.forEach(t => { if (t) { gl.deleteTexture(t.texture); gl.deleteFramebuffer(t.framebuffer); } });
        state.cells = [createTarget(gl, cols, rows), createTarget(gl, cols, rows)];
        state.grid = [cols, rows];
      }
      const gw = Math.max(1, Math.round(state.width / 4));
      const gh = Math.max(1, Math.round(state.height / 4));
      if (!state.glows[0] || state.glows[0].width !== gw || state.glows[0].height !== gh) {
        state.glows.forEach(t => { if (t) { gl.deleteTexture(t.texture); gl.deleteFramebuffer(t.framebuffer); } });
        state.glows = [createTarget(gl, gw, gh), createTarget(gl, gw, gh)];
      }
    };

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, s.dpr);
      const w = Math.max(1, Math.round(container.clientWidth * ratio));
      const h = Math.max(1, Math.round(container.clientHeight * ratio));
      state.pixel = ratio;
      if (w !== state.width || h !== state.height) {
        state.width = w; state.height = h;
        canvas.width = w; canvas.height = h;
      }
    };

    const draw = (target, w, h) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null);
      gl.viewport(0, 0, w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const bindTex = (unit, tex, loc) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc, unit);
    };

    const render = dt => {
      ensureTargets();
      const [cols, rows] = state.grid;
      const seed = seedFor(state.channel);
      const introClock = state.introAt < 0 ? 0 : state.clock - state.introAt;
      const [reveal, warm, focus] = !reduce ? introAt(introClock) : [1, 1, 1];
      const prev = state.cells[state.flip], next = state.cells[1 - state.flip];
      const [gA, gB] = state.glows;

      gl.useProgram(content.program);
      gl.uniform2f(content.uniforms.uGrid, cols, rows);
      gl.uniform1f(content.uniforms.uTime, state.time);
      gl.uniform1f(content.uniforms.uAmplitude, s.amplitude);
      gl.uniform1f(content.uniforms.uFrequency, s.frequency);
      gl.uniform1f(content.uniforms.uLevels, s.levels);
      gl.uniform1f(content.uniforms.uDecay, reduce ? 0 : s.persistence ** (dt * 60));
      gl.uniform1f(content.uniforms.uReveal, reveal);
      gl.uniform1f(content.uniforms.uRise, reveal < 1 ? dt / 0.22 : 1);
      gl.uniform4f(content.uniforms.uSeed, seed[0], seed[1], seed[2], seed[3]);
      bindTex(0, prev.texture, content.uniforms.uPrevious);
      draw(next, cols, rows);
      state.flip = 1 - state.flip;

      gl.useProgram(glowSource.program);
      gl.uniform2f(glowSource.uniforms.uSize, gA.width, gA.height);
      bindTex(0, next.texture, glowSource.uniforms.uContent);
      draw(gA, gA.width, gA.height);

      const sigma = Math.max(0.6, (gA.height / 48) * s.bloomRadius);
      gl.useProgram(blur.program);
      gl.uniform2f(blur.uniforms.uSize, gA.width, gA.height);
      gl.uniform1f(blur.uniforms.uSigma, sigma);
      gl.uniform2f(blur.uniforms.uDirection, 1, 0);
      bindTex(0, gA.texture, blur.uniforms.uSource);
      draw(gB, gB.width, gB.height);
      gl.uniform2f(blur.uniforms.uDirection, 0, 1);
      bindTex(0, gB.texture, blur.uniforms.uSource);
      draw(gA, gA.width, gA.height);

      let roll = 0, tear = 0, staticNoise = 0, gain = 1;
      if (state.flipAt >= 0) {
        const t = state.clock - state.flipAt;
        if (!state.flipped && t >= 0.22) { state.flipped = true; state.channel += 1; }
        if (t >= FLIP_SECONDS) { state.flipAt = -1; }
        else {
          const p = t / FLIP_SECONDS;
          roll = easeInOut(p);
          tear = Math.sin(Math.PI * clamp(t / 0.5, 0, 1)) * 0.6;
          staticNoise = Math.sin(Math.PI * clamp(t / 0.55, 0, 1)) * 0.75;
          gain = 1 - 0.3 * Math.sin(Math.PI * p);
        }
      }

      gl.useProgram(display.program);
      const u = display.uniforms;
      bindTex(0, next.texture, u.uContent);
      bindTex(1, gA.texture, u.uGlow);
      gl.uniform2f(u.uGrid, cols, rows);
      gl.uniform2f(u.uResolution, state.width, state.height);
      gl.uniform1f(u.uPixel, state.pixel);
      gl.uniform1f(u.uTime, reduce ? 0 : state.clock);
      gl.uniform3f(u.uColor, s.ink[0], s.ink[1], s.ink[2]);
      gl.uniform3f(u.uBackground, s.paper[0], s.paper[1], s.paper[2]);
      gl.uniform1f(u.uOpaque, 1);
      gl.uniform1f(u.uLight, 0);
      gl.uniform1f(u.uLines, s.lines);
      gl.uniform1f(u.uScanline, s.scanline);
      gl.uniform1f(u.uCurve, s.curve);
      gl.uniform1f(u.uCorners, 0);
      gl.uniform1i(u.uMaskType, s.mask);
      gl.uniform1f(u.uMask, s.maskStrength);
      gl.uniform1f(u.uBloom, s.bloom);
      gl.uniform1f(u.uBrightness, s.brightness);
      gl.uniform1f(u.uNoise, s.noise);
      gl.uniform1f(u.uFlicker, reduce ? 0 : s.flicker);
      gl.uniform1f(u.uInterference, s.interference);
      gl.uniform1f(u.uVignette, s.vignette);
      gl.uniform1f(u.uShift, s.rgbShift);
      gl.uniform1f(u.uWarm, warm);
      gl.uniform1f(u.uFocus, focus);
      gl.uniform1f(u.uStatic, staticNoise);
      gl.uniform1f(u.uRoll, roll);
      gl.uniform1f(u.uTear, tear);
      gl.uniform1f(u.uGain, gain);
      gl.uniform4f(u.uMagnet, state.magnet[0], 1 - state.magnet[1], state.magnet[4] * s.mouseStrength * 2, 0.24);
      gl.uniform1f(u.uPurity, s.mask > 0 ? 1 : 0);
      draw(null, state.width, state.height);
    };

    const tick = now => {
      requestAnimationFrame(tick);
      if (document.hidden || state.lost) { state.last = now; return; }
      const interval = 1000 / s.fps;
      if (state.last && now - state.last < interval - 1) return;
      const dt = state.last ? Math.min((now - state.last) / 1000, 0.1) : 1 / 60;
      state.last = now;
      state.clock += dt;
      if (state.introAt < 0) state.introAt = state.clock;
      if (!reduce) state.time += dt * s.speed;

      const m = state.magnet, omega = TAU / 0.3;
      for (let i = 0; i < 2; i++) {
        const accel = -omega * omega * (m[i] - state.pointer[i]) - 2 * omega * m[2 + i];
        m[2 + i] += accel * dt;
        m[i] += m[2 + i] * dt;
      }
      m[4] += (state.magnetGoal - m[4]) * (1 - Math.exp(-dt / 0.18));
      resize();
      render(dt);
    };

    window.addEventListener('pointermove', e => {
      const r = container.getBoundingClientRect();
      const x = (e.clientX - r.left) / Math.max(r.width, 1);
      const y = (e.clientY - r.top) / Math.max(r.height, 1);
      const inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
      if (inside) {
        if (state.magnetGoal === 0 && state.magnet[4] < 0.02) {
          state.magnet[0] = x; state.magnet[1] = y; state.magnet[2] = 0; state.magnet[3] = 0;
        }
        state.pointer = [x, y];
      }
      state.magnetGoal = inside ? 1 : 0;
    }, { passive: true });

    window.addEventListener('pointerdown', e => {
      if (e.button !== 0 || reduce) return;
      if (e.target instanceof Element && e.target.closest('a,button,input,textarea,select,label,[role="button"]')) return;
      if (state.flipAt >= 0) return;
      state.flipAt = state.clock;
      state.flipped = false;
    });

    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); state.lost = true; });
    window.setCRTColor = hex => { s.ink = parseHex(hex, s.ink); };
    resize();
    requestAnimationFrame(tick);
  };
})();
