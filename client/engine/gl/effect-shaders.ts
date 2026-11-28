// GLSL implementations of every effect shader referenced by the effect presets.
// Each shader defines `vec4 effect(vec2 uv)` returning premultiplied colour.
// Parameters arrive in uP[] and are addressed through generated P_<name> macros.

export interface EffectShaderDef {
  names: string[];
  defaults?: Record<string, number>;
  body: string;
}

const S = (names: string[], body: string, defaults: Record<string, number> = {}): EffectShaderDef => ({ names, body, defaults });

export const EFFECT_SHADERS: Record<string, EffectShaderDef> = {
  look: S(["amount", "exposure", "contrast", "sat", "temp", "tint", "fade", "shadowHue", "highlightHue", "split", "vignette", "grain"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec3 col = unpm(c);
  col *= pow(2.0, P_exposure);
  col = (col - 0.5) * (1.0 + P_contrast) + 0.5;
  col += vec3(P_temp * 0.08, P_tint * 0.06 - P_temp * 0.01, -P_temp * 0.08);
  float l = luma(col);
  col = mix(vec3(l), col, 1.0 + P_sat);
  vec3 sh = hsv2rgb(vec3(P_shadowHue / 360.0, 0.6, 0.5));
  vec3 hi = hsv2rgb(vec3(P_highlightHue / 360.0, 0.6, 0.5));
  col += (sh - 0.5) * P_split * 0.25 * (1.0 - smoothstep(0.0, 0.5, l));
  col += (hi - 0.5) * P_split * 0.25 * smoothstep(0.5, 1.0, l);
  col = mix(col, col * (1.0 - P_fade) + P_fade * 0.5 * vec3(0.95, 0.93, 0.9), P_fade > 0.0 ? 1.0 : 0.0);
  float d = distance(uv, vec2(0.5)); col *= 1.0 - P_vignette * smoothstep(0.3, 0.85, d);
  col += (hash(uv * uRes + uTime * 61.0) - 0.5) * P_grain * 0.25;
  return mix(c, pm(col, c.a), P_amount);
}`, { amount: 1 }),

  mono: S(["amount", "contrast", "filter"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec3 col = unpm(c);
  vec3 f = hsv2rgb(vec3(P_filter / 360.0, 0.35, 1.0));
  float l = dot(col, normalize(f) * 0.577 + vec3(0.2126, 0.7152, 0.0722) * 0.5) ;
  l = (l - 0.5) * (1.0 + P_contrast) + 0.5;
  return mix(c, pm(vec3(l), c.a), P_amount);
}`),

  duotone: S(["amount", "r1", "g1", "b1", "r2", "g2", "b2"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); float l = luma(unpm(c));
  vec3 col = mix(vec3(P_r1, P_g1, P_b1), vec3(P_r2, P_g2, P_b2), l);
  return mix(c, pm(col, c.a), P_amount);
}`),

  isolate: S(["hue", "range", "amount"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec3 col = unpm(c); vec3 h = rgb2hsv(col);
  float d = abs(h.x - P_hue / 360.0); d = min(d, 1.0 - d);
  float keep = 1.0 - smoothstep(P_range, P_range + 0.06, d);
  keep *= smoothstep(0.08, 0.25, h.y);
  vec3 g = vec3(luma(col));
  return mix(c, pm(mix(g, col, keep), c.a), P_amount);
}`),

  invert: S(["amount"], `vec4 effect(vec2 uv) { vec4 c = texture(uTex, uv); return mix(c, pm(1.0 - unpm(c), c.a), P_amount); }`),

  posterize: S(["levels", "amount"], `
vec4 effect(vec2 uv) { vec4 c = texture(uTex, uv); float n = max(2.0, P_levels); vec3 col = floor(unpm(c) * n + 0.5) / n; return mix(c, pm(col, c.a), P_amount); }`),

  hueshift: S(["hue", "cycle"], `
vec4 effect(vec2 uv) { vec4 c = texture(uTex, uv); return pm(hueRotate(unpm(c), P_hue + uTime * P_cycle * 120.0), c.a); }`),

  colormap: S(["amount", "noise", "map"], `
vec3 thermal(float t) { return clamp(vec3(smoothstep(0.3, 0.7, t) + smoothstep(0.85, 1.0, t), smoothstep(0.5, 0.9, t) , smoothstep(0.0, 0.3, t) - smoothstep(0.4, 0.6, t) + smoothstep(0.9, 1.0, t)), 0.0, 1.0); }
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); float l = luma(unpm(c)); vec3 col;
  if (P_map < 0.5) col = thermal(l);
  else if (P_map < 1.5) { col = vec3(0.1, 1.0, 0.25) * (l * 1.6) + (hash(uv * uRes + uTime * 50.0) - 0.5) * P_noise; col *= 1.0 - smoothstep(0.35, 0.75, distance(uv, vec2(0.5))); }
  else { vec3 s = unpm(c); col = vec3(s.g * 1.2, s.r * 0.6, s.b * 0.8); col = mix(vec3(luma(col)), col, 1.4) + vec3(0.15, 0.0, 0.05); }
  return mix(c, pm(col, c.a), P_amount);
}`),

  blur: S(["radius"], `
vec4 effect(vec2 uv) {
  vec4 acc = vec4(0.0); float wsum = 0.0; vec2 px = 1.0 / uRes;
  for (int i = 0; i < 48; i++) {
    float fi = float(i); float r = sqrt((fi + 0.5) / 48.0); float a = fi * 2.39996323;
    vec2 o = vec2(cos(a), sin(a)) * r * P_radius;
    float w = exp(-r * r * 2.0);
    acc += texture(uTex, uv + o * px) * w; wsum += w;
  }
  return acc / wsum;
}`),

  dirblur: S(["length", "angle"], `
vec4 effect(vec2 uv) {
  vec2 dir = vec2(cos(radians(P_angle)), sin(radians(P_angle))) * P_length / uRes;
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 32; i++) { float t = float(i) / 31.0 - 0.5; acc += texture(uTex, uv + dir * t); }
  return acc / 32.0;
}`),

  spinblur: S(["angle", "cx", "cy"], `
vec4 effect(vec2 uv) {
  vec2 c = vec2(P_cx, 1.0 - P_cy); vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 d = (uv - c) * asp;
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 32; i++) { float t = (float(i) / 31.0 - 0.5) * radians(P_angle); acc += texture(uTex, c + rot2(d, t) / asp); }
  return acc / 32.0;
}`),

  zoomblur: S(["strength", "cx", "cy"], `
vec4 effect(vec2 uv) {
  vec2 c = vec2(P_cx, 1.0 - P_cy); vec4 acc = vec4(0.0);
  for (int i = 0; i < 32; i++) { float s = 1.0 - P_strength * float(i) / 31.0; acc += texture(uTex, c + (uv - c) * s); }
  return acc / 32.0;
}`),

  lensblur: S(["radius", "bokeh"], `
vec4 effect(vec2 uv) {
  vec4 acc = vec4(0.0); float wsum = 0.0; vec2 px = 1.0 / uRes;
  for (int i = 0; i < 64; i++) {
    float fi = float(i); float r = sqrt((fi + 0.5) / 64.0); float a = fi * 2.39996323;
    vec4 s = texture(uTex, uv + vec2(cos(a), sin(a)) * r * P_radius * px);
    float w = 1.0 + pow(luma(unpm(s)), 4.0) * P_bokeh * 8.0;
    acc += s * w; wsum += w;
  }
  return acc / wsum;
}`),

  tiltshift: S(["radius", "focus", "band"], `
vec4 effect(vec2 uv) {
  float d = abs(uv.y - (1.0 - P_focus)); float amt = smoothstep(P_band, P_band + 0.25, d);
  vec4 acc = vec4(0.0); float wsum = 0.0; vec2 px = 1.0 / uRes;
  for (int i = 0; i < 32; i++) { float fi = float(i); float r = sqrt((fi + 0.5) / 32.0); float a = fi * 2.39996323; vec2 o = vec2(cos(a), sin(a)) * r * P_radius * amt; float w = exp(-r * r * 2.0); acc += texture(uTex, uv + o * px) * w; wsum += w; }
  return acc / wsum;
}`),

  vigblur: S(["radius", "size"], `
vec4 effect(vec2 uv) {
  float amt = smoothstep(P_size * 0.5, P_size * 0.5 + 0.35, distance(uv, vec2(0.5)));
  vec4 acc = vec4(0.0); float wsum = 0.0; vec2 px = 1.0 / uRes;
  for (int i = 0; i < 32; i++) { float fi = float(i); float r = sqrt((fi + 0.5) / 32.0); float a = fi * 2.39996323; vec2 o = vec2(cos(a), sin(a)) * r * P_radius * amt; float w = exp(-r * r * 2.0); acc += texture(uTex, uv + o * px) * w; wsum += w; }
  return acc / wsum;
}`),

  frost: S(["amount"], `
vec4 effect(vec2 uv) { vec2 o = (vec2(hash(uv * uRes), hash(uv * uRes + 7.1)) - 0.5) * P_amount / uRes; return texture(uTex, uv + o); }`),

  glitch: S(["amount", "speed"], `
vec4 effect(vec2 uv) {
  float t = floor(uTime * 12.0 * max(0.1, P_speed));
  float band = floor(uv.y * 24.0 + hash1(t) * 10.0);
  float on = step(1.0 - P_amount * 0.45, hash(vec2(band, t)));
  float shift = (hash(vec2(band * 1.7, t)) - 0.5) * 0.12 * P_amount * on;
  vec2 u = uv + vec2(shift, 0.0);
  float sp = 0.01 * P_amount * (on + 0.3);
  vec4 r = texture(uTex, u + vec2(sp, 0.0)); vec4 g = texture(uTex, u); vec4 b = texture(uTex, u - vec2(sp, 0.0));
  vec4 c = vec4(r.r, g.g, b.b, g.a);
  float block = step(1.0 - P_amount * 0.08, hash(floor(uv * vec2(16.0, 9.0)) + t));
  c.rgb = mix(c.rgb, c.rgb.gbr, block);
  return c;
}`),

  rgbsplit: S(["offset", "angle"], `
vec4 effect(vec2 uv) {
  vec2 d = vec2(cos(radians(P_angle)), sin(radians(P_angle))) * P_offset / uRes;
  vec4 g = texture(uTex, uv);
  return vec4(texture(uTex, uv + d).r, g.g, texture(uTex, uv - d).b, g.a);
}`),

  chromab: S(["amount"], `
vec4 effect(vec2 uv) {
  vec2 d = (uv - 0.5) * P_amount; vec4 g = texture(uTex, uv);
  return vec4(texture(uTex, uv + d).r, g.g, texture(uTex, uv - d).b, g.a);
}`),

  wave: S(["amp", "freq", "speed"], `
vec4 effect(vec2 uv) { return texture(uTex, uv + vec2(sin(uv.y * P_freq + uTime * P_speed * 4.0) * P_amp, 0.0)); }`),

  ripple: S(["amp", "freq", "speed"], `
vec4 effect(vec2 uv) {
  vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 d = (uv - 0.5) * asp; float r = length(d);
  vec2 off = r > 0.0 ? normalize(d) * sin(r * P_freq - uTime * P_speed * 6.0) * P_amp : vec2(0.0);
  return texture(uTex, uv + off / asp);
}`),

  pixelate: S(["size"], `
vec4 effect(vec2 uv) { vec2 cell = max(1.0, P_size) / uRes; return texture(uTex, (floor(uv / cell) + 0.5) * cell); }`),

  vhs: S(["amount", "speed", "tape"], `
vec4 effect(vec2 uv) {
  float t = uTime * max(0.1, P_speed);
  float jitter = (vnoise(vec2(uv.y * 40.0, t * 8.0)) - 0.5) * 0.006 * P_amount;
  float track = smoothstep(0.0, 0.02, abs(fract(uv.y - t * 0.15) - 0.5) - 0.47) ;
  vec2 u = uv + vec2(jitter + (1.0 - track) * 0.02 * P_amount, 0.0);
  vec4 g = texture(uTex, u);
  float bleed = 0.004 * P_amount;
  vec3 col = vec3(texture(uTex, u + vec2(bleed, 0.0)).r, unpm(g).g, texture(uTex, u - vec2(bleed, 0.0)).b);
  col = unpm(vec4(col, 1.0));
  col *= 0.92 + 0.08 * sin(uv.y * uRes.y * 1.5);
  col += (hash(uv * uRes + t * 40.0) - 0.5) * 0.12 * P_amount;
  col = mix(col, vec3(luma(col)) * vec3(1.05, 0.98, 1.1), 0.2 * P_amount);
  if (P_tape > 0.5) col.rgb *= vec3(1.06, 0.97, 1.02);
  return pm(col, g.a);
}`),

  noise: S(["amount", "mono"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec2 p = uv * uRes + floor(uTime * 24.0) * 17.0;
  vec3 n = P_mono > 0.5 ? vec3(hash(p)) : vec3(hash(p), hash(p + 3.1), hash(p + 7.7));
  return pm(unpm(c) + (n - 0.5) * P_amount, c.a);
}`),

  displace: S(["amount", "scale", "speed"], `
vec4 effect(vec2 uv) { float t = uTime * P_speed; vec2 n = vec2(fbm(uv * P_scale + t), fbm(uv * P_scale - t + 4.3)) - 0.5; return texture(uTex, uv + n * P_amount * 2.0); }`),

  fisheye: S(["amount"], `
vec4 effect(vec2 uv) { vec2 d = uv - 0.5; float r = length(d); float k = P_amount; vec2 u = 0.5 + d * (1.0 + k * r * r * 2.0) / (1.0 + k * 0.5); return texture(uTex, u); }`),

  twirl: S(["angle", "radius"], `
vec4 effect(vec2 uv) {
  vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 d = (uv - 0.5) * asp; float r = length(d);
  float f = max(0.0, 1.0 - r / max(0.01, P_radius));
  return texture(uTex, 0.5 + rot2(d, P_angle * f * f) / asp);
}`),

  mirror: S(["mode"], `
vec4 effect(vec2 uv) {
  vec2 u = uv;
  if (P_mode < 0.5) u.x = u.x > 0.5 ? 1.0 - u.x : u.x;
  else if (P_mode < 1.5) u.x = u.x < 0.5 ? 1.0 - u.x : u.x;
  else if (P_mode < 2.5) u.y = u.y < 0.5 ? 1.0 - u.y : u.y;
  else u = abs(u - 0.5) * -1.0 + 0.5;
  return texture(uTex, u);
}`),

  kaleido: S(["segments", "rotation", "speed"], `
vec4 effect(vec2 uv) {
  vec2 asp = vec2(uRes.x / uRes.y, 1.0); vec2 d = (uv - 0.5) * asp;
  float a = atan(d.y, d.x) + radians(P_rotation) + uTime * P_speed; float r = length(d);
  float seg = 6.28318 / max(2.0, P_segments); a = mod(a, seg); a = abs(a - seg * 0.5);
  return texture(uTex, 0.5 + vec2(cos(a), sin(a)) * r / asp);
}`),

  tvroll: S(["amount", "speed"], `
vec4 effect(vec2 uv) {
  float t = uTime * P_speed; float roll = fract(t * 0.2) * P_amount;
  vec2 u = vec2(uv.x + sin(uv.y * 30.0 + t * 10.0) * 0.003 * P_amount, fract(uv.y + roll));
  vec4 c = texture(uTex, u); float bar = smoothstep(0.0, 0.05, abs(fract(uv.y + t * 0.3) - 0.5));
  return pm(unpm(c) * mix(1.0, 0.75 + 0.25 * bar, P_amount), c.a);
}`),

  shake: S(["amount", "speed"], `
vec4 effect(vec2 uv) { float t = uTime * 20.0 * max(0.1, P_speed); vec2 o = (vec2(vnoise(vec2(t, 1.3)), vnoise(vec2(5.7, t))) - 0.5) * P_amount * 2.0; return texture(uTex, (uv - 0.5) / (1.0 + P_amount * 2.0) + 0.5 + o); }`),

  flare: S(["x", "y", "amount", "warm"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 L = vec2(P_x, 1.0 - P_y); vec2 d = (uv - L) * asp;
  float core = 0.02 / (dot(d, d) * 40.0 + 0.02);
  float streak = 0.012 / (abs(d.y) * 30.0 + 0.012) * smoothstep(0.8, 0.0, abs(d.x));
  vec3 tint = P_warm > 0.5 ? vec3(1.0, 0.75, 0.45) : vec3(0.85, 0.9, 1.0);
  vec3 add = tint * (core + streak * 0.35);
  vec2 axis = vec2(0.5) - L;
  for (int i = 1; i < 6; i++) { vec2 g = L + axis * (float(i) * 0.38); float r = 0.02 + float(i) * 0.012; float ring = smoothstep(r, r * 0.6, length((uv - g) * asp)); add += hsv2rgb(vec3(float(i) * 0.17, 0.5, 0.25)) * ring; }
  return pm(unpm(c) + add * P_amount, max(c.a, clamp(luma(add) * P_amount, 0.0, 1.0)));
}`),

  glow: S(["threshold", "radius", "amount", "soft"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec3 acc = vec3(0.0); float wsum = 0.0; vec2 px = 1.0 / uRes;
  for (int i = 0; i < 40; i++) {
    float fi = float(i); float r = sqrt((fi + 0.5) / 40.0); float a = fi * 2.39996323;
    vec3 s = unpm(texture(uTex, uv + vec2(cos(a), sin(a)) * r * P_radius * 2.0 * px));
    float b = max(0.0, luma(s) - P_threshold) / max(0.01, 1.0 - P_threshold);
    float w = exp(-r * r * 2.5); acc += s * b * w; wsum += w;
  }
  vec3 g = acc / wsum; vec3 base = unpm(c);
  vec3 col = P_soft > 0.5 ? 1.0 - (1.0 - base) * (1.0 - g * P_amount * 1.5) : base + g * P_amount * 1.5;
  return pm(col, c.a);
}`),

  lightleak: S(["amount", "speed", "hue"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); float t = uTime * P_speed;
  float n = fbm(uv * vec2(1.5, 1.0) + vec2(t * 0.3, t * 0.1));
  float m = smoothstep(0.35, 0.9, n) * smoothstep(1.2, 0.2, uv.x + sin(t) * 0.2);
  vec3 leak = hsv2rgb(vec3(P_hue / 360.0 + n * 0.08, 0.75, 1.0));
  vec3 col = 1.0 - (1.0 - unpm(c)) * (1.0 - leak * m * P_amount);
  return pm(col, c.a);
}`),

  godrays: S(["x", "y", "amount", "decay", "fogged"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec2 L = vec2(P_x, 1.0 - P_y); vec2 d = (uv - L) / 48.0;
  vec2 p = uv; float decay = P_decay > 0.0 ? P_decay : 0.95; float w = 1.0; vec3 acc = vec3(0.0);
  for (int i = 0; i < 48; i++) { p -= d; vec3 s = unpm(texture(uTex, clamp(p, 0.0, 1.0))); acc += smoothstep(0.55, 1.0, luma(s)) * s * w; w *= decay; }
  acc /= 48.0;
  vec3 col = unpm(c) + acc * P_amount * 3.0;
  if (P_fogged > 0.5) col = mix(col, col + vec3(0.08, 0.07, 0.05), P_amount);
  return pm(col, c.a);
}`),

  strobe: S(["amount", "rate", "smooth"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); float ph = fract(uTime * P_rate);
  float f = P_smooth > 0.5 ? 0.5 + 0.5 * sin(ph * 6.28318) : step(ph, 0.15);
  return pm(mix(unpm(c), vec3(1.0), f * P_amount), c.a);
}`),

  neon: S(["hue", "amount"], `
vec4 effect(vec2 uv) {
  vec2 px = 1.0 / uRes; vec4 c = texture(uTex, uv);
  float gx = luma(unpm(texture(uTex, uv + vec2(px.x, 0.0)))) - luma(unpm(texture(uTex, uv - vec2(px.x, 0.0))));
  float gy = luma(unpm(texture(uTex, uv + vec2(0.0, px.y)))) - luma(unpm(texture(uTex, uv - vec2(0.0, px.y))));
  float e = clamp(length(vec2(gx, gy)) * 4.0, 0.0, 1.0);
  vec3 glow = hsv2rgb(vec3(P_hue / 360.0, 0.9, 1.0)) * e * 1.6;
  vec3 col = mix(unpm(c), unpm(c) * 0.25 + glow, P_amount);
  return pm(col, c.a);
}`),

  vignette: S(["amount", "size", "soft"], `
vec4 effect(vec2 uv) { vec4 c = texture(uTex, uv); vec2 asp = vec2(uRes.x / uRes.y, 1.0); float d = length((uv - 0.5) * asp) / length(asp * 0.5); float v = smoothstep(P_size, P_size - max(0.02, P_soft), d); return pm(unpm(c) * mix(1.0, v, P_amount), c.a); }`),

  grain: S(["amount", "size"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec2 p = floor(uv * uRes / max(0.5, P_size)); float n = hash(p + fract(uTime * 7.31) * 113.0) - 0.5;
  vec3 col = unpm(c); float l = luma(col); col += n * P_amount * (0.6 - abs(l - 0.5));
  return pm(col, c.a);
}`),

  oldfilm: S(["amount", "scratches", "dust", "flicker", "sepia", "weave"], `
vec4 effect(vec2 uv) {
  float t = uTime; float fr = floor(t * 18.0);
  vec2 u = uv;
  if (P_weave > 0.5) u += (vec2(hash1(fr), hash1(fr + 3.0)) - 0.5) * 0.004;
  vec4 c = texture(uTex, u); vec3 col = unpm(c);
  if (P_sepia > 0.0) { float l = luma(col); col = mix(col, vec3(l * 1.07, l * 0.94, l * 0.72), P_sepia); }
  if (P_flicker > 0.5) col *= 0.93 + 0.07 * hash1(fr * 1.7);
  if (P_scratches > 0.0) { for (int i = 0; i < 3; i++) { float x = hash1(fr + float(i) * 11.0); float w = 0.0015; float s = smoothstep(w, 0.0, abs(uv.x - x)) * step(0.4, hash1(fr * 3.0 + float(i))); col = mix(col, vec3(0.9), s * 0.6 * P_scratches); } }
  if (P_dust > 0.0) { float d = step(0.9985, hash(floor(uv * uRes / 3.0) + fr)); col = mix(col, vec3(0.05), d * P_dust); }
  col *= 1.0 - 0.35 * smoothstep(0.45, 0.85, distance(uv, vec2(0.5)));
  return mix(c, pm(col, c.a), P_amount);
}`),

  retrocam: S(["amount"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec3 col = unpm(c);
  col = (col - 0.5) * 0.9 + 0.5; col = mix(vec3(luma(col)), col, 0.75); col += vec3(0.06, 0.03, -0.04);
  col += (hash(uv * uRes + floor(uTime * 24.0)) - 0.5) * 0.08;
  col *= 1.0 - 0.45 * smoothstep(0.35, 0.8, distance(uv, vec2(0.5)));
  return mix(c, pm(col, c.a), P_amount);
}`),

  gateweave: S(["amount"], `
vec4 effect(vec2 uv) { float fr = floor(uTime * 24.0); vec2 o = vec2(sin(uTime * 1.7) * 0.002 + (hash1(fr) - 0.5) * 0.002, (hash1(fr + 5.0) - 0.5) * 0.003) * P_amount * 2.0; vec4 c = texture(uTex, uv + o); return pm(unpm(c) * (1.0 - (hash1(fr * 2.3) - 0.5) * 0.08 * P_amount), c.a); }`),

  filmburn: S(["amount", "speed"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); float t = uTime * P_speed;
  float n = fbm(uv * 3.0 + vec2(t * 0.6, -t * 0.4));
  float burn = smoothstep(0.55, 0.85, n + 0.25 * sin(t + uv.x * 3.0));
  vec3 fire = mix(vec3(1.0, 0.35, 0.05), vec3(1.0, 0.95, 0.7), smoothstep(0.75, 1.0, n));
  vec3 col = mix(unpm(c), fire, burn * P_amount);
  return pm(col, c.a);
}`),

  letterbox: S(["ratio", "opacity"], `
