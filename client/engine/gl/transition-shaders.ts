// GLSL transition programs. Each defines `vec4 transition(vec2 uv)` mixing the
// outgoing layer (getFrom) and incoming layer (getTo) at progress uProg (0..1,
// already eased). Layers are full-frame and premultiplied.

export const TRANSITION_HEADER = `
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform float uProg;
uniform vec2 uDir;
uniform float uIntensity;
uniform float uBlurAmt;
uniform float uMotion;
uniform vec3 uColor;
uniform float uVariant;
uniform float uSpeedK;
vec4 getFrom(vec2 uv) { return (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? vec4(0.0) : texture(uFrom, uv); }
vec4 getTo(vec2 uv) { return (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? vec4(0.0) : texture(uTo, uv); }
vec4 over(vec4 top, vec4 bottom) { return top + bottom * (1.0 - top.a); }
float aspect() { return uRes.x / uRes.y; }
vec4 blurFrom(vec2 uv, vec2 dir, float amt) { vec4 a = vec4(0.0); for (int i = 0; i < 16; i++) { float t = float(i) / 15.0 - 0.5; a += getFrom(uv + dir * t * amt); } return a / 16.0; }
vec4 blurTo(vec2 uv, vec2 dir, float amt) { vec4 a = vec4(0.0); for (int i = 0; i < 16; i++) { float t = float(i) / 15.0 - 0.5; a += getTo(uv + dir * t * amt); } return a / 16.0; }
vec4 discFrom(vec2 uv, float r) { vec4 a = vec4(0.0); for (int i = 0; i < 24; i++) { float fi = float(i); float rr = sqrt((fi + 0.5) / 24.0) * r; float an = fi * 2.39996; a += getFrom(uv + vec2(cos(an), sin(an)) * rr * vec2(1.0 / aspect(), 1.0)); } return a / 24.0; }
vec4 discTo(vec2 uv, float r) { vec4 a = vec4(0.0); for (int i = 0; i < 24; i++) { float fi = float(i); float rr = sqrt((fi + 0.5) / 24.0) * r; float an = fi * 2.39996; a += getTo(uv + vec2(cos(an), sin(an)) * rr * vec2(1.0 / aspect(), 1.0)); } return a / 24.0; }
`;

const T: Record<string, string> = {};

T.crossfade = `vec4 transition(vec2 uv) { return mix(getFrom(uv), getTo(uv), uProg); }`;

T.dipcolor = `vec4 transition(vec2 uv) {
  vec4 c = vec4(uColor, 1.0); float p = uProg;
  return p < 0.5 ? mix(getFrom(uv), c, p * 2.0 * uIntensity) : mix(c, getTo(uv), (p - 0.5) * 2.0 + (1.0 - uIntensity) * (1.0 - (p - 0.5) * 2.0) * 0.0);
}`;

T.filmdissolve = `vec4 transition(vec2 uv) {
  vec4 a = getFrom(uv); vec4 b = getTo(uv); float la = luma(unpm(a)); float lb = luma(unpm(b));
  float p = clamp(uProg * 1.4 - 0.2 + (lb - la) * 0.3, 0.0, 1.0);
  vec4 c = mix(a, b, smoothstep(0.0, 1.0, p));
  float lift = sin(uProg * 3.14159) * 0.08 * uIntensity; return vec4(c.rgb + lift * c.a, c.a);
}`;

T.blurdissolve = `vec4 transition(vec2 uv) { float r = sin(uProg * 3.14159) * 0.06 * uBlurAmt; return mix(discFrom(uv, r), discTo(uv, r), uProg); }`;

T.additive = `vec4 transition(vec2 uv) { vec4 a = getFrom(uv) * clamp(2.0 - uProg * 2.0, 0.0, 1.0); vec4 b = getTo(uv) * clamp(uProg * 2.0, 0.0, 1.0); return vec4(min(a.rgb + b.rgb, vec3(1.0)), max(a.a, b.a)); }`;

T.noisedissolve = `vec4 transition(vec2 uv) {
  float n = uVariant < 0.5 ? fbm(uv * 6.0) : uVariant < 1.5 ? hash(floor(uv * uRes / 6.0)) : fbm(uv * 3.0 + fbm(uv * 8.0));
  float edge = max(0.001, uBlurAmt * 0.2 + 0.01);
  float m = smoothstep(uProg - edge, uProg + edge, n * (1.0 - 2.0 * edge) + edge);
  vec4 c = mix(getTo(uv), getFrom(uv), m);
  if (uVariant > 1.5) { float ink = smoothstep(edge * 2.0, 0.0, abs(n - uProg)) * uIntensity; c.rgb = mix(c.rgb, vec3(0.02) * c.a, ink * 0.6); }
  return c;
}`;

