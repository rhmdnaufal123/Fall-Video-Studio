// Thin WebGL2 helper: program cache, render-target pool and texture uploads.
import { VERT_FULLSCREEN } from "./glsl-common";

export interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

export interface Program {
  prog: WebGLProgram;
  loc: Map<string, WebGLUniformLocation | null>;
}

export class GPU {
  readonly gl: WebGL2RenderingContext;
  private programs = new Map<string, Program>();
  private pool: Target[] = [];
  private inUse = new Set<Target>();
  private quadVao: WebGLVertexArrayObject;
  private quadBuf: WebGLBuffer;
  readonly maxTexture: number;
  lost = false;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error("WebGL2 is not available in this browser. FALL VIDEO STUDIO needs WebGL2 for preview and rendering.");
    this.gl = gl;
    this.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.quadBuf = buf;
    this.quadVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.quadVao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if ("addEventListener" in canvas) {
      canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost = true; });
    }
  }

  program(key: string, frag: string, vert: string = VERT_FULLSCREEN): Program {
    const cached = this.programs.get(key);
    if (cached) return cached;
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new Error(`Shader "${key}" failed to compile: ${log}`);
      }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, vert);
    const fs = compile(gl.FRAGMENT_SHADER, frag);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, "aPos");
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`Program "${key}" failed to link: ${gl.getProgramInfoLog(prog)}`);
    const p: Program = { prog, loc: new Map() };
    this.programs.set(key, p);
    return p;
  }

  use(p: Program): void {
    this.gl.useProgram(p.prog);
  }

  u(p: Program, name: string): WebGLUniformLocation | null {
    if (!p.loc.has(name)) p.loc.set(name, this.gl.getUniformLocation(p.prog, name));
    return p.loc.get(name)!;
  }

  set1f(p: Program, n: string, v: number) { const l = this.u(p, n); if (l) this.gl.uniform1f(l, v); }
  set1i(p: Program, n: string, v: number) { const l = this.u(p, n); if (l) this.gl.uniform1i(l, v); }
  set2f(p: Program, n: string, a: number, b: number) { const l = this.u(p, n); if (l) this.gl.uniform2f(l, a, b); }
  set3f(p: Program, n: string, a: number, b: number, c: number) { const l = this.u(p, n); if (l) this.gl.uniform3f(l, a, b, c); }
  set4f(p: Program, n: string, a: number, b: number, c: number, d: number) { const l = this.u(p, n); if (l) this.gl.uniform4f(l, a, b, c, d); }
  set1fv(p: Program, n: string, v: Float32Array) { const l = this.u(p, n); if (l) this.gl.uniform1fv(l, v); }

  bindTex(p: Program, name: string, unit: number, tex: WebGLTexture, target: number = this.gl.TEXTURE_2D) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, tex);
    this.set1i(p, name, unit);
  }

  createTexture(): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Uploads an image/video/canvas into a texture (flipped so v=1 is the top row, premultiplied). */
  upload(tex: WebGLTexture, source: TexImageSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /** 256×1 RGBA curve lookup texture. */
  curvesTexture(tex: WebGLTexture | null, data: Uint8Array): WebGLTexture {
    const gl = this.gl;
    const t = tex ?? this.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return t;
  }

  lut3d(size: number, data: Uint8Array): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, size, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return t;
  }

  acquire(w: number, h: number): Target {
    w = Math.max(1, Math.min(this.maxTexture, Math.round(w)));
    h = Math.max(1, Math.min(this.maxTexture, Math.round(h)));
    const idx = this.pool.findIndex((t) => t.w === w && t.h === h);
    let t: Target;
    if (idx >= 0) t = this.pool.splice(idx, 1)[0];
    else {
      const gl = this.gl;
      const tex = this.createTexture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      t = { tex, fbo, w, h };
    }
    this.inUse.add(t);
    return t;
  }

  release(t: Target | null | undefined): void {
    if (!t || !this.inUse.has(t)) return;
    this.inUse.delete(t);
    this.pool.push(t);
    // Keep the pool bounded to limit GPU memory.
    while (this.pool.length > 24) {
      const old = this.pool.shift()!;
      this.gl.deleteTexture(old.tex);
      this.gl.deleteFramebuffer(old.fbo);
    }
  }

  bindTarget(t: Target | null, w?: number, h?: number): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
    gl.viewport(0, 0, t ? t.w : (w ?? gl.drawingBufferWidth), t ? t.h : (h ?? gl.drawingBufferHeight));
  }

  clear(r = 0, g = 0, b = 0, a = 0): void {
    const gl = this.gl;
    gl.clearColor(r, g, b, a);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  drawQuad(): void {
    const gl = this.gl;
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  /** Releases every pooled and in-use target (call between projects). */
  purge(): void {
    for (const t of [...this.pool, ...this.inUse]) {
      this.gl.deleteTexture(t.tex);
      this.gl.deleteFramebuffer(t.fbo);
    }
    this.pool = [];
    this.inUse.clear();
  }

  dispose(): void {
    this.purge();
    for (const p of this.programs.values()) this.gl.deleteProgram(p.prog);
    this.programs.clear();
    this.gl.deleteBuffer(this.quadBuf);
    this.gl.deleteVertexArray(this.quadVao);
  }
}

export function hexToRgb(color: string): [number, number, number] {
  const s = color.trim();
  if (s.startsWith("#")) {
    let h = s.slice(1);
    if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h.slice(0, 6), 16);
    if (Number.isFinite(n)) return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const parts = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [(parts[0] ?? 0) / 255, (parts[1] ?? 0) / 255, (parts[2] ?? 0) / 255];
  }
  return [0, 0, 0];
}
