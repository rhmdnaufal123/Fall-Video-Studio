// Core compositor programs: layer placement, blending, colour grading,
// chroma key, masks and procedural backgrounds.

export const VERT_LAYER = `#version 300 es
in vec2 aPos;
uniform vec2 uFrame;      // frame size (px)
uniform vec2 uSize;       // layer size (px, after crop)
uniform vec2 uPos;        // anchor position offset from frame centre (px)
uniform vec2 uScale;
uniform float uRot;       // radians, clockwise
uniform vec2 uSkew;       // radians
uniform vec2 uAnchor;     // 0..1
out vec2 vLocal;          // 0..1 inside layer (x right, y down)
void main() {
  vec2 u = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  vLocal = u;
  vec2 p = (u - uAnchor) * uSize;
  p = vec2(p.x + p.y * tan(uSkew.x), p.y + p.x * tan(uSkew.y));
  p *= uScale;
  float c = cos(uRot); float s = sin(uRot);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  p += uFrame * 0.5 + uPos;
  gl_Position = vec4(p.x / uFrame.x * 2.0 - 1.0, 1.0 - p.y / uFrame.y * 2.0, 0.0, 1.0);
}`;

export const FRAG_LAYER = `#version 300 es
precision highp float;
in vec2 vLocal;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec4 uCrop;       // l, t, r, b
uniform vec2 uFlip;
uniform float uOpacity;
uniform int uMaskShape;   // 0 none,1 rect,2 ellipse,3 linear,4 heart,5 star
uniform vec4 uMask;       // cx, cy, w, h (layer uv)
uniform float uMaskRot;
uniform float uMaskFeather;
uniform float uMaskInvert;
uniform float uLayerAspect;
float sdStar5(vec2 p, float r) { const vec2 k1 = vec2(0.809016994375, -0.587785252292); const vec2 k2 = vec2(-k1.x, k1.y); p.x = abs(p.x); p -= 2.0 * max(dot(k1, p), 0.0) * k1; p -= 2.0 * max(dot(k2, p), 0.0) * k2; p.x = abs(p.x); p.y -= r; vec2 ba = 0.4 * vec2(-k1.y, k1.x) - vec2(0.0, 1.0); float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r); return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y); }
float sdHeart(vec2 p) { p.x = abs(p.x); if (p.y + p.x > 1.0) return sqrt(dot(p - vec2(0.25, 0.75), p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0; return sqrt(min(dot(p - vec2(0.0, 1.0), p - vec2(0.0, 1.0)), dot(p - 0.5 * max(p.x + p.y, 0.0), p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y); }
float maskValue(vec2 l) {
  if (uMaskShape == 0) return 1.0;
  vec2 d = l - uMask.xy; d.x *= uLayerAspect;
  float c = cos(-uMaskRot); float s = sin(-uMaskRot); d = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  vec2 hs = vec2(uMask.z * uLayerAspect, uMask.w) * 0.5; float f = max(0.0005, uMaskFeather);
  float m;
  if (uMaskShape == 1) { vec2 q = abs(d) - hs; float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); m = smoothstep(f, -f, dist); }
  else if (uMaskShape == 2) { float dist = length(d / max(hs, vec2(1e-4))) - 1.0; m = smoothstep(f / max(hs.y, 1e-3), -f / max(hs.y, 1e-3), dist); }
  else if (uMaskShape == 3) { m = smoothstep(-f, f, d.y); }
  else if (uMaskShape == 4) { vec2 q = d / max(hs.y, 1e-3); q.y = -q.y + 0.5; float dist = sdHeart(q) * hs.y; m = smoothstep(f, -f, dist); }
  else { vec2 q = d / max(hs.y, 1e-3); q.y = -q.y; float dist = sdStar5(q, 0.9) * hs.y; m = smoothstep(f, -f, dist); }
  return uMaskInvert > 0.5 ? 1.0 - m : m;
}
void main() {
  vec2 l = vLocal;
  vec2 s = vec2(uFlip.x > 0.5 ? 1.0 - l.x : l.x, uFlip.y > 0.5 ? 1.0 - l.y : l.y);
  vec2 uv = vec2(uCrop.x + s.x * (1.0 - uCrop.x - uCrop.z), 1.0 - (uCrop.y + s.y * (1.0 - uCrop.y - uCrop.w)));
  outColor = texture(uTex, uv) * uOpacity * maskValue(l);
}`;