T.lumawipe = `vec4 transition(vec2 uv) { float l = luma(unpm(getFrom(uv))); float s = max(0.02, uBlurAmt * 0.5); float m = smoothstep(uProg * (1.0 + s) - s, uProg * (1.0 + s), 1.0 - l); return mix(getFrom(uv), getTo(uv), m); }`;

T.slide = `vec4 transition(vec2 uv) { vec2 d = vec2(uDir.x, -uDir.y); vec4 to = getTo(uv + d * (1.0 - uProg)); return over(to, getFrom(uv)); }`;

T.push = `vec4 transition(vec2 uv) {
  vec2 d = vec2(uDir.x, -uDir.y); float mb = uBlurAmt * 0.06 * sin(uProg * 3.14159);
  vec4 a = blurFrom(uv - d * uProg, d, mb); vec4 b = blurTo(uv + d * (1.0 - uProg), d, mb);
  return over(b, a);
}`;

T.cover = `vec4 transition(vec2 uv) { vec2 d = vec2(uDir.x, -uDir.y); vec4 to = getTo(uv + d * (1.0 - uProg)); float sh = 1.0 - 0.4 * uProg; return over(to, getFrom(uv) * sh); }`;

T.uncover = `vec4 transition(vec2 uv) { vec2 d = vec2(uDir.x, -uDir.y); vec4 from = getFrom(uv - d * uProg); return over(from, getTo(uv) * (0.6 + 0.4 * uProg)); }`;

T.zoom = `vec4 transition(vec2 uv) {
  float p = uProg; float k = uIntensity; vec2 c = vec2(0.5);
  if (uVariant < 0.5) { vec4 a = getFrom(c + (uv - c) / (1.0 + p * k * 2.0)); vec4 b = getTo(c + (uv - c) * (1.0 + (1.0 - p) * k * 0.5)); return mix(a, b, smoothstep(0.3, 0.9, p)); }
  if (uVariant < 1.5) { vec4 a = getFrom(c + (uv - c) * (1.0 + p * k)); vec4 b = getTo(c + (uv - c) / (1.0 + (1.0 - p) * k)); return mix(a, b, smoothstep(0.1, 0.7, p)); }
  if (uVariant < 2.5) { vec4 a = getFrom(c + (uv - c) / (1.0 + p * p * k * 6.0)); vec4 b = getTo(c + (uv - c) * (1.0 + (1.0 - p) * (1.0 - p) * k * 3.0)); return mix(a, b, smoothstep(0.45, 0.55, p)); }
  if (uVariant < 3.5) { float s = 1.0 + sin(p * 3.14159) * k * 0.4; vec2 sh = vec2(sin(p * 9.0), cos(p * 7.0)) * uMotion * 0.01 * sin(p * 3.14159); return mix(getFrom(c + (uv - c) / s + sh), getTo(c + (uv - c) / s + sh), p); }
  if (uVariant < 4.5) { float s = 1.0 + (1.0 - p) * k * 0.5; vec4 b = getTo(c + (uv - c) / s); return mix(getFrom(uv), b, smoothstep(0.0, 0.25, p)); }
  float s1 = 1.0 + p * k * 0.6; float s2 = 1.0 + (1.0 - p) * k * 0.6; vec2 q = uv - c; q.x *= mix(1.0, 0.85, sin(p * 3.14159) * k);
  return mix(getFrom(c + q / s1), getTo(c + q * s2), p);
}`;

T.zoomblur = `vec4 transition(vec2 uv) {
  vec2 c = vec2(0.5); float p = uProg; float strength = sin(p * 3.14159) * 0.35 * uBlurAmt; vec4 acc = vec4(0.0);
  float zoomA = 1.0 + p * 0.6 * (uVariant > 0.5 ? 2.0 : 1.0); float zoomB = 1.0 + (1.0 - p) * 0.3;
  for (int i = 0; i < 24; i++) {
    float s = 1.0 - strength * float(i) / 23.0;
    vec2 ua = c + (uv - c) * s / zoomA; vec2 ub = c + (uv - c) * s / zoomB;
    acc += mix(getFrom(ua), getTo(ub), smoothstep(0.4, 0.6, p));
  }
  return acc / 24.0;
}`;

