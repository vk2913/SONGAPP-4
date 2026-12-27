/* Musical NeonGlyphs WebGL2 overlay (adapted from React Bits NeonGlyphs for zero-dependency vanilla JS) */
(function () {
  const MAX_COLORS = 8;
  const MAX_CLICKS = 4;
  const MAX_STEPS = 44;
  const INTRO_SECONDS = 2.0;
  const CLICK_SECONDS = 1.6;
  const ATLAS_CELL = 64;
  const ATLAS_COLUMNS = 8;

  const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const SCENE = `#version 300 es
precision highp float;
uniform sampler2D uAtlas;
uniform vec2 uRes;
uniform vec2 uAtlasGrid;
uniform float uCount;
uniform float uCell;
uniform mat3 uBasis;
uniform float uFocal;
uniform float uDepth;
uniform float uTime;
uniform float uGlyphTime;
uniform float uDensity;
uniform float uFlicker;
uniform float uBrightness;
uniform vec3 uColors[${MAX_COLORS}];
uniform float uColorCount;
uniform vec4 uHover;
uniform vec4 uClicks[${MAX_CLICKS}];
uniform float uIntro;
uniform float uOpacity;
uniform sampler2D uMaskTex;
uniform float uHasMask;
out vec4 outColor;

float h21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float h31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
vec3 pick(float h) {
  return uColors[int(min(floor(h * uColorCount), uColorCount - 1.0))];
}
float glyph(float id, vec2 local, float lod) {
  vec2 q = (floor(clamp(local, 0.0, 0.999) * 14.0) + 0.5) / 14.0;
  float index = min(floor(id * uCount), uCount - 1.0);
  float col = mod(index, uAtlasGrid.x);
  float row = floor(index / uAtlasGrid.x);
  vec2 uv = vec2((col + q.x) / uAtlasGrid.x, (row + 1.0 - q.y) / uAtlasGrid.y);
  return textureLod(uAtlas, uv, lod).a;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 p = (frag - 0.5 * uRes) / uRes.y;
  vec3 rd = normalize(vec3(p, -uFocal));
  vec3 U = uBasis[0], V = uBasis[1], N = uBasis[2];
  vec3 C = vec3(0.0, 0.0, -uFocal);
  float half_ = 0.5 * uDepth * uCell;
  float dn = dot(rd, N), cn = dot(C, N);
  float tNear = 0.0, tFar = 40.0 * uFocal;
  if (abs(dn) > 1e-5) {
    float ta = (cn - half_) / dn, tb = (cn + half_) / dn;
    tNear = max(min(ta, tb), 0.0); tFar = max(ta, tb);
  } else if (abs(cn) > half_) { outColor = vec4(0.0); return; }
  if (tFar <= tNear) { outColor = vec4(0.0); return; }

  float stepLen = 0.5 * uCell;
  float count = min(ceil((tFar - tNear) / stepLen), ${MAX_STEPS.toFixed(1)});
  vec3 right = normalize(cross(rd, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, rd);
  float jitter = fract(52.9829189 * fract(dot(frag, vec2(0.06711056, 0.00583715))));
  float t = tNear + stepLen * jitter;
  vec3 P0 = rd * t - C;
  vec3 L = vec3(dot(P0, U), dot(P0, V), dot(P0, N)) / uCell;
  vec3 dL = vec3(dot(rd, U), dot(rd, V), dot(rd, N)) * 0.5;
  float depthScale = uFocal * uRes.y * uCell / max(-rd.z, 0.05);
  vec3 flow = vec3(0.9 * sin(uTime * 0.05), uTime * 0.22, 0.6 * sin(uTime * 0.037));
  vec3 accum = vec3(0.0);

  for (int i = 0; i < ${MAX_STEPS}; i++) {
    if (float(i) >= count) break;
    float tt = t + float(i) * stepLen;
    float layer = floor(L.z);
    vec3 Lp = L + vec3(h21(vec2(layer, 5.3)), h21(vec2(layer, 8.1)), 0.0) - flow;
    vec3 cell = floor(Lp);
    float appear = clamp((uIntro - abs(cell.x) * 0.012 - abs(cell.y) * 0.016 - h31(cell + 19.0) * 0.7) / 0.35, 0.0, 1.0);
    if (appear > 0.0) {
      float cycle = uTime * (0.06 + 0.07 * h31(cell + 2.7)) + h31(cell + 4.9);
      float slot = floor(cycle), phase = cycle - slot;
      vec3 id = cell + slot * 31.0;
      bool present = h31(id + 13.7) < uDensity;
      float power = present ? (1.0 + 1.4 * h31(id + 9.0)) * smoothstep(0.0, 0.2, phase) * (1.0 - smoothstep(0.7, 1.0, phase)) : 0.0;
      vec3 color = pick(h31(id + 3.0));
      float rate = 3.0;
      if (uHover.w > 0.001) {
        vec2 hv = (cell.xy + 0.5 - uHover.xy) / uHover.z;
        float w = exp(-dot(hv, hv)) * uHover.w;
        if (present) { power *= 1.0 + 1.1 * w; rate += 8.0 * w; }
      }
      for (int c = 0; c < ${MAX_CLICKS}; c++) {
        vec4 click = uClicks[c];
        if (click.w <= 0.0) continue;
        float reach = length(cell.xy + 0.5 - click.xy) - click.z * 16.0;
        float fade = 1.0 - click.z / ${CLICK_SECONDS.toFixed(1)};
        float ring = exp(-reach * reach / 5.0) * fade * fade;
        if (ring > 0.03 && present) { power *= 1.0 + 2.2 * ring; color = mix(color, vec3(1.0), 0.35 * ring); }
      }
      if (present && power > 0.001) {
        vec3 bob = 0.1 * sin(uTime * (0.4 + 0.5 * vec3(h31(id + 1.1), h31(id + 2.2), h31(id + 3.3))) + 6.2831 * vec3(h31(id + 4.4), h31(id + 5.5), h31(id + 6.6)));
        vec3 offset = (Lp - cell - 0.5 - bob) / 0.8;
        vec3 world = U * offset.x + V * offset.y + N * offset.z;
        vec2 local = vec2(dot(world, right), dot(world, up)) + 0.5;
        if (local.x > 0.0 && local.x < 1.0 && local.y > 0.0 && local.y < 1.0) {
          float pixels = depthScale / tt * 0.8;
          float lod = clamp(log2(64.0 / max(pixels, 1.0)), 2.0, 6.0);
          float seedHash = h31(id + 11.0);
          float charId = h31(id * 1.31 + floor(uGlyphTime * rate + seedHash * 9.0) * 17.17);
          float ink = glyph(charId, local, lod);
          float cover = smoothstep(0.22, 0.45, ink) * ink;
          if (cover > 0.0) {
            float beat = floor(uTime * 3.0 + seedHash * 3.0);
            if (h31(id * 0.73 + beat * 9.13) > 1.0 - uFlicker) { power *= 3.5; color = mix(color, vec3(1.0), 0.3); }
            float fog = exp(-tt / uCell * 0.009);
            accum += color * cover * power * appear * fog * smoothstep(1.5, 4.0, pixels);
          }
        }
      }
    }
    L += dL;
  }
  vec3 col = accum * 0.36 * uBrightness;
  vec2 uv = frag / uRes;
  float fx = smoothstep(0.0, 0.16, uv.x) * smoothstep(1.0, 0.84, uv.x);
  float fy = smoothstep(0.0, 0.16, uv.y) * smoothstep(1.0, 0.84, uv.y);
  float edgeMask = fx * fy;
  if (uHasMask > 0.5) {
    float crtLum = dot(texture(uMaskTex, uv).rgb, vec3(0.299, 0.587, 0.114));
    edgeMask *= 1.0 - smoothstep(0.055, 0.14, crtLum);
  }
  col *= edgeMask;
  float alpha = clamp(max(max(col.r, col.g), col.b), 0.0, 1.0);
  outColor = vec4(col, alpha) * uOpacity;
}`;

  const planeBasis = (tilt, turn) => {
    const a = (tilt * Math.PI) / 180, b = (turn * Math.PI) / 180;
    const pitch = v => [v[0], v[1] * Math.cos(a) + v[2] * Math.sin(a), -v[1] * Math.sin(a) + v[2] * Math.cos(a)];
    const yaw = v => [v[0] * Math.cos(b) + v[2] * Math.sin(b), v[1], -v[0] * Math.sin(b) + v[2] * Math.cos(b)];
    const apply = v => yaw(pitch(v));
    return [apply([1, 0, 0]), apply([0, 1, 0]), apply([0, 0, 1])];
  };

  window.initNeonGlyphs = function (container, opts = {}) {
    if (!container) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'neon-glyphs-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    const gl = canvas.getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'default'
    });
    if (!gl) { canvas.remove(); return; }

    const compile = (type, src) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { gl.deleteShader(s); return null; }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX), fs = compile(gl.FRAGMENT_SHADER, SCENE);
    if (!vs || !fs) { canvas.remove(); return; }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.remove(); return; }

    const u = {};
    ['uAtlas', 'uRes', 'uAtlasGrid', 'uCount', 'uCell', 'uBasis', 'uFocal', 'uDepth', 'uTime', 'uGlyphTime',
     'uDensity', 'uFlicker', 'uBrightness', 'uColors', 'uColorCount', 'uHover', 'uClicks', 'uIntro', 'uOpacity',
     'uMaskTex', 'uHasMask'
    ].forEach(n => { u[n] = gl.getUniformLocation(prog, n); });

    const maskCanvas = opts.maskCanvas || null;
    const maskTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const chars = [...(opts.characters || '♪♫♬♩♭♯𝄞')];
    const cols = Math.min(ATLAS_COLUMNS, chars.length), rows = Math.ceil(chars.length / cols);
    const ac = document.createElement('canvas');
    ac.width = ATLAS_CELL * cols; ac.height = ATLAS_CELL * rows;
    const actx = ac.getContext('2d');
    if (actx) {
      actx.font = `600 ${Math.round(ATLAS_CELL * 0.72)}px system-ui, -apple-system, sans-serif`;
      actx.textAlign = 'center'; actx.textBaseline = 'middle'; actx.fillStyle = '#fff';
      chars.forEach((ch, idx) => actx.fillText(ch, (idx % cols) * ATLAS_CELL + ATLAS_CELL / 2, Math.floor(idx / cols) * ATLAS_CELL + ATLAS_CELL / 2 + 2));
    }
    const atlasTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, ac);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const palette = (opts.colors || ['#C6FF00', '#4C8DFF', '#c755f7', '#6fd6f7']).slice(0, MAX_COLORS);
    const colorData = new Float32Array(MAX_COLORS * 3);
    palette.forEach((hex, idx) => {
      const n = parseInt(hex.replace('#', ''), 16);
      colorData.set([((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255], idx * 3);
    });

    const vao = gl.createVertexArray();
    const clickData = new Float32Array(MAX_CLICKS * 4);
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const s = {
      cellSize: opts.cellSize ?? 22, depth: opts.depth ?? 8, tilt: opts.tilt ?? 34, turn: opts.turn ?? -10,
      perspective: opts.perspective ?? 58, sway: opts.sway ?? 0.55, speed: opts.speed ?? 0.14,
      density: opts.density ?? 0.075, flicker: opts.flicker ?? 0.3, scramble: opts.scramble ?? 0.35,
      brightness: opts.brightness ?? 1.05, opacity: opts.opacity ?? 0.62
    };
    const state = {
      time: 0, glyphTime: 0, clock: 0, intro: reduce ? INTRO_SECONDS : 0, width: 1, height: 1,
      pointer: { x: 0, y: 0, inside: false }, hover: { x: 0, y: 0, presence: 0 },
      lean: { x: 0, y: 0 }, clicks: [], last: 0, lost: false
    };

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.round(container.clientWidth * ratio));
      const h = Math.max(1, Math.round(container.clientHeight * ratio));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      state.width = w; state.height = h;
    };

    const tick = now => {
      requestAnimationFrame(tick);
      if (document.hidden || state.lost) { state.last = now; return; }
      const dt = state.last ? Math.min(0.05, (now - state.last) / 1000) : 0;
      state.last = now;
      if (!reduce) {
        state.clock += dt; state.intro += dt;
        state.time += dt * s.speed; state.glyphTime += dt * s.scramble;
        state.clicks = state.clicks.filter(c => state.clock - c.start < CLICK_SECONDS);
      }
      const tilt = s.tilt + s.sway * 4 * Math.sin(state.clock * 0.17 + 1.1) + state.lean.y;
      const turn = s.turn + s.sway * 9 * Math.sin(state.clock * 0.11) + state.lean.x;
      const [U, V, N] = planeBasis(tilt, turn);
      const focal = 1 / Math.tan((s.perspective * Math.PI) / 180 / 2);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.uniform1i(u.uAtlas, 0);
      if (maskCanvas && maskCanvas.width > 0 && maskCanvas.height > 0) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, maskTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, maskCanvas);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.uniform1i(u.uMaskTex, 1);
        gl.uniform1f(u.uHasMask, 1);
      } else {
        gl.uniform1f(u.uHasMask, 0);
      }
      gl.uniform2f(u.uRes, canvas.width, canvas.height);
      gl.uniform2f(u.uAtlasGrid, cols, rows);
      gl.uniform1f(u.uCount, chars.length);
      gl.uniform1f(u.uCell, s.cellSize / state.height);
      gl.uniformMatrix3fv(u.uBasis, false, [...U, ...V, ...N]);
      gl.uniform1f(u.uFocal, focal);
      gl.uniform1f(u.uDepth, s.depth);
      gl.uniform1f(u.uTime, state.time);
      gl.uniform1f(u.uGlyphTime, state.glyphTime);
      gl.uniform1f(u.uDensity, s.density);
      gl.uniform1f(u.uFlicker, s.flicker * 0.07);
      gl.uniform1f(u.uBrightness, s.brightness);
      gl.uniform3fv(u.uColors, colorData);
      gl.uniform1f(u.uColorCount, palette.length);
      gl.uniform4f(u.uHover, state.hover.x, state.hover.y, 5.5, state.hover.presence);
      clickData.fill(0);
      state.clicks.forEach((c, idx) => { clickData[idx * 4] = c.x; clickData[idx * 4 + 1] = c.y; clickData[idx * 4 + 2] = state.clock - c.start; clickData[idx * 4 + 3] = 1; });
      gl.uniform4fv(u.uClicks, clickData);
      gl.uniform1f(u.uIntro, state.intro);
      gl.uniform1f(u.uOpacity, s.opacity);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    };

    new ResizeObserver(resize).observe(container);
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); state.lost = true; });
    resize();
    requestAnimationFrame(tick);
  };
})();