vec4 effect(vec2 uv) { vec4 c = texture(uTex, uv); float frameAsp = uRes.x / uRes.y; float h = clamp(frameAsp / max(1.0, P_ratio), 0.0, 1.0); float bar = step(0.5 + h * 0.5, uv.y) + step(uv.y, 0.5 - h * 0.5); return mix(c, vec4(0.0, 0.0, 0.0, 1.0), clamp(bar, 0.0, 1.0) * P_opacity); }`),

  crt: S(["amount"], `
vec4 effect(vec2 uv) {
  vec2 d = uv - 0.5; vec2 u = 0.5 + d * (1.0 + dot(d, d) * 0.25 * P_amount);
  if (u.x < 0.0 || u.x > 1.0 || u.y < 0.0 || u.y > 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
  vec4 c = texture(uTex, u); vec3 col = unpm(c);
  float m = mod(floor(uv.x * uRes.x), 3.0); vec3 mask = m < 1.0 ? vec3(1.0, 0.7, 0.7) : m < 2.0 ? vec3(0.7, 1.0, 0.7) : vec3(0.7, 0.7, 1.0);
  col *= mix(vec3(1.0), mask, 0.5 * P_amount); col *= 0.85 + 0.15 * sin(uv.y * uRes.y * 3.14159);
  return pm(col * 1.15, c.a);
}`),

  scanlines: S(["amount", "density"], `
vec4 effect(vec2 uv) { vec4 c = texture(uTex, uv); float s = 0.5 + 0.5 * sin(uv.y * P_density * 3.14159); return pm(unpm(c) * (1.0 - P_amount * (1.0 - s) * 0.8), c.a); }`),

  rain: S(["amount", "speed", "angle", "dense"], `
float rainLayer(vec2 uv, float scale, float t) {
  vec2 p = uv * vec2(scale, scale * 0.25); p.y += t * scale * 0.5; vec2 id = floor(p); vec2 f = fract(p);
  float h = hash(id); float x = fract(h * 13.7);
  float drop = smoothstep(0.03, 0.0, abs(f.x - x)) * smoothstep(0.0, 0.3, f.y) * smoothstep(1.0, 0.7, f.y);
  return drop * step(0.55 - 0.3 * P_dense, h);
}
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); float t = uTime * P_speed * 2.0;
  vec2 u = uv; u.x += u.y * tan(radians(P_angle)); u.y = 1.0 - u.y;
  float r = rainLayer(u, 60.0, t) * 0.6 + rainLayer(u + 0.3, 110.0, t * 1.3) * 0.4 + rainLayer(u + 0.7, 30.0, t * 0.8) * 0.8;
  vec3 col = unpm(c) * (1.0 - 0.15 * P_amount) + vec3(0.75, 0.8, 0.9) * r * P_amount;
  return pm(col, max(c.a, r * P_amount));
}`),

  snow: S(["amount", "speed", "dense"], `