T.spin = `vec4 transition(vec2 uv) {
  vec2 asp = vec2(aspect(), 1.0); vec2 c = vec2(0.5); float p = uProg;
  float ang = (uVariant < 0.5 ? 6.28318 : uVariant < 1.5 ? 1.5 : uVariant < 2.5 ? 1.57 : 3.14159) * uIntensity;
  float s = uVariant < 0.5 ? 1.0 + sin(p * 3.14159) * 1.5 : uVariant < 1.5 ? 1.0 + p * 2.0 : 1.0;
  vec2 qa = rot2((uv - c) * asp, -ang * p) / asp * s + c; vec2 qb = rot2((uv - c) * asp, ang * (1.0 - p)) / asp * (uVariant < 1.5 ? 1.0 + (1.0 - p) * 1.0 : 1.0) + c;
  vec4 a = getFrom(qa); vec4 b = getTo(qb);
  if (uVariant > 2.5) { vec4 acc = vec4(0.0); for (int i = 0; i < 12; i++) { float o = (float(i) / 11.0 - 0.5) * sin(p * 3.14159) * 0.4 * uBlurAmt; acc += mix(getFrom(rot2((uv - c) * asp, -ang * p + o) / asp + c), getTo(rot2((uv - c) * asp, ang * (1.0 - p) + o) / asp + c), step(0.5, p)); } return acc / 12.0; }
  return mix(a, b, smoothstep(0.35, 0.65, p));
}`;

T.filmburn = `vec4 transition(vec2 uv) {
  float p = uProg; float n = fbm(uv * 2.5 + vec2(uVariant * 3.0, p * 1.5));
  float burn = smoothstep(0.0, 0.5, sin(p * 3.14159)) * smoothstep(0.35, 0.95, n + sin(p * 3.14159) * 0.5);
  vec3 fire = mix(uColor, vec3(1.0, 0.97, 0.85), smoothstep(0.6, 1.0, n));
  vec4 base = mix(getFrom(uv), getTo(uv), smoothstep(0.4, 0.6, p));
  return vec4(mix(base.rgb, fire, clamp(burn * 1.3 * uIntensity, 0.0, 1.0)), max(base.a, burn));
}`;

T.lightleak = `vec4 transition(vec2 uv) {
  float p = uProg; float peak = sin(p * 3.14159);
  float n = fbm(uv * vec2(1.4, 0.9) + vec2(p * 1.2 + uVariant, 0.0));
  float sweep = smoothstep(0.0, 0.6, 1.0 - abs(uv.x - (p * 1.6 - 0.3)) * 1.5);
  vec3 leak = uColor * (0.6 + 0.6 * n) * sweep * peak * 1.8 * uIntensity;
  if (uVariant > 1.5) { vec2 L = vec2(0.8, 1.0); vec2 d = uv - L; leak += uColor * pow(max(0.0, 1.0 - length(d)), 3.0) * peak * 2.0 * (0.6 + 0.4 * sin(atan(d.y, d.x) * 24.0)); }
  vec4 base = mix(getFrom(uv), getTo(uv), smoothstep(0.35, 0.65, p));
  return vec4(1.0 - (1.0 - base.rgb) * (1.0 - clamp(leak, 0.0, 1.0)), max(base.a, clamp(luma(leak), 0.0, 1.0)));
}`;

T.lensflare = `vec4 transition(vec2 uv) {
  float p = uProg; float peak = sin(p * 3.14159); vec2 asp = vec2(aspect(), 1.0);
  vec2 L = vec2(mix(-0.1, 1.1, p), 0.6); vec2 d = (uv - L) * asp;
  float core = 0.03 / (dot(d, d) * 25.0 + 0.03);
  float streak = uVariant > 0.5 ? 0.02 / (abs(d.y) * 40.0 + 0.02) : 0.008 / (abs(d.y) * 30.0 + 0.008) * smoothstep(0.6, 0.0, abs(d.x));
  vec3 add = uColor * (core + streak * 0.6) * peak * 1.5 * uIntensity;
  vec4 base = mix(getFrom(uv), getTo(uv), smoothstep(0.4, 0.6, p));
  return vec4(base.rgb + add, max(base.a, clamp(luma(add), 0.0, 1.0)));
}`;

T.flash = `vec4 transition(vec2 uv) {
  float p = uProg; vec4 base = uVariant > 1.5 && uVariant < 2.5 ? (p < 0.5 ? getFrom(uv) : getTo(uv)) : mix(getFrom(uv), getTo(uv), smoothstep(0.45, 0.55, p));
  float f = uVariant < 0.5 ? exp(-abs(p - 0.5) * 12.0) : uVariant < 1.5 ? pow(sin(p * 3.14159), 3.0) : uVariant < 2.5 ? exp(-abs(p - 0.5) * 20.0) : smoothstep(0.0, 0.5, p) * smoothstep(1.0, 0.5, p);
  if (uVariant > 2.5) { vec3 c = base.rgb * (1.0 + f * 4.0 * uIntensity); return vec4(min(c, vec3(1.0)), max(base.a, f)); }
  return vec4(mix(base.rgb, uColor, f * uIntensity), max(base.a, f));
}`;

