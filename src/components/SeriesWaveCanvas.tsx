import { useEffect, useRef } from 'react';

export type SeriesWaveTier =
  | 'green'
  | 'yellow'
  | 'orange'
  | 'red'
  | 'purple'
  | 'white';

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

const TIER_PALETTES: Record<
  SeriesWaveTier,
  { rgb: [number, number, number]; crestRgb: [number, number, number] }
> = {
  green: { rgb: [98, 198, 154], crestRgb: [164, 236, 204] },
  yellow: { rgb: [222, 196, 92], crestRgb: [248, 232, 152] },
  orange: { rgb: [228, 142, 68], crestRgb: [250, 188, 128] },
  red: { rgb: [220, 102, 102], crestRgb: [248, 158, 158] },
  purple: { rgb: [176, 132, 224], crestRgb: [218, 190, 250] },
  white: { rgb: [224, 234, 246], crestRgb: [250, 253, 255] },
};

const CANVAS_W = 320;
const CANVAS_H = 60;
const STEP_PX = 4;

interface SeriesWaveCanvasProps {
  tier: SeriesWaveTier;
  waveCount: 1 | 2 | 3 | 4;
}

export function SeriesWaveCanvas({ tier, waveCount }: SeriesWaveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = TIER_PALETTES[tier];
    const [r, g, b] = palette.rgb;
    const [cr, cg, cb] = palette.crestRgb;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;

    function drawFrame(nowMs: number) {
      if (!ctx) return;
      const t = nowMs * 0.001;
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      for (let i = 0; i < waveCount; i += 1) {
        const w = WAVE_SPECS[i];

        // Build ribbon fill + luminous crest path using progressive traveling-wave formula
        ctx.beginPath();
        for (let x = 0; x <= CANVAS_W; x += STEP_PX) {
          const u = x / CANVAS_W;
          // Amplitude envelope: calm/flat on the left, progressively taller toward the right
          const env = Math.pow(Math.max(0, (u - 0.12) / 0.88), 1.65);
          // Frequency chirp: wavelength shortens (frequency increases) toward the right
          const spatialPhase = w.kBase * u + w.kChirp * Math.pow(u, 2.15);
          const primary = Math.sin(spatialPhase - w.speed * t + w.phase);
          const secondary = Math.sin(
            spatialPhase * w.harmonicRatio -
              w.speed * 1.32 * t +
              w.harmonicPhase,
          );
          const y = w.baseY + w.amplitude * env * (0.72 * primary + 0.28 * secondary);
          if (x === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }

        // Stroke luminous silk crest
        ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${w.strokeAlpha})`;
        ctx.lineWidth = w.lineWidth;
        ctx.lineJoin = 'round';
        ctx.stroke();

        // Fill translucent ribbon beneath crest
        ctx.lineTo(CANVAS_W, CANVAS_H + 4);
        ctx.lineTo(0, CANVAS_H + 4);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, 8, 0, CANVAS_H);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${w.fillAlpha})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${w.fillAlpha * 0.15})`);
        ctx.fillStyle = grad;
        ctx.fill();
      }
    }

    if (reducedMotion) {
      drawFrame(1200);
      return;
    }

    const tick = (nowMs: number) => {
      if (!document.hidden) {
        drawFrame(nowMs);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [tier, waveCount]);

  return (
    <span className={`compact-series-wave-bg tier-${tier}`} aria-hidden="true">
      <canvas
        ref={canvasRef}
        className="compact-series-wave-canvas"
        width={CANVAS_W}
        height={CANVAS_H}
      />
    </span>
  );
}