float flakes(vec2 uv, float scale, float t) {
  vec2 p = uv * scale; p.y += t; p.x += sin(p.y * 0.7 + t) * 0.3; vec2 id = floor(p); vec2 f = fract(p) - 0.5;
  vec2 o = (vec2(hash(id), hash(id + 1.3)) - 0.5) * 0.6; float h = hash(id + 5.0);
  return smoothstep(0.12 * (0.4 + h), 0.0, length(f - o)) * step(0.6 - 0.35 * P_dense, h);
}
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); float t = uTime * P_speed * 1.5; vec2 u = vec2(uv.x * uRes.x / uRes.y, 1.0 - uv.y);
  float s = flakes(u, 8.0, t) + flakes(u + 0.5, 14.0, t * 1.4) * 0.7 + flakes(u + 0.2, 24.0, t * 1.9) * 0.5;
  vec3 col = unpm(c) + vec3(s) * P_amount;
  return pm(col, max(c.a, clamp(s * P_amount, 0.0, 1.0)));
}`),

  fog: S(["amount", "speed", "smoke"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); float t = uTime * P_speed;
  float n = fbm(uv * vec2(2.0, 3.0) + vec2(t * 0.15, t * 0.05)); float n2 = fbm(uv * 5.0 - vec2(t * 0.25, 0.0));
  float d = P_smoke > 0.5 ? smoothstep(0.4, 0.9, n * n2 * 2.0) : smoothstep(0.2, 0.9, n) * (0.6 + 0.4 * (1.0 - uv.y));
  vec3 fogc = P_smoke > 0.5 ? vec3(0.55) : vec3(0.82, 0.85, 0.9);
  vec3 col = mix(unpm(c), fogc, d * P_amount);
  return pm(col, max(c.a, d * P_amount));
}`),

  particles: S(["amount", "speed", "mode"], `
vec3 particleLayer(vec2 uv, float scale, float t, float mode) {
  vec2 dir = mode < 0.5 ? vec2(0.2, 0.1) : mode < 1.5 ? vec2(0.05, -0.6) : mode < 2.5 ? vec2(0.3, -1.2) : mode < 3.5 ? vec2(0.05, -0.08) : mode < 4.5 ? vec2(0.0, -0.15) : mode < 5.5 ? vec2(0.02, 0.0) : vec2(0.1, 0.05);
  vec2 p = uv * scale + dir * t * scale * 0.2; vec2 id = floor(p); vec2 f = fract(p) - 0.5;
  float h = hash(id); vec2 o = (vec2(h, hash(id + 2.7)) - 0.5) * 0.7;
  o += vec2(sin(t * (1.0 + h * 2.0) + h * 6.28), cos(t * (1.3 + h) + h * 3.0)) * 0.12;
  float sizeK = mode > 4.5 && mode < 5.5 ? 0.35 : mode > 1.5 && mode < 2.5 ? 0.04 : 0.08;
  float d = length(f - o); float core = smoothstep(sizeK * (0.5 + h), 0.0, d);
  float tw = mode > 5.5 ? 0.5 + 0.5 * sin(t * 4.0 + h * 40.0) : 1.0;
  vec3 col = mode < 0.5 ? vec3(0.9, 0.85, 0.75) : mode < 2.5 ? mix(vec3(1.0, 0.3, 0.0), vec3(1.0, 0.85, 0.3), h) : mode < 3.5 ? vec3(0.9, 0.95, 1.0) : mode < 4.5 ? vec3(1.0, 0.95, 0.75) : mode < 5.5 ? hsv2rgb(vec3(0.08 + h * 0.15, 0.5, 1.0)) : vec3(0.8, 1.0, 0.4);
  return col * core * tw * step(0.55, hash(id + 9.1));
}
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); float t = uTime * P_speed * 2.0; vec2 u = vec2(uv.x * uRes.x / uRes.y, uv.y);
  vec3 add = particleLayer(u, 7.0, t, P_mode) + particleLayer(u + 3.3, 13.0, t * 1.2, P_mode) * 0.6;
  if (P_mode > 4.5 && P_mode < 5.5) add *= 0.45;
  vec3 col = unpm(c) + add * P_amount;
  return pm(col, max(c.a, clamp(luma(add) * P_amount, 0.0, 1.0)));
}`),

  underwater: S(["amount", "speed"], `
vec4 effect(vec2 uv) {
  float t = uTime * P_speed; vec2 o = vec2(sin(uv.y * 12.0 + t * 2.0), cos(uv.x * 10.0 + t * 1.7)) * 0.006 * P_amount;
  vec4 c = texture(uTex, uv + o); vec3 col = unpm(c) * mix(vec3(1.0), vec3(0.55, 0.85, 1.0), P_amount);
  float caust = pow(vnoise(uv * 14.0 + t) * vnoise(uv * 9.0 - t * 0.7), 2.0) * 1.2;
  col += vec3(0.4, 0.7, 0.9) * caust * P_amount * 0.5;
  return pm(col, c.a);
}`),

  sharpen: S(["amount", "wide"], `
vec4 effect(vec2 uv) {
  vec2 px = (P_wide > 0.5 ? 3.0 : 1.0) / uRes; vec4 c = texture(uTex, uv);
  vec4 b = (texture(uTex, uv + vec2(px.x, 0.0)) + texture(uTex, uv - vec2(px.x, 0.0)) + texture(uTex, uv + vec2(0.0, px.y)) + texture(uTex, uv - vec2(0.0, px.y))) * 0.25;
  return vec4(clamp(c.rgb + (c.rgb - b.rgb) * P_amount, 0.0, c.a), c.a);
}`),

  edges: S(["amount", "sketch"], `
vec4 effect(vec2 uv) {
  vec2 px = 1.0 / uRes; vec4 c = texture(uTex, uv);
  float tl = luma(unpm(texture(uTex, uv + vec2(-px.x, px.y)))); float t = luma(unpm(texture(uTex, uv + vec2(0.0, px.y)))); float tr = luma(unpm(texture(uTex, uv + px)));
  float l = luma(unpm(texture(uTex, uv - vec2(px.x, 0.0)))); float r = luma(unpm(texture(uTex, uv + vec2(px.x, 0.0))));
  float bl = luma(unpm(texture(uTex, uv - px))); float b = luma(unpm(texture(uTex, uv - vec2(0.0, px.y)))); float br = luma(unpm(texture(uTex, uv + vec2(px.x, -px.y))));
  float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br; float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
  float e = clamp(length(vec2(gx, gy)), 0.0, 1.0);
  vec3 col = P_sketch > 0.5 ? vec3(1.0 - e * 1.5) * vec3(1.0, 0.98, 0.94) : vec3(e);
  return mix(c, pm(col, c.a), P_amount);
}`),

  emboss: S(["amount"], `
vec4 effect(vec2 uv) { vec2 px = 1.0 / uRes; vec4 c = texture(uTex, uv); float e = luma(unpm(texture(uTex, uv - px))) - luma(unpm(texture(uTex, uv + px))); return mix(c, pm(vec3(0.5 + e * 2.0), c.a), P_amount); }`),

  halftone: S(["size", "amount", "comic"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec2 p = rot2(uv * uRes, 0.785); vec2 cell = floor(p / P_size) * P_size + P_size * 0.5;
  vec2 cuv = rot2(cell, -0.785) / uRes; vec3 s = unpm(texture(uTex, cuv)); float l = luma(s);
  float r = (1.0 - l) * P_size * 0.7; float dot_ = smoothstep(r + 0.8, r - 0.8, length(p - cell));
  vec3 col = P_comic > 0.5 ? mix(floor(s * 4.0 + 0.5) / 4.0 * 1.1, vec3(0.05), dot_ * 0.6) : mix(vec3(1.0), vec3(0.0), dot_);
  return mix(c, pm(col, c.a), P_amount);
}`),

  dither: S(["levels", "amount"], `
vec4 effect(vec2 uv) {
  vec4 c = texture(uTex, uv); vec2 p = floor(uv * uRes); float bayer = mod(p.x + p.y * 2.0, 4.0) / 4.0 + mod(floor(p.x / 2.0) + floor(p.y / 2.0) * 2.0, 4.0) / 16.0;
  float n = max(2.0, P_levels) - 1.0; vec3 col = floor(unpm(c) * n + bayer) / n;
  return mix(c, pm(col, c.a), P_amount);
}`),

  kuwahara: S(["radius"], `
vec4 effect(vec2 uv) {
  vec2 px = 1.0 / uRes; float R = clamp(P_radius, 1.0, 6.0);
  vec3 m[4]; vec3 s[4];
  for (int k = 0; k < 4; k++) { m[k] = vec3(0.0); s[k] = vec3(0.0); }
  for (int j = -6; j <= 0; j++) for (int i = -6; i <= 0; i++) {
    if (float(-j) > R || float(-i) > R) continue;
    vec3 a = unpm(texture(uTex, uv + vec2(i, j) * px)); m[0] += a; s[0] += a * a;
    vec3 b = unpm(texture(uTex, uv + vec2(-i, j) * px)); m[1] += b; s[1] += b * b;
    vec3 cc = unpm(texture(uTex, uv + vec2(i, -j) * px)); m[2] += cc; s[2] += cc * cc;
    vec3 d = unpm(texture(uTex, uv + vec2(-i, -j) * px)); m[3] += d; s[3] += d * d;
  }
  float n = (R + 1.0) * (R + 1.0); float best = 1e9; vec3 res = vec3(0.0);
  for (int k = 0; k < 4; k++) { vec3 mean = m[k] / n; vec3 v = abs(s[k] / n - mean * mean); float vv = v.r + v.g + v.b; if (vv < best) { best = vv; res = mean; } }
  return pm(res, texture(uTex, uv).a);
}`),

  cartoon: S(["amount"], `
vec4 effect(vec2 uv) {
  vec2 px = 1.0 / uRes; vec4 c = texture(uTex, uv); vec3 col = unpm(c);
  vec3 q = floor(col * 5.0 + 0.5) / 5.0;
  float gx = luma(unpm(texture(uTex, uv + vec2(px.x, 0.0)))) - luma(unpm(texture(uTex, uv - vec2(px.x, 0.0))));
  float gy = luma(unpm(texture(uTex, uv + vec2(0.0, px.y)))) - luma(unpm(texture(uTex, uv - vec2(0.0, px.y))));
  float e = smoothstep(0.08, 0.2, length(vec2(gx, gy)));
  return mix(c, pm(mix(q * 1.1, vec3(0.05), e), c.a), P_amount);
}`),

  tiles: S(["size"], `
vec4 effect(vec2 uv) { vec2 cell = max(2.0, P_size) / uRes; vec2 id = floor(uv / cell); vec2 f = fract(uv / cell); vec4 c = texture(uTex, (id + 0.5) * cell); float edge = smoothstep(0.0, 0.08, f.x) * smoothstep(0.0, 0.08, f.y) * smoothstep(1.0, 0.92, f.x) * smoothstep(1.0, 0.92, f.y); return pm(unpm(c) * (0.6 + 0.4 * edge), c.a); }`),

  denoise: S(["strength", "skin"], `
vec4 effect(vec2 uv) {
  vec2 px = 1.0 / uRes; vec4 c = texture(uTex, uv); vec3 center = unpm(c); vec3 acc = vec3(0.0); float wsum = 0.0;
  float sigma = mix(0.02, 0.15, P_strength);
  for (int j = -3; j <= 3; j++) for (int i = -3; i <= 3; i++) {
    vec3 s = unpm(texture(uTex, uv + vec2(i, j) * px * 1.5));
    float w = exp(-dot(s - center, s - center) / (2.0 * sigma * sigma)) * exp(-float(i * i + j * j) / 18.0);
    acc += s * w; wsum += w;
  }
  vec3 res = acc / wsum;
  if (P_skin > 0.5) { vec3 h = rgb2hsv(center); float skin = smoothstep(0.12, 0.02, abs(h.x - 0.06)) * smoothstep(0.1, 0.25, h.y); res = mix(center, res, skin); }
  return pm(mix(center, res, P_strength > 0.0 ? 1.0 : 0.0), c.a);
}`),

  lumakey: S(["threshold", "soft", "invert"], `
vec4 effect(vec2 uv) { vec4 c = texture(uTex, uv); float l = luma(unpm(c)); float k = smoothstep(P_threshold, P_threshold + max(0.001, P_soft), l); if (P_invert > 0.5) k = 1.0 - k; return c * k; }`),
};