T.shutter = `vec4 transition(vec2 uv) {
  float n = max(2.0, uVariant); vec2 d = abs(uDir.x) > 0.5 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  float coord = dot(uv, d.yx); float f = fract(coord * n);
  float close = uProg < 0.5 ? uProg * 2.0 : (1.0 - uProg) * 2.0;
  float covered = step(abs(f - 0.5) * 2.0, close);
  vec4 base = uProg < 0.5 ? getFrom(uv) : getTo(uv);
  return mix(base, vec4(uColor * 0.0, 1.0), covered);
}`;

T.shake = `vec4 transition(vec2 uv) {
  float p = uProg; float amp = sin(p * 3.14159) * 0.04 * uIntensity; float t = p * 40.0;
  vec2 o = vec2(vnoise(vec2(t, 0.0)) - 0.5, vnoise(vec2(0.0, t)) - 0.5) * amp * 2.0;
  vec2 u = (uv - 0.5) / (1.0 + amp * 2.0) + 0.5 + o;
  return mix(getFrom(u), getTo(u), smoothstep(0.4, 0.6, p));
}`;

T.whip = `vec4 transition(vec2 uv) {
  vec2 d = vec2(uDir.x, -uDir.y); float p = uProg; float amt = sin(p * 3.14159) * 0.5 * uBlurAmt;
  vec4 a = blurFrom(uv - d * p * 0.6 * (0.5 + uMotion), d, amt); vec4 b = blurTo(uv + d * (1.0 - p) * 0.6 * (0.5 + uMotion), d, amt);
  return mix(a, b, smoothstep(0.4, 0.6, p));
}`;

T.glitch = `vec4 transition(vec2 uv) {
  float p = uProg; float k = sin(p * 3.14159) * uIntensity; float t = floor(p * 30.0);
  float bands = uVariant > 3.5 ? 6.0 : uVariant > 2.5 ? 60.0 : 20.0;
  float band = floor(uv.y * bands + hash1(t) * 5.0); float on = step(1.0 - k * 0.7, hash(vec2(band, t)));
  vec2 u = uv + vec2((hash(vec2(band, t + 3.0)) - 0.5) * 0.3 * k * on, 0.0);
  if (uVariant > 3.5) { vec2 cell = floor(uv * vec2(8.0, 6.0)); u += (vec2(hash(cell + t), hash(cell + t + 9.0)) - 0.5) * 0.2 * k * step(0.6, hash(cell * 1.3 + t)); }
  float sp = (uVariant > 0.5 ? 0.03 : 0.012) * k;
  float sel = step(hash(vec2(t, 1.0)) * 0.5 + 0.25, p);
  vec4 r = mix(getFrom(u + vec2(sp, 0.0)), getTo(u + vec2(sp, 0.0)), sel);
  vec4 g = mix(getFrom(u), getTo(u), sel);
  vec4 b = mix(getFrom(u - vec2(sp, 0.0)), getTo(u - vec2(sp, 0.0)), sel);
  vec4 c = vec4(r.r, g.g, b.b, g.a);
  if (uVariant > 2.5 && uVariant < 3.5) c.rgb += (hash(uv * uRes + t) - 0.5) * 0.4 * k;
  return c;
}`;

T.rgbsplit = `vec4 transition(vec2 uv) {
  float p = uProg; float k = sin(p * 3.14159) * 0.05 * uIntensity; vec2 d = uVariant > 0.5 ? (uv - 0.5) * k * 2.0 : vec2(k, 0.0);
  vec4 r = mix(getFrom(uv + d), getTo(uv + d), p); vec4 g = mix(getFrom(uv), getTo(uv), p); vec4 b = mix(getFrom(uv - d), getTo(uv - d), p);
  return vec4(r.r, g.g, b.b, g.a);
}`;

T.barndoor = `vec4 transition(vec2 uv) {
  float coord = abs(uDir.x) > 0.5 ? uv.x : uv.y;
  if (uVariant > 0.5) { float open = uProg * 0.5; float inside = step(abs(coord - 0.5), open); vec4 bar = vec4(0.0, 0.0, 0.0, 1.0); return mix(mix(bar, getFrom(uv), 1.0 - smoothstep(0.0, 0.3, uProg)), getTo(uv), inside); }
  float half_ = uProg * 0.5; float m = smoothstep(half_ + 0.005, half_ - 0.005, abs(coord - 0.5));
  return mix(getFrom(uv), getTo(uv), m);
}`;

T.vhs = `vec4 transition(vec2 uv) {
  float p = uProg; float k = sin(p * 3.14159) * uIntensity; float t = p * 20.0;
  float j = (vnoise(vec2(uv.y * 60.0, t * 6.0)) - 0.5) * 0.05 * k;
  float tear = step(0.92 - 0.1 * uVariant, vnoise(vec2(uv.y * 8.0, t))) * k * 0.08;
  vec2 u = uv + vec2(j + tear, 0.0); vec4 c = mix(getFrom(u), getTo(u), smoothstep(0.4, 0.6, p));
  vec3 col = unpm(c); col.r = unpm(mix(getFrom(u + vec2(0.006 * k, 0.0)), getTo(u + vec2(0.006 * k, 0.0)), smoothstep(0.4, 0.6, p))).r;
  col += (hash(uv * uRes + t) - 0.5) * 0.3 * k; col *= 0.9 + 0.1 * sin(uv.y * uRes.y * 2.0);
  return pm(col, c.a);
}`;