/** W3C separable blend modes on premultiplied colour. */
export const FRAG_BLEND = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform sampler2D uDst;
uniform int uMode;
vec3 blendFn(vec3 cb, vec3 cs) {
  if (uMode == 1) return cb * cs;
  if (uMode == 2) return cb + cs - cb * cs;
  if (uMode == 3) return mix(2.0 * cb * cs, 1.0 - 2.0 * (1.0 - cb) * (1.0 - cs), step(0.5, cb));
  if (uMode == 4) return min(cb, cs);
  if (uMode == 5) return max(cb, cs);
  if (uMode == 6) return mix(min(vec3(1.0), cb / max(1.0 - cs, 1e-4)), vec3(1.0), step(1.0, cs)) * step(1e-4, cb);
  if (uMode == 7) return mix(1.0 - min(vec3(1.0), (1.0 - cb) / max(cs, 1e-4)), vec3(1.0), step(1.0, cb));
  if (uMode == 8) return mix(2.0 * cb * cs, 1.0 - 2.0 * (1.0 - cb) * (1.0 - cs), step(0.5, cs));
  if (uMode == 9) { vec3 d = mix(sqrt(cb), ((16.0 * cb - 12.0) * cb + 4.0) * cb, step(cb, vec3(0.25))); return mix(cb + (2.0 * cs - 1.0) * (d - cb), cb - (1.0 - 2.0 * cs) * cb * (1.0 - cb), step(cs, vec3(0.5))); }
  if (uMode == 10) return abs(cb - cs);
  if (uMode == 11) return cb + cs - 2.0 * cb * cs;
  return cs;
}
void main() {
  vec4 s = texture(uSrc, vUv); vec4 d = texture(uDst, vUv);
  if (uMode == 0) { outColor = s + d * (1.0 - s.a); return; }
  if (uMode == 12) { outColor = vec4(min(s.rgb + d.rgb, vec3(1.0)), min(1.0, s.a + d.a)); return; }
  vec3 cs = s.a > 0.0 ? s.rgb / s.a : vec3(0.0); vec3 cb = d.a > 0.0 ? d.rgb / d.a : vec3(0.0);
  vec3 co = s.rgb * (1.0 - d.a) + d.rgb * (1.0 - s.a) + s.a * d.a * clamp(blendFn(cb, cs), 0.0, 1.0);
  outColor = vec4(co, s.a + d.a * (1.0 - s.a));
}`;

export const FRAG_COPY = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor; uniform sampler2D uTex; uniform float uOpacity; uniform vec3 uBg; uniform float uFlatten;
void main() { vec4 c = texture(uTex, vUv) * uOpacity; outColor = uFlatten > 0.5 ? vec4(c.rgb + uBg * (1.0 - c.a), 1.0) : c; }`;

export const FRAG_MIX = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor; uniform sampler2D uA; uniform sampler2D uB; uniform float uT;
void main() { outColor = mix(texture(uA, vUv), texture(uB, vUv), uT); }`;

/** Colour grading: exposure → tone → white balance → saturation → wheels → curves → LUT → vignette. */
export const FRAG_GRADE = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform sampler2D uTex; uniform sampler2D uCurves; uniform highp sampler3D uLut;
uniform vec2 uRes;
uniform float uExposure, uContrast, uHighlights, uShadows, uWhites, uBlacks, uSat, uVibrance, uTemp, uTint, uGamma, uHue, uSharp, uVignette, uLutMix, uUseLut;
uniform vec3 uLift, uGammaW, uGain;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 rgb2hsv(vec3 c) { vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g)); vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y); float e = 1.0e-10; return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x); }
vec3 hsv2rgb(vec3 c) { vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0); vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www); return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y); }
void main() {
  vec4 src = texture(uTex, vUv);
  vec3 c = src.a > 0.0 ? src.rgb / src.a : vec3(0.0);
  if (uSharp > 0.0) {
    vec2 px = 1.0 / uRes; vec4 b = (texture(uTex, vUv + vec2(px.x, 0.0)) + texture(uTex, vUv - vec2(px.x, 0.0)) + texture(uTex, vUv + vec2(0.0, px.y)) + texture(uTex, vUv - vec2(0.0, px.y))) * 0.25;
    vec3 bc = b.a > 0.0 ? b.rgb / b.a : vec3(0.0); c += (c - bc) * uSharp * 2.0;
  }
  c *= pow(2.0, uExposure);
  float l = luma(c);
  c += uShadows * 0.4 * (1.0 - smoothstep(0.0, 0.5, l)) * (1.0 - l);
  c += uHighlights * 0.4 * smoothstep(0.5, 1.0, l) * l;
  c = c * (1.0 + uWhites * 0.3) + uBlacks * 0.1 * (1.0 - c);
  c = (c - 0.5) * (1.0 + uContrast) + 0.5;
  c += vec3(uTemp * 0.1, uTint * 0.08 - uTemp * 0.01, -uTemp * 0.1);
  l = luma(c);
  c = mix(vec3(l), c, 1.0 + uSat);
  float maxc = max(c.r, max(c.g, c.b)); float minc = min(c.r, min(c.g, c.b)); float satn = maxc - minc;
  c = mix(vec3(luma(c)), c, 1.0 + uVibrance * (1.0 - satn));
  c = c * (1.0 + uGain) + uLift * (1.0 - c);
  c = pow(max(c, 0.0), vec3(1.0) / max(vec3(0.05), vec3(uGamma) * (1.0 + uGammaW)));
  if (abs(uHue) > 0.01) { vec3 h = rgb2hsv(clamp(c, 0.0, 1.0)); h.x = fract(h.x + uHue / 360.0); c = hsv2rgb(h); }
  c = clamp(c, 0.0, 1.0);
  c = vec3(texture(uCurves, vec2(c.r, 0.5)).r, texture(uCurves, vec2(c.g, 0.5)).g, texture(uCurves, vec2(c.b, 0.5)).b);
  if (uUseLut > 0.5) { vec3 lc = texture(uLut, c).rgb; c = mix(c, lc, uLutMix); }
  if (uVignette > 0.0) { float d = distance(vUv, vec2(0.5)); c *= 1.0 - uVignette * smoothstep(0.25, 0.85, d); }
  outColor = vec4(clamp(c, 0.0, 1.0) * src.a, src.a);
}`;

