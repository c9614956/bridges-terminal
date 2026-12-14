import { useEffect, useRef } from 'react';

interface WaveSpec {
  baseY: number;
  amplitude: number;
  kBase: number;
  kChirp: number;
  speed: number;
  phase: number;
  harmonicRatio: number;
  harmonicPhase: number;
  fillAlpha: number;
  strokeAlpha: number;
  lineWidth: number;
}

const WAVE_SPECS: readonly WaveSpec[] = [
  {
    baseY: 32,
    amplitude: 16.5,
    kBase: 4.2,
    kChirp: 9.5,
    speed: 2.15,
    phase: 0.0,
    harmonicRatio: 1.72,
    harmonicPhase: 0.8,
    fillAlpha: 0.16,
    strokeAlpha: 0.5,
    lineWidth: 1.25,
  },
  {
    baseY: 36,
    amplitude: 19.0,
    kBase: 5.4,
    kChirp: 13.5,
    speed: 1.58,
    phase: 2.35,
    harmonicRatio: 2.15,
    harmonicPhase: 3.1,
    fillAlpha: 0.13,
    strokeAlpha: 0.42,
    lineWidth: 1.1,
  },
  {
    baseY: 28,
    amplitude: 15.0,
    kBase: 6.8,
    kChirp: 16.5,
    speed: 2.72,
    phase: 4.45,
    harmonicRatio: 1.48,
    harmonicPhase: 1.9,
    fillAlpha: 0.11,
    strokeAlpha: 0.38,
    lineWidth: 1.0,
  },
  {
    baseY: 39,
    amplitude: 17.5,
    kBase: 3.6,
    kChirp: 19.0,
    speed: 1.24,
    phase: 1.15,
    harmonicRatio: 2.35,
    harmonicPhase: 4.7,
    fillAlpha: 0.1,
    strokeAlpha: 0.34,
    lineWidth: 0.95,
  },
];

/**
 * Continuous color stops keyed by total series LV:
 *  1~5  White  -> 6~10 Blue -> 11~15 Green -> 16~20 Yellow -> 21~25 Red -> 26+ Purple
 */