T.displace = `vec4 transition(vec2 uv) {
  float p = uProg; float k = sin(p * 3.14159) * uIntensity;
  vec2 n = uVariant > 1.5 ? vec2(fbm(uv * 4.0 + p * 3.0), fbm(uv * 4.0 - p * 3.0)) - 0.5 : vec2(hash(floor(uv * vec2(40.0, 30.0)) + floor(p * 20.0)) - 0.5, 0.0);
  vec2 off = n * 0.15 * k;
  return mix(getFrom(uv + off * (1.0 - p)), getTo(uv - off * p), smoothstep(0.3, 0.7, p));
}`;

T.datamosh = `vec4 transition(vec2 uv) {
  float p = uProg; float k = sin(p * 3.14159) * uIntensity;
  vec2 cell = floor(uv * vec2(24.0, 14.0)); float h = hash(cell + floor(p * 6.0));
  vec3 mv = unpm(getFrom((cell + 0.5) / vec2(24.0, 14.0))); vec2 dir = (mv.rg - 0.5) * 0.25 * k;
  vec4 smear = getTo(uv + dir * step(0.35, h)); vec4 a = getFrom(uv + dir * 0.5);
  return mix(a, smear, smoothstep(0.15, 0.6, p + h * 0.2));
}`;

T.warp = `vec4 transition(vec2 uv) {
  float p = uProg; float k = sin(p * 3.14159) * uIntensity; vec2 asp = vec2(aspect(), 1.0); vec2 d = (uv - 0.5) * asp; float r = length(d);
  vec2 w = uVariant > 0.5 ? vec2(fbm(uv * 3.0 + p), fbm(uv * 3.0 - p)) - 0.5 : normalize(d + 1e-5) * sin(r * 10.0 - p * 6.0) * 0.5;
  vec2 o = w * 0.12 * k / asp;
  return mix(getFrom(uv + o), getTo(uv - o), smoothstep(0.3, 0.7, p));
}`;

T.liquid = `vec4 transition(vec2 uv) {
  float p = uProg; float n = fbm(vec2(uv.x * 3.0, p * 2.0)) * 0.3;
  float front = p * 1.3 - 0.15; float m = smoothstep(front + 0.02, front - 0.02, uv.y * -1.0 + 1.0 - n);
  vec2 o = vec2(0.0, sin(uv.x * 20.0 + p * 10.0) * 0.01 * uIntensity * sin(p * 3.14159));
  return mix(getFrom(uv + o), getTo(uv - o), 1.0 - m);
}`;

T.ripple = `vec4 transition(vec2 uv) {
  float p = uProg; vec2 asp = vec2(aspect(), 1.0); vec2 d = (uv - 0.5) * asp; float r = length(d);
  float amp = sin(p * 3.14159) * 0.03 * uIntensity; vec2 o = r > 0.0 ? d / r * sin(r * 40.0 - p * 30.0) * amp / asp : vec2(0.0);
  return mix(getFrom(uv + o), getTo(uv + o), smoothstep(0.3, 0.7, p));
}`;

T.wave = `vec4 transition(vec2 uv) {
  float p = uProg; float amp = sin(p * 3.14159) * 0.06 * uIntensity; vec2 o = vec2(sin(uv.y * 15.0 + p * 12.0) * amp, 0.0);
  float edge = p * 1.2 - 0.1 + sin(uv.y * 10.0 + p * 8.0) * 0.05;
  return mix(getFrom(uv + o), getTo(uv + o), smoothstep(edge + 0.05, edge - 0.05, uv.x));
}`;

T.swirl = `vec4 transition(vec2 uv) {
  float p = uProg; vec2 asp = vec2(aspect(), 1.0); vec2 d = (uv - 0.5) * asp; float r = length(d);
  float a = sin(p * 3.14159) * 6.0 * uIntensity * max(0.0, 1.0 - r * 1.5);
  vec2 q = rot2(d, a) / asp + 0.5;
  return mix(getFrom(q), getTo(q), smoothstep(0.35, 0.65, p));
}`;

T.kaleido = `vec4 transition(vec2 uv) {
  float p = uProg; float k = sin(p * 3.14159); vec2 asp = vec2(aspect(), 1.0); vec2 d = (uv - 0.5) * asp;
  float a = atan(d.y, d.x) + p * 3.0; float r = length(d); float seg = 6.28318 / max(3.0, uVariant);
  float am = abs(mod(a, seg) - seg * 0.5); vec2 q = vec2(cos(am), sin(am)) * r / asp + 0.5; vec2 u = mix(uv, q, k);
  return mix(getFrom(u), getTo(u), smoothstep(0.35, 0.65, p));
}`;

