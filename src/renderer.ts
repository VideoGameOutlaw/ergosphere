import { buildBlackbodyLut, LUT_MAX_T, LUT_MIN_T } from './color.ts';
import {
  BLUR_SHADER,
  BRIGHT_SHADER,
  COMPOSITE_SHADER,
  SCENE_SHADER,
  VERTEX_SHADER,
} from './shader.ts';
import type { CameraBasis, CameraState } from './physics.ts';
import { clamp } from './physics.ts';
import type { ViewState } from './url-state.ts';

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  width: number;
  height: number;
}

function compile(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Could not create shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown shader error';
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function link(
  gl: WebGL2RenderingContext,
  vsSource: string,
  fsSource: string,
): WebGLProgram {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSource);
  const program = gl.createProgram();
  if (!program) throw new Error('Could not create program');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, 'aPos');
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'unknown link error';
    gl.deleteProgram(program);
    throw new Error(log);
  }
  return program;
}

export function qualityParameters(quality: number): {
  maxSteps: number;
  stepScale: number;
  samples: number;
} {
  const q = clamp(quality, 0, 1);
  return {
    maxSteps: Math.round(150 + 350 * q),
    stepScale: 0.14 * Math.pow(0.28, q),
    samples: q > 0.85 ? 4 : 1,
  };
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private readonly sceneProgram: WebGLProgram;
  private readonly brightProgram: WebGLProgram;
  private readonly blurProgram: WebGLProgram;
  private readonly compositeProgram: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly lut: WebGLTexture;
  private readonly canvas: HTMLCanvasElement;
  private sceneTarget: Target | null = null;
  private bloomA: Target | null = null;
  private bloomB: Target | null = null;
  private width = 1;
  private height = 1;
  private readonly hdr: boolean;
  private readonly locations = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;

    const floatExt =
      gl.getExtension('EXT_color_buffer_float') ??
      gl.getExtension('EXT_color_buffer_half_float');
    this.hdr = floatExt !== null;
    if (this.hdr) {
      gl.getExtension('OES_texture_float_linear');
    }

    this.sceneProgram = link(gl, VERTEX_SHADER, SCENE_SHADER);
    this.brightProgram = link(gl, VERTEX_SHADER, BRIGHT_SHADER);
    this.blurProgram = link(gl, VERTEX_SHADER, BLUR_SHADER);
    this.compositeProgram = link(gl, VERTEX_SHADER, COMPOSITE_SHADER);

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Could not create vertex array');
    this.vao = vao;
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    if (!buffer) throw new Error('Could not create buffer');
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.lut = this.createLut();
  }

  private createLut(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error('Could not create LUT texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      256,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      buildBlackbodyLut(),
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  private createTarget(width: number, height: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) throw new Error('Could not create render target');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const internal = this.hdr ? gl.RGBA16F : gl.RGBA8;
    const type = this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);
      throw new Error('Render target incomplete');
    }
    return { tex, fbo, width, height };
  }

  private destroyTarget(target: Target | null): void {
    if (!target) return;
    this.gl.deleteTexture(target.tex);
    this.gl.deleteFramebuffer(target.fbo);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number, scale: number): boolean {
    const effectiveDpr = clamp(dpr, 1, 2);
    const ratio = clamp(effectiveDpr * scale, 0.25, 2);
    const width = Math.max(1, Math.round(cssWidth * ratio));
    const height = Math.max(1, Math.round(cssHeight * ratio));
    if (width === this.width && height === this.height) return false;
    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;
    this.destroyTarget(this.sceneTarget);
    this.destroyTarget(this.bloomA);
    this.destroyTarget(this.bloomB);
    this.sceneTarget = this.createTarget(width, height);
    const bw = Math.max(1, Math.floor(width / 2));
    const bh = Math.max(1, Math.floor(height / 2));
    this.bloomA = this.createTarget(bw, bh);
    this.bloomB = this.createTarget(bw, bh);
    return true;
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  private uniform(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    let map = this.locations.get(program);
    if (!map) {
      map = new Map();
      this.locations.set(program, map);
    }
    if (map.has(name)) return map.get(name) ?? null;
    const loc = this.gl.getUniformLocation(program, name);
    map.set(name, loc);
    return loc;
  }

  render(
    view: ViewState,
    camera: CameraState,
    basis: CameraBasis,
    time: number,
  ): void {
    const gl = this.gl;
    const scene = this.sceneTarget;
    const bloomA = this.bloomA;
    const bloomB = this.bloomB;
    if (!scene || !bloomA || !bloomB) return;

    const quality = qualityParameters(view.quality);
    const aspect = this.width / Math.max(1, this.height);
    const tanHalf = Math.tan((camera.fovDeg * Math.PI) / 360);

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.sceneProgram);
    gl.bindVertexArray(this.vao);
    const use = (name: string, set: () => void): void => {
      const loc = this.uniform(this.sceneProgram, name);
      if (loc) set();
    };
    use('uRes', () => gl.uniform2f(this.uniform(this.sceneProgram, 'uRes'), this.width, this.height));
    use('uAspect', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uAspect'), aspect));
    use('uTanHalf', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uTanHalf'), tanHalf));
    use('uCamForward', () =>
      gl.uniform3f(this.uniform(this.sceneProgram, 'uCamForward'), basis.forward.x, basis.forward.y, basis.forward.z),
    );
    use('uCamRight', () =>
      gl.uniform3f(this.uniform(this.sceneProgram, 'uCamRight'), basis.right.x, basis.right.y, basis.right.z),
    );
    use('uCamUp', () =>
      gl.uniform3f(this.uniform(this.sceneProgram, 'uCamUp'), basis.up.x, basis.up.y, basis.up.z),
    );
    use('uCamPos', () =>
      gl.uniform3f(this.uniform(this.sceneProgram, 'uCamPos'), basis.position.x, basis.position.y, basis.position.z),
    );
    use('uSamples', () => gl.uniform1i(this.uniform(this.sceneProgram, 'uSamples'), quality.samples));
    use('uCamR', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uCamR'), basis.r));
    use('uSpin', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uSpin'), view.spin));
    use('uRin', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uRin'), view.diskInner));
    use('uRout', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uRout'), view.diskOuter));
    use('uTemp', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uTemp'), view.temperature));
    use('uDoppler', () => gl.uniform1i(this.uniform(this.sceneProgram, 'uDoppler'), view.doppler ? 1 : 0));
    use('uDisk', () => gl.uniform1i(this.uniform(this.sceneProgram, 'uDisk'), view.disk ? 1 : 0));
    use('uGrid', () => gl.uniform1i(this.uniform(this.sceneProgram, 'uGrid'), view.grid ? 1 : 0));
    const spinBoost = 1 + 1.2 * Math.max(0, (view.spin - 0.9) / 0.098);
    const maxSteps = Math.min(800, Math.round(quality.maxSteps * spinBoost));
    use('uMaxSteps', () => gl.uniform1i(this.uniform(this.sceneProgram, 'uMaxSteps'), maxSteps));
    use('uStepScale', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uStepScale'), quality.stepScale));
    use('uTime', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uTime'), time));
    use('uLutMin', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uLutMin'), Math.log(LUT_MIN_T)));
    use('uLutMax', () => gl.uniform1f(this.uniform(this.sceneProgram, 'uLutMax'), Math.log(LUT_MAX_T)));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    use('uBlackbody', () => gl.uniform1i(this.uniform(this.sceneProgram, 'uBlackbody'), 0));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomA.fbo);
    gl.viewport(0, 0, bloomA.width, bloomA.height);
    gl.useProgram(this.brightProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    const brightRes = this.uniform(this.brightProgram, 'uScene');
    if (brightRes) gl.uniform1i(brightRes, 0);
    const threshold = this.uniform(this.brightProgram, 'uThreshold');
    if (threshold) gl.uniform1f(threshold, this.hdr ? 0.8 : 0.5);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomB.fbo);
    gl.viewport(0, 0, bloomB.width, bloomB.height);
    gl.useProgram(this.blurProgram);
    gl.bindTexture(gl.TEXTURE_2D, bloomA.tex);
    const blurTex = this.uniform(this.blurProgram, 'uTex');
    if (blurTex) gl.uniform1i(blurTex, 0);
    const texel = this.uniform(this.blurProgram, 'uTexel');
    const blurScale = this.height / 900;
    if (texel) gl.uniform2f(texel, blurScale / bloomA.width, blurScale / bloomA.height);
    const dir = this.uniform(this.blurProgram, 'uDir');
    if (dir) gl.uniform2f(dir, 1, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomA.fbo);
    gl.viewport(0, 0, bloomA.width, bloomA.height);
    gl.bindTexture(gl.TEXTURE_2D, bloomB.tex);
    if (dir) gl.uniform2f(dir, 0, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.compositeProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomA.tex);
    const sceneLoc = this.uniform(this.compositeProgram, 'uScene');
    if (sceneLoc) gl.uniform1i(sceneLoc, 0);
    const bloomLoc = this.uniform(this.compositeProgram, 'uBloom');
    if (bloomLoc) gl.uniform1i(bloomLoc, 1);
    const expLoc = this.uniform(this.compositeProgram, 'uExposure');
    if (expLoc) gl.uniform1f(expLoc, view.exposure);
    const strengthLoc = this.uniform(this.compositeProgram, 'uBloomStrength');
    if (strengthLoc) gl.uniform1f(strengthLoc, 0.45);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  toPng(): Promise<Blob | null> {
    return new Promise((resolve) => {
      this.canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
  }
}
