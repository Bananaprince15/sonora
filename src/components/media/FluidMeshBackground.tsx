import React, { useEffect, useRef, useState } from 'react';
import { useUiStore } from '@/stores/uiStore';
import type { AmbientPalette } from '@/utils/colorExtract';
import { useMotionSafe } from '@/utils/motion';

export interface FluidMeshBackgroundProps {
  palette: AmbientPalette;
  isPlaying: boolean;
  bassEnergy?: number | null;
  intensity?: 'player' | 'lyrics';
  className?: string;
}

const CROSSFADE_MS = 750;
const NOISE_SVG_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 128 128' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E\")";

const VERTEX_SHADER_SRC = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Smooth organic domain-warped fluid color clouds — zero rings, waves, or hard edges.
const FRAGMENT_SHADER_SRC = `
precision mediump float;
uniform vec2 u_resolution;
uniform float u_time;
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform vec3 u_c4;
uniform float u_brightness;

void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  vec2 p = uv * 2.0 - 1.0;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  p.x *= aspect;

  float t = u_time;

  // Gentle organic swirling warp
  vec2 q = p;
  q.x += 0.38 * sin(p.y * 1.15 + t * 0.42) + 0.18 * cos(p.x * 1.4 - t * 0.27);
  q.y += 0.36 * cos(p.x * 1.05 - t * 0.34) + 0.20 * sin(p.y * 1.3 + t * 0.31);

  vec2 c0p = vec2(-0.55 + 0.42 * sin(t * 0.29), 0.52 + 0.26 * cos(t * 0.23));
  vec2 c1p = vec2(0.58 + 0.34 * cos(t * 0.21), 0.28 + 0.32 * sin(t * 0.33));
  vec2 c2p = vec2(-0.34 + 0.45 * cos(t * 0.19), -0.44 + 0.28 * sin(t * 0.27));
  vec2 c3p = vec2(0.42 + 0.38 * sin(t * 0.25), -0.52 + 0.24 * cos(t * 0.22));

  float w0 = exp(-1.65 * dot(q - c0p, q - c0p));
  float w1 = exp(-1.45 * dot(q - c1p, q - c1p));
  float w2 = exp(-1.55 * dot(q - c2p, q - c2p));
  float w3 = exp(-1.50 * dot(q - c3p, q - c3p));

  vec3 col = u_c4;
  col = mix(col, u_c3, clamp(w3 * 0.92, 0.0, 1.0));
  col = mix(col, u_c2, clamp(w2 * 0.86, 0.0, 1.0));
  col = mix(col, u_c1, clamp(w1 * 0.84, 0.0, 1.0));
  col = mix(col, u_c0, clamp(w0 * 0.78, 0.0, 1.0));

  // Subtle corner vignette for OLED depth
  float vig = 1.0 - smoothstep(0.65, 1.95, length(p));
  col *= (0.78 + 0.26 * vig) * u_brightness;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function writePaletteToBuffer(palette: AmbientPalette, buf: Float32Array): void {
  for (let i = 0; i < 5; i++) {
    const rgb = palette.meshRgb[i] ?? [0.05, 0.08, 0.14];
    buf[i * 3] = rgb[0];
    buf[i * 3 + 1] = rgb[1];
    buf[i * 3 + 2] = rgb[2];
  }
}

function easeOutCubic(t: number): number {
  const inv = 1 - Math.max(0, Math.min(1, t));
  return 1 - inv * inv * inv;
}

function toByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

/**
 * Full-bleed Apple Music-style GPU Fluid Mesh background:
 * - Primary: low-res WebGL fragment shader smoothly swirling 5 extracted artwork colors.
 * - Fallback: 2D Canvas multi-blob blurred mesh (also safe in jsdom tests).
 * - Smooth 750ms RGB crossfade between tracks, calm breathing when paused.
 * - Static 2.5% monochrome anti-banding grain + dark luminance scrim for crisp white typography.
 */
export const FluidMeshBackground: React.FC<FluidMeshBackgroundProps> = ({
  palette,
  isPlaying,
  bassEnergy = null,
  intensity = 'player',
  className = '',
}) => {
  const liteMode = useUiStore((s) => s.liteMode);
  const motionSafe = useMotionSafe();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglLost, setWebglLost] = useState(false);
  const [rendererMode, setRendererMode] = useState<'webgl' | '2d' | 'lite'>(
    liteMode ? 'lite' : 'webgl'
  );

  // Interpolation refs survive palette updates without recreating WebGL context
  const fromRgbRef = useRef<Float32Array>(new Float32Array(15));
  const currRgbRef = useRef<Float32Array>(new Float32Array(15));
  const targetRgbRef = useRef<Float32Array>(new Float32Array(15));
  const fadeStartRef = useRef<number>(0);
  const initializedRef = useRef<boolean>(false);
  const playingRef = useRef<boolean>(isPlaying);
  const bassEnergyRef = useRef<number | null>(bassEnergy);
  const motionSafeRef = useRef<boolean>(motionSafe);
  const intensityRef = useRef<'player' | 'lyrics'>(intensity);
  const wakeRenderRef = useRef<(() => void) | null>(null);

  playingRef.current = isPlaying;
  bassEnergyRef.current = bassEnergy;
  motionSafeRef.current = motionSafe;
  intensityRef.current = intensity;

  useEffect(() => {
    if (!initializedRef.current) {
      writePaletteToBuffer(palette, fromRgbRef.current);
      writePaletteToBuffer(palette, currRgbRef.current);
      writePaletteToBuffer(palette, targetRgbRef.current);
      initializedRef.current = true;
      fadeStartRef.current = performance.now() - CROSSFADE_MS;
      wakeRenderRef.current?.();
      return;
    }
    fromRgbRef.current.set(currRgbRef.current);
    writePaletteToBuffer(palette, targetRgbRef.current);
    fadeStartRef.current = performance.now();
    wakeRenderRef.current?.();
  }, [palette]);

  useEffect(() => {
    wakeRenderRef.current?.();
  }, [isPlaying, motionSafe, intensity]);

  useEffect(() => {
    if (liteMode) {
      setRendererMode('lite');
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      setRendererMode('2d');
      return;
    }

    let gl: WebGLRenderingContext | null = null;
    let program: WebGLProgram | null = null;
    let vertexBuffer: WebGLBuffer | null = null;
    let ctx2d: CanvasRenderingContext2D | null = null;
    let useWebGl = false;

    let uniforms: {
      res: WebGLUniformLocation | null;
      time: WebGLUniformLocation | null;
      bright: WebGLUniformLocation | null;
      colors: (WebGLUniformLocation | null)[];
    } | null = null;

    const initWebGl = (): boolean => {
      try {
        const ctx =
          canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: false }) ||
          (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
        if (!ctx) return false;
        const vs = compileShader(ctx, ctx.VERTEX_SHADER, VERTEX_SHADER_SRC);
        const fs = compileShader(ctx, ctx.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
        if (!vs || !fs) return false;
        const prog = ctx.createProgram();
        if (!prog) return false;
        ctx.attachShader(prog, vs);
        ctx.attachShader(prog, fs);
        ctx.linkProgram(prog);
        if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) {
          ctx.deleteProgram(prog);
          return false;
        }
        ctx.useProgram(prog);
        const vbo = ctx.createBuffer();
        ctx.bindBuffer(ctx.ARRAY_BUFFER, vbo);
        ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), ctx.STATIC_DRAW);
        const loc = ctx.getAttribLocation(prog, 'a_pos');
        ctx.enableVertexAttribArray(loc);
        ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);

        gl = ctx;
        program = prog;
        vertexBuffer = vbo;
        uniforms = {
          res: ctx.getUniformLocation(prog, 'u_resolution'),
          time: ctx.getUniformLocation(prog, 'u_time'),
          bright: ctx.getUniformLocation(prog, 'u_brightness'),
          colors: [
            ctx.getUniformLocation(prog, 'u_c0'),
            ctx.getUniformLocation(prog, 'u_c1'),
            ctx.getUniformLocation(prog, 'u_c2'),
            ctx.getUniformLocation(prog, 'u_c3'),
            ctx.getUniformLocation(prog, 'u_c4'),
          ],
        };
        return true;
      } catch {
        return false;
      }
    };

    useWebGl = webglLost ? false : initWebGl();
    if (!useWebGl) {
      try {
        ctx2d = canvas.getContext('2d');
      } catch {
        ctx2d = null;
      }
    }
    setRendererMode(useWebGl ? 'webgl' : '2d');

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      useWebGl = false;
      gl = null;
      setWebglLost(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);

    const resize = () => {
      const w = canvas.clientWidth || window.innerWidth || 360;
      const h = canvas.clientHeight || window.innerHeight || 720;
      const capW = useWebGl ? Math.min(288, Math.max(120, Math.round(w * 0.42))) : Math.min(180, Math.max(96, Math.round(w * 0.28)));
      const capH = Math.max(96, Math.round((capW * h) / Math.max(1, w)));
      if (canvas.width !== capW || canvas.height !== capH) {
        canvas.width = capW;
        canvas.height = capH;
      }
    };
    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    let lastNow = performance.now();
    let driftTime = 1.4;
    let speed = playingRef.current ? 1.0 : 0.12;
    let active = true;
    let loopRunning = true;

    const renderFrame = (now: number) => {
      if (!active) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      let targetSpeed = 0;
      if (motionSafeRef.current) {
        if (!playingRef.current) {
          targetSpeed = 0.08;
        } else if (typeof bassEnergyRef.current === 'number') {
          const clampedBass = Math.max(0, Math.min(1, bassEnergyRef.current));
          targetSpeed = 1.0 + clampedBass * 0.35;
        } else {
          targetSpeed = 1.0 + (0.5 + 0.5 * Math.sin(now * 0.0022)) * 0.16;
        }
      }
      speed += (targetSpeed - speed) * Math.min(1, dt * 3.0);
      driftTime += dt * 0.22 * speed;

      // Smooth 750ms RGB crossfade
      const fadeT = easeOutCubic((now - fadeStartRef.current) / CROSSFADE_MS);
      const from = fromRgbRef.current;
      const target = targetRgbRef.current;
      const curr = currRgbRef.current;
      for (let i = 0; i < 15; i++) {
        curr[i] = (from[i] ?? 0) + ((target[i] ?? 0) - (from[i] ?? 0)) * fadeT;
      }

      const bright = intensityRef.current === 'lyrics' ? 0.88 : 1.0;

      if (useWebGl && gl && uniforms) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(uniforms.res, canvas.width, canvas.height);
        gl.uniform1f(uniforms.time, driftTime);
        gl.uniform1f(uniforms.bright, bright);
        for (let i = 0; i < 5; i++) {
          gl.uniform3f(
            uniforms.colors[i] ?? null,
            curr[i * 3] ?? 0,
            curr[i * 3 + 1] ?? 0,
            curr[i * 3 + 2] ?? 0
          );
        }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else if (ctx2d) {
        const w = canvas.width;
        const h = canvas.height;
        ctx2d.fillStyle = `rgb(${toByte(curr[12] ?? 0.04)}, ${toByte(curr[13] ?? 0.05)}, ${toByte(curr[14] ?? 0.08)})`;
        ctx2d.fillRect(0, 0, w, h);

        const blobs = [
          { idx: 0, x: 0.28 + 0.22 * Math.sin(driftTime * 1.1), y: 0.24 + 0.14 * Math.cos(driftTime * 0.9), r: 0.72 },
          { idx: 3, x: 0.74 + 0.18 * Math.cos(driftTime * 0.8), y: 0.34 + 0.18 * Math.sin(driftTime * 1.2), r: 0.68 },
          { idx: 6, x: 0.34 + 0.2 * Math.cos(driftTime * 0.7), y: 0.74 + 0.14 * Math.sin(driftTime * 1.0), r: 0.66 },
          { idx: 9, x: 0.72 + 0.18 * Math.sin(driftTime * 0.95), y: 0.78 + 0.12 * Math.cos(driftTime * 0.85), r: 0.68 },
        ];
        for (const b of blobs) {
          const cx = b.x * w;
          const cy = b.y * h;
          const rad = Math.max(w, h) * b.r;
          const r = toByte((curr[b.idx] ?? 0.1) * bright);
          const g = toByte((curr[b.idx + 1] ?? 0.12) * bright);
          const bl = toByte((curr[b.idx + 2] ?? 0.18) * bright);
          const grad = ctx2d.createRadialGradient(cx, cy, 0, cx, cy, rad);
          grad.addColorStop(0, `rgba(${r}, ${g}, ${bl}, 0.85)`);
          grad.addColorStop(1, `rgba(${r}, ${g}, ${bl}, 0)`);
          ctx2d.fillStyle = grad;
          ctx2d.fillRect(0, 0, w, h);
        }
      }

      if (!document.hidden && (motionSafeRef.current || fadeT < 1)) {
        loopRunning = true;
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        loopRunning = false;
      }
    };

    wakeRenderRef.current = () => {
      if (!active || document.hidden || loopRunning) return;
      loopRunning = true;
      lastNow = performance.now();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    const onVisibility = () => {
      if (!document.hidden && active) {
        loopRunning = true;
        lastNow = performance.now();
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      wakeRenderRef.current = null;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      if (gl) {
        if (vertexBuffer) gl.deleteBuffer(vertexBuffer);
        if (program) gl.deleteProgram(program);
      }
    };
  }, [liteMode, webglLost]);

  const scrimGradient =
    intensity === 'lyrics'
      ? 'linear-gradient(180deg, rgba(9,9,11,0.52) 0%, rgba(9,9,11,0.36) 40%, rgba(9,9,11,0.58) 76%, rgba(9,9,11,0.86) 100%)'
      : 'linear-gradient(180deg, rgba(9,9,11,0.32) 0%, rgba(9,9,11,0.16) 36%, rgba(9,9,11,0.54) 72%, rgba(9,9,11,0.86) 100%)';

  return (
    <div
      className={`sn-fluid-mesh ${className}`.trim()}
      data-renderer-mode={rendererMode}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 0,
        backgroundColor: palette.deepHex || '#09090B',
      }}
    >
      {!liteMode && (
        <canvas
          key={webglLost ? '2d' : 'gl'}
          ref={canvasRef}
          data-fluid-mesh="true"
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            filter: rendererMode === '2d' ? 'blur(42px) saturate(140%)' : undefined,
            transform: rendererMode === '2d' ? 'scale(1.18)' : undefined,
          }}
        />
      )}

      {/* Subtle static 2.5% monochrome noise grain to eliminate OLED color banding */}
      <div
        data-film-grain="true"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: NOISE_SVG_DATA_URI,
          backgroundSize: '128px 128px',
          opacity: 0.025,
          mixBlendMode: 'overlay',
          pointerEvents: 'none',
        }}
      />

      {/* Dark luminance scrim keeping white typography legible over bright covers */}
      <div
        data-mesh-scrim="true"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: scrimGradient,
          pointerEvents: 'none',
        }}
      />
    </div>
  );
};