T.geometric = `vec4 transition(vec2 uv) {
  vec2 asp = vec2(aspect(), 1.0); vec2 q = uv * asp * 8.0; float cellv;
  if (uVariant > 0.5) { vec2 r = vec2(1.0, 1.732); vec2 h = r * 0.5; vec2 a = mod(q, r) - h; vec2 b = mod(q - h, r) - h; vec2 g = dot(a, a) < dot(b, b) ? a : b; vec2 id = q - g; cellv = hash(floor(id * 10.0)); }
  else { vec2 id = floor(q); vec2 f = fract(q); float tri = step(f.x, f.y); cellv = hash(id + tri * 7.0); }
  float m = smoothstep(cellv - 0.05, cellv + 0.05, uProg * 1.1 - 0.05);
  return mix(getFrom(uv), getTo(uv), m);
}`;

T.mosaic = `vec4 transition(vec2 uv) {
  float n = max(4.0, uVariant); vec2 id = floor(uv * n); vec2 f = fract(uv * n);
  float delay = hash(id) * 0.5; float lp = clamp((uProg - delay) / 0.5, 0.0, 1.0);
  float flip = abs(cos(lp * 3.14159)); vec2 fu = vec2((f.x - 0.5) / max(0.001, flip) + 0.5, f.y);
  vec2 u = (id + fu) / n; float inside = step(0.0, fu.x) * step(fu.x, 1.0);
  return (lp < 0.5 ? getFrom(u) : getTo(u)) * inside;
}`;

T.pixelate = `vec4 transition(vec2 uv) { float k = sin(uProg * 3.14159); float size = max(1.0, k * 60.0 * uIntensity); vec2 cell = size / uRes; vec2 u = size > 1.0 ? (floor(uv / cell) + 0.5) * cell : uv; return mix(getFrom(u), getTo(u), smoothstep(0.4, 0.6, uProg)); }`;

T.crosshatch = `vec4 transition(vec2 uv) { float d = distance(uv, vec2(0.5)); float n = hash(floor(uv * uRes / 3.0)); float m = smoothstep(0.0, 0.1, uProg * 1.4 - d - n * 0.3); return mix(getFrom(uv), getTo(uv), m); }`;

T.stretch = `vec4 transition(vec2 uv) {
  vec2 d = vec2(uDir.x, -uDir.y); float p = uProg; float k = sin(p * 3.14159);
  vec2 q = uv - 0.5; float along = dot(q, d); vec2 perp = q - d * along;
  vec2 ua = 0.5 + perp + d * along / (1.0 + k * 3.0 * uIntensity) - d * p * 0.5;
  vec2 ub = 0.5 + perp + d * along / (1.0 + k * 3.0 * uIntensity) + d * (1.0 - p) * 0.5;
  return mix(getFrom(ua), getTo(ub), smoothstep(0.45, 0.55, p));
}`;

T.dots = `vec4 transition(vec2 uv) { vec2 asp = vec2(aspect(), 1.0); vec2 g = fract(uv * asp * 12.0) - 0.5; float r = uProg * 0.75; return mix(getFrom(uv), getTo(uv), smoothstep(r + 0.02, r - 0.02, length(g))); }`;

T.iris = `vec4 transition(vec2 uv) {
  vec2 asp = vec2(aspect(), 1.0); float d = length((uv - 0.5) * asp); float maxR = length(asp * 0.5) + 0.05; float s = max(0.002, uBlurAmt * 0.3);
  if (uVariant > 0.5) { float r = (1.0 - uProg) * maxR; return mix(getTo(uv), getFrom(uv), smoothstep(r + s, r - s, d)); }
  float r = uProg * maxR; return mix(getFrom(uv), getTo(uv), smoothstep(r + s, r - s, d));
}`;

T.rectreveal = `vec4 transition(vec2 uv) { vec2 q = abs(uv - 0.5); float r = uProg * 0.5 + 0.01; float s = max(0.002, uBlurAmt * 0.2); float m = smoothstep(r + s, r - s, max(q.x, q.y)); return mix(getFrom(uv), getTo(uv), m); }`;

T.wipe = `vec4 transition(vec2 uv) {
  vec2 d = normalize(vec2(uDir.x, -uDir.y)); float proj = dot(uv - 0.5, d) / (abs(d.x) * 0.5 + abs(d.y) * 0.5) * 0.5 + 0.5;
  float s = max(0.002, uBlurAmt * 0.5); float m = smoothstep(uProg * (1.0 + s) - s, uProg * (1.0 + s), 1.0 - proj);
  return mix(getFrom(uv), getTo(uv), 1.0 - m);
}`;