export const FRAG_CHROMA = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor; uniform sampler2D uTex; uniform vec3 uKey; uniform float uSim, uSmooth, uSpill;
vec2 rgb2uv(vec3 c) { return vec2(c.r * -0.169 + c.g * -0.331 + c.b * 0.5 + 0.5, c.r * 0.5 + c.g * -0.419 + c.b * -0.081 + 0.5); }
void main() {
  vec4 src = texture(uTex, vUv); vec3 c = src.a > 0.0 ? src.rgb / src.a : vec3(0.0);
  float d = distance(rgb2uv(c), rgb2uv(uKey));
  float a = smoothstep(uSim * 0.4, uSim * 0.4 + max(0.001, uSmooth * 0.4), d);
  float spillv = pow(clamp(1.0 - d / max(0.001, uSim * 0.6), 0.0, 1.0), 1.5) * uSpill;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vec3(lum), spillv);
  outColor = vec4(c * src.a * a, src.a * a);
}`;

/** Procedural backgrounds (modes match BACKGROUND_MODES). */
export const FRAG_BACKGROUND = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 outColor;
uniform vec2 uRes; uniform float uTime; uniform int uModeBg; uniform vec3 uC1, uC2, uC3; uniform float uSpeedBg, uAngle;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; } return v; }
void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y); float asp = uRes.x / uRes.y; vec2 p = (uv - 0.5) * vec2(asp, 1.0); float t = uTime * uSpeedBg;
  vec3 c = uC1;
  if (uModeBg == 1) { vec2 d = vec2(cos(radians(uAngle)), sin(radians(uAngle))); float k = dot(uv - 0.5, d) + 0.5; c = mix(uC1, uC2, clamp(k, 0.0, 1.0)); }
  else if (uModeBg == 2) { c = mix(uC1, uC2, smoothstep(0.0, 0.8, length(p))); }
  else if (uModeBg == 3) { float k = 0.5 + 0.5 * sin(uv.x * 3.0 + t + sin(uv.y * 2.0 + t * 0.7)); float k2 = 0.5 + 0.5 * sin(uv.y * 2.5 - t * 0.8); c = mix(mix(uC1, uC2, k), uC3, k2 * 0.6); }
  else if (uModeBg == 4) { c = uC3; for (int i = 0; i < 4; i++) { float fi = float(i); vec2 o = vec2(sin(t * (0.3 + fi * 0.1) + fi * 2.0) * 0.5 * asp, cos(t * (0.25 + fi * 0.13) + fi) * 0.35); float b = smoothstep(0.6, 0.0, length(p - o)); c = mix(c, mod(fi, 2.0) < 1.0 ? uC1 : uC2, b * 0.7); } }
  else if (uModeBg == 5) { vec2 d = vec2(cos(radians(uAngle)), sin(radians(uAngle))); float s = step(0.5, fract(dot(p, d) * 10.0 + t)); c = mix(uC1, uC2, s); }
  else if (uModeBg == 6) { vec2 q = p; q.y += t * 0.2; vec2 g = abs(fract(q * 10.0) - 0.5); float line = smoothstep(0.03, 0.0, min(g.x, g.y)); c = mix(uC2, uC1, line) + uC3 * 0.15 * smoothstep(0.6, 0.0, abs(uv.y - 0.6)); }
  else if (uModeBg == 7) { vec2 q = p * 18.0; vec2 f = fract(q) - 0.5; float r = 0.15 + 0.25 * (0.5 + 0.5 * sin(t + floor(q.x) * 0.3 + floor(q.y) * 0.2)); c = mix(uC2, uC1, smoothstep(r + 0.03, r - 0.03, length(f))); }
  else if (uModeBg == 8) { float n = fbm(p * 3.0 + t * 0.3); c = mix(uC1, uC2, n) + (hash(uv * uRes + floor(t * 24.0)) - 0.5) * 0.06; }
  else if (uModeBg == 9) { float n = fbm(vec2(p.x * 2.0 + t * 0.2, p.y * 4.0)); float band = smoothstep(0.2, 0.0, abs(p.y + 0.15 - (n - 0.5) * 0.6)); c = uC3 + uC1 * band * 0.9 + uC2 * smoothstep(0.25, 0.0, abs(p.y - 0.05 - (n - 0.5) * 0.5)) * 0.6; }
  else if (uModeBg == 10) { float w = 0.0; for (int i = 0; i < 5; i++) { float fi = float(i); w += smoothstep(0.02, 0.0, abs(p.y - (fi - 2.0) * 0.15 - sin(p.x * (3.0 + fi) + t * (1.0 + fi * 0.2)) * 0.05)); } c = mix(uC3, mix(uC1, uC2, uv.y), 0.6) + w * 0.3; }
  else if (uModeBg == 11) { float v = sin(p.x * 6.0 + t) + sin(p.y * 6.0 + t * 1.3) + sin((p.x + p.y) * 4.0 + t * 0.7) + sin(length(p) * 10.0 - t); v = v * 0.25 + 0.5; c = mix(mix(uC1, uC2, v), uC3, sin(v * 3.14159)); }
  else if (uModeBg == 12) { c = uC3; for (int i = 0; i < 18; i++) { float fi = float(i); vec2 o = vec2(fract(sin(fi * 12.9) * 43758.5) - 0.5, fract(sin(fi * 78.2) * 12345.6) - 0.5) * vec2(asp, 1.0); o.y = mod(o.y + t * 0.03 * (1.0 + fi * 0.05) + 0.5, 1.0) - 0.5; float r = 0.04 + 0.06 * fract(fi * 0.37); c += mix(uC1, uC2, fract(fi * 0.61)) * smoothstep(r, r * 0.6, length(p - o)) * 0.35; } }
  else if (uModeBg == 13) { c = uC3; for (int l = 1; l < 4; l++) { float fl = float(l); vec2 q = p * (8.0 * fl) + vec2(0.0, t * fl * 0.5); vec2 id = floor(q); vec2 f = fract(q) - 0.5; float h = hash(id + fl * 10.0); float s = smoothstep(0.08 / fl, 0.0, length(f - (vec2(h, hash(id + 3.3)) - 0.5) * 0.8)) * step(0.85, h); c += mix(uC1, uC2, h) * s * (0.6 + 0.4 * sin(t * 3.0 + h * 40.0)); } }
  else if (uModeBg == 14) { vec2 q = floor(p * 8.0); c = mix(uC1, uC2, mod(q.x + q.y, 2.0)); }
  else if (uModeBg == 15) { float a = atan(p.y, p.x) / 6.28318 + 0.5 + t * 0.05; c = mix(mix(uC1, uC2, fract(a)), uC3, smoothstep(0.0, 1.0, sin(fract(a) * 3.14159))); }
  else if (uModeBg == 16) { float a = atan(p.y, p.x) + t * 0.2; float rays = step(0.5, fract(a / 6.28318 * 16.0)); c = mix(uC1, uC2, rays) * (1.0 - length(p) * 0.4); }
  else if (uModeBg == 17) { vec2 r = vec2(1.0, 1.732); vec2 h = r * 0.5; vec2 q = p * 10.0; vec2 a = mod(q, r) - h; vec2 b = mod(q - h, r) - h; vec2 g = dot(a, a) < dot(b, b) ? a : b; float e = smoothstep(0.45, 0.4, max(abs(g.x) * 0.866 + abs(g.y) * 0.5, abs(g.y))); float pulse = 0.5 + 0.5 * sin(t * 2.0 + length(q - g) * 0.4); c = mix(uC1 * pulse, uC2, e); }
  else if (uModeBg == 18) { float r = length(p); float ring = 0.5 + 0.5 * sin(r * 30.0 - t * 4.0); c = mix(uC2, uC1, ring * smoothstep(0.9, 0.0, r)); }
  else if (uModeBg == 19) { float i = floor(uv.x * 7.0); vec3 bars[7]; bars[0] = vec3(0.75); bars[1] = vec3(0.75, 0.75, 0.0); bars[2] = vec3(0.0, 0.75, 0.75); bars[3] = vec3(0.0, 0.75, 0.0); bars[4] = vec3(0.75, 0.0, 0.75); bars[5] = vec3(0.75, 0.0, 0.0); bars[6] = vec3(0.0, 0.0, 0.75); c = uv.y < 0.75 ? bars[int(i)] : mix(uC2, uC1, uv.x); }
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