const LV_COLOR_STOPS: ReadonlyArray<{
  lv: number;
  rgb: [number, number, number];
}> = [
  { lv: 1, rgb: [220, 232, 245] }, // 白
  { lv: 6, rgb: [94, 184, 214] }, // 藍
  { lv: 11, rgb: [82, 198, 146] }, // 綠
  { lv: 16, rgb: [226, 196, 86] }, // 黃
  { lv: 21, rgb: [222, 96, 96] }, // 紅
  { lv: 26, rgb: [168, 120, 226] }, // 紫
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function interpolateSeriesWaveRgb(
  totalDifficulty: number,
): { rgb: [number, number, number]; crestRgb: [number, number, number] } {
  const clamped = Math.max(1, totalDifficulty);
  const lastStop = LV_COLOR_STOPS[LV_COLOR_STOPS.length - 1];
  if (clamped >= lastStop.lv) {
    const [r, g, b] = lastStop.rgb;
    return {
      rgb: [r, g, b],
      crestRgb: [
        Math.round(lerp(r, 255, 0.35)),
        Math.round(lerp(g, 255, 0.35)),
        Math.round(lerp(b, 255, 0.35)),
      ],
    };
  }

  for (let i = 0; i < LV_COLOR_STOPS.length - 1; i++) {
    const curr = LV_COLOR_STOPS[i];
    const next = LV_COLOR_STOPS[i + 1];
    if (clamped >= curr.lv && clamped <= next.lv) {
      const t = (clamped - curr.lv) / (next.lv - curr.lv);
      const r = Math.round(lerp(curr.rgb[0], next.rgb[0], t));
      const g = Math.round(lerp(curr.rgb[1], next.rgb[1], t));
      const b = Math.round(lerp(curr.rgb[2], next.rgb[2], t));
      return {
        rgb: [r, g, b],
        crestRgb: [
          Math.round(lerp(r, 255, 0.35)),
          Math.round(lerp(g, 255, 0.35)),
          Math.round(lerp(b, 255, 0.35)),
        ],
      };
    }
  }

  const [r, g, b] = LV_COLOR_STOPS[0].rgb;
  return {
    rgb: [r, g, b],
    crestRgb: [248, 252, 255],
  };
}

const CANVAS_W = 320;
const CANVAS_H = 60;
const STEP_PX = 4;

interface SeriesWaveCanvasProps {
  totalDifficulty: number;
  waveCount: 1 | 2 | 3 | 4;
}

export function SeriesWaveCanvas({
  totalDifficulty,
  waveCount,
}: SeriesWaveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { rgb, crestRgb } = interpolateSeriesWaveRgb(totalDifficulty);
  const [r, g, b] = rgb;
  const [cr, cg, cb] = crestRgb;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;

    function drawFrame(nowMs: number) {
      if (!ctx) return;
      const t = nowMs * 0.001;
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      const activeSpecs = WAVE_SPECS.slice(0, waveCount);

      for (let i = 0; i < activeSpecs.length; i += 1) {
        const spec = activeSpecs[i];
        const pts: Array<[number, number]> = [];

        for (let x = 0; x <= CANVAS_W; x += STEP_PX) {
          const u = x / CANVAS_W;
          const env = Math.pow(u, 2.25);
          const spatial = spec.kBase * u + spec.kChirp * u * u;
          const primary = Math.sin(spatial - spec.speed * t + spec.phase);
          const harmonic = Math.sin(
            spatial * spec.harmonicRatio -
              spec.speed * 1.42 * t +
              spec.harmonicPhase,
          );
          const y =
            spec.baseY + (primary * 0.68 + harmonic * 0.32) * spec.amplitude * env;
          pts.push([x, y]);
        }

        // Translucent silk fill fading smoothly from left (0) to right
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let p = 1; p < pts.length; p += 1) {
          ctx.lineTo(pts[p][0], pts[p][1]);
        }
        ctx.lineTo(CANVAS_W, CANVAS_H);
        ctx.lineTo(0, CANVAS_H);
        ctx.closePath();

        const fillGrad = ctx.createLinearGradient(0, 0, CANVAS_W, 0);
        fillGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
        fillGrad.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, 0)`);
        fillGrad.addColorStop(0.66, `rgba(${r}, ${g}, ${b}, ${spec.fillAlpha * 0.65})`);
        fillGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${spec.fillAlpha})`);
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // Crisp glowing wave crest stroke fading smoothly from left (0) to right
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let p = 1; p < pts.length; p += 1) {
          ctx.lineTo(pts[p][0], pts[p][1]);
        }
        const strokeGrad = ctx.createLinearGradient(0, 0, CANVAS_W, 0);
        strokeGrad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, 0)`);
        strokeGrad.addColorStop(0.26, `rgba(${cr}, ${cg}, ${cb}, 0)`);
        strokeGrad.addColorStop(
          0.62,
          `rgba(${cr}, ${cg}, ${cb}, ${spec.strokeAlpha * 0.6})`,
        );
        strokeGrad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, ${spec.strokeAlpha})`);
        ctx.strokeStyle = strokeGrad;
        ctx.lineWidth = spec.lineWidth;
        ctx.stroke();
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }

    drawFrame(performance.now());

    function handleVisibility() {
      if (document.hidden) {
        window.cancelAnimationFrame(rafId);
      } else if (!reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [r, g, b, cr, cg, cb, waveCount]);

  return (
    <span
      className="compact-series-wave-bg"
      style={
        {
          '--wave-glow-mid': `rgba(${r}, ${g}, ${b}, 0.1)`,
          '--wave-glow-end': `rgba(${r}, ${g}, ${b}, 0.28)`,
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        className="compact-series-wave-canvas"
        width={CANVAS_W}
        height={CANVAS_H}
      />
    </span>
  );
}