T.radialwipe = `vec4 transition(vec2 uv) {
  vec2 d = (uv - 0.5) * vec2(aspect(), 1.0); float a = (atan(d.x, d.y) + 3.14159) / 6.28318;
  if (uVariant > 1.5) { float rays = fract(a * 16.0); float k = smoothstep(uProg * 1.2 - 0.1, uProg * 1.2, rays * 0.3 + length(d) * 0.7); vec4 c = mix(getTo(uv), getFrom(uv), k); vec3 glow = uColor * sin(uProg * 3.14159) * (1.0 - rays) * 0.4; return vec4(c.rgb + glow * c.a, c.a); }
  float s = max(0.001, uBlurAmt * 0.1 + (uVariant > 0.5 ? 0.0 : 0.005)); float m = smoothstep(uProg - s, uProg + s, a);
  return mix(getTo(uv), getFrom(uv), m);
}`;

T.shapereveal = `
float sdHeart(vec2 p) { p.x = abs(p.x); if (p.y + p.x > 1.0) return sqrt(dot(p - vec2(0.25, 0.75), p - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0; return sqrt(min(dot(p - vec2(0.0, 1.0), p - vec2(0.0, 1.0)), dot(p - 0.5 * max(p.x + p.y, 0.0), p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y); }
float sdStar(vec2 p, float r) { const vec2 k1 = vec2(0.809016994375, -0.587785252292); const vec2 k2 = vec2(-k1.x, k1.y); p.x = abs(p.x); p -= 2.0 * max(dot(k1, p), 0.0) * k1; p -= 2.0 * max(dot(k2, p), 0.0) * k2; p.x = abs(p.x); p.y -= r; vec2 ba = 0.4 * vec2(-k1.y, k1.x) - vec2(0.0, 1.0); float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r); return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y); }
vec4 transition(vec2 uv) {
  vec2 p = (uv - 0.5) * vec2(aspect(), 1.0); float s = uProg * 3.2 + 0.0001; float d;
  if (uVariant < 0.5) d = (abs(p.x) + abs(p.y)) - s * 0.5;
  else if (uVariant < 1.5) d = sdHeart(p / s * 1.4 + vec2(0.0, 0.5)) * s / 1.4;
  else if (uVariant < 2.5) d = sdStar(p / s * 2.0, 0.5) * s / 2.0;
  else { vec2 q = p / s; d = max(abs(q.x) * 0.866 + q.y * 0.5, -q.y) * s - s * 0.25; }
  return mix(getFrom(uv), getTo(uv), smoothstep(0.004, -0.004, d));
}`;

T.checker = `vec4 transition(vec2 uv) { float n = max(2.0, uVariant); vec2 id = floor(uv * vec2(n * aspect(), n)); float odd = mod(id.x + id.y, 2.0); float p = clamp(uProg * 2.0 - odd, 0.0, 1.0); vec2 f = fract(uv * vec2(n * aspect(), n)); return mix(getFrom(uv), getTo(uv), step(f.y, p)); }`;

T.speedramp = `vec4 transition(vec2 uv) {
  float p = uProg; float k = sin(p * 3.14159) * uIntensity; vec2 c = vec2(0.5); vec4 acc = vec4(0.0);
  for (int i = 0; i < 16; i++) { float s = 1.0 - k * 0.25 * float(i) / 15.0; vec2 u = c + (uv - c) * s; u.x += (uVariant > 0.5 ? 1.0 : 0.0) * k * 0.05 * float(i) / 15.0; acc += mix(getFrom(u), getTo(u), smoothstep(0.45, 0.55, p)); }
  vec4 c2 = acc / 16.0; return vec4(c2.rgb * (1.0 + k * 0.3), c2.a);
}`;

T.flip = `vec4 transition(vec2 uv) {
  float p = uProg; float ang = p * 3.14159; float c = cos(ang); bool horiz = abs(uDir.x) > 0.5;
  float coord = horiz ? uv.x : uv.y; float w = abs(c); if (w < 0.001) return vec4(0.0);
  float q = (coord - 0.5) / w + 0.5; float persp = 1.0 + (horiz ? (uv.y - 0.5) : (uv.x - 0.5)) * sin(ang) * 0.3 * sign(c);
  vec2 u = horiz ? vec2(q, (uv.y - 0.5) * persp + 0.5) : vec2((uv.x - 0.5) * persp + 0.5, q);
  float shade = 0.6 + 0.4 * w; vec4 col = c > 0.0 ? getFrom(u) : getTo(vec2(horiz ? 1.0 - u.x : u.x, horiz ? u.y : 1.0 - u.y)); return col * shade * step(0.0, q) * step(q, 1.0);
}`;

T.cube = `vec4 transition(vec2 uv) {
  vec2 d = vec2(uDir.x, -uDir.y); bool horiz = abs(d.x) > 0.5; float coord = horiz ? uv.x : uv.y; float sgn = horiz ? d.x : d.y; float p = uProg;
  float split = sgn > 0.0 ? p : 1.0 - p; float persp = 0.25 * sin(p * 3.14159);
  if (sgn > 0.0 ? coord < split : coord > split) {
    float lc = sgn > 0.0 ? coord / max(0.001, split) : (coord - split) / max(0.001, 1.0 - split);
    float other = horiz ? uv.y : uv.x; float sq = (other - 0.5) * (1.0 + persp * (sgn > 0.0 ? 1.0 - lc : lc)) + 0.5;
    vec2 u = horiz ? vec2(lc, sq) : vec2(sq, lc); return getTo(u) * (0.7 + 0.3 * p);
  }
  float lc = sgn > 0.0 ? (coord - split) / max(0.001, 1.0 - split) : coord / max(0.001, split);
  float other = horiz ? uv.y : uv.x; float sq = (other - 0.5) * (1.0 + persp * (sgn > 0.0 ? lc : 1.0 - lc)) + 0.5;
  vec2 u = horiz ? vec2(lc, sq) : vec2(sq, lc); return getFrom(u) * (1.0 - 0.3 * p);
}`;

T.pageturn = `vec4 transition(vec2 uv) {
  float p = uProg; float edge = 1.0 - p * 1.2 + (1.0 - uv.y) * 0.2 * p;
  if (uv.x < edge) return getFrom(uv);
  float back = edge + (edge - uv.x) * -1.0; if (back < 1.0 && back > edge && uv.x < edge + (1.0 - edge) * 0.5) { vec4 f = getFrom(vec2(2.0 * edge - uv.x + (1.0 - edge), uv.y)); return mix(getTo(uv), vec4(f.rgb * 0.6 + 0.3 * f.a, f.a), 0.85); }
  float shadow = smoothstep(0.0, 0.08, uv.x - edge); return getTo(uv) * (0.6 + 0.4 * shadow);
}`;

T.door = `vec4 transition(vec2 uv) {
  float p = uProg; float open = p * 0.5; vec4 bg = getTo(uv);
  if (uv.x < 0.5 - open) { float lc = uv.x / max(0.001, 0.5 - open) * 0.5; float persp = 1.0 + p * 0.4 * (lc * 2.0); vec4 c = getFrom(vec2(lc, (uv.y - 0.5) * persp + 0.5)); return c * (1.0 - p * 0.5); }
  if (uv.x > 0.5 + open) { float lc = 0.5 + (uv.x - 0.5 - open) / max(0.001, 0.5 - open) * 0.5; float persp = 1.0 + p * 0.4 * ((1.0 - lc) * 2.0); vec4 c = getFrom(vec2(lc, (uv.y - 0.5) * persp + 0.5)); return c * (1.0 - p * 0.5); }
  return bg;
}`;

T.fold = `vec4 transition(vec2 uv) { float p = uProg; float fold = 1.0 - p; if (uv.x > fold) return getTo(uv); vec2 u = vec2(uv.x / max(0.001, fold), uv.y); vec4 c = getFrom(u); return over(c * (0.7 + 0.3 * u.x), getTo(uv)) ; }`;

T.bokeh = `vec4 transition(vec2 uv) {
  float p = uProg; float k = sin(p * 3.14159); vec4 base = mix(discFrom(uv, k * 0.05), discTo(uv, k * 0.05), p);
  vec2 asp = vec2(aspect(), 1.0); vec2 q = uv * asp * 5.0; vec2 id = floor(q); vec2 f = fract(q) - 0.5; float h = hash(id);
  vec2 o = (vec2(h, hash(id + 3.0)) - 0.5) * 0.6; float b = smoothstep(0.3 * h + 0.1, 0.2 * h, length(f - o)) * step(0.5, h);
  vec3 add = uColor * b * k * 0.8 * uIntensity; return vec4(base.rgb + add, max(base.a, luma(add)));
}`;

T.neonsweep = `vec4 transition(vec2 uv) {
  vec2 d = normalize(vec2(uDir.x, -uDir.y)); float proj = dot(uv - 0.5, d) * 0.7071 * 1.414 + 0.5; float front = uProg * 1.3 - 0.15;
  float m = step(proj, front); vec4 base = mix(getFrom(uv), getTo(uv), m);
  float line = exp(-abs(proj - front) * 60.0) * sin(uProg * 3.14159) * 1.5 * uIntensity;
  return vec4(base.rgb + uColor * line, max(base.a, clamp(line, 0.0, 1.0)));
}`;

export const TRANSITION_SHADERS = T;
