import { useEffect, useRef } from 'react';
import type { BoardTabStatus } from '../types/domain';

type RgbTuple = [number, number, number];

const TAB_AURORA_COLORS: Record<BoardTabStatus, RgbTuple> = {
  available: [78, 168, 133], // 綠色（待承接）
  accepted: [94, 184, 204], // 藍色（已承接）
  settlement: [224, 154, 62], // 橘黃色（結算）
  completed: [195, 208, 222], // 白灰色（已結案）
  closed: [214, 92, 92], // 紅色（失敗／取消／過期）
  paused: [212, 155, 75], // 琥珀橘（已暫停）
  scheduled: [108, 150, 199], // 霧藍（未來訂單）
  deleted: [207, 106, 106], // 霧紅（已刪除）
};

interface AuroraBand {
  baseX: number; // 0..1 normalized horizontal anchor
  driftAmp: number;
  driftSpeed: number;
  widthRatio: number;
  heightRatio: number;
  shimmerSpeed: number;
  shimmerPhase: number;
  baseAlpha: number;
}

const AURORA_BANDS: readonly AuroraBand[] = [
  {
    baseX: 0.14,
    driftAmp: 0.09,
    driftSpeed: 0.24,
    widthRatio: 0.34,
    heightRatio: 0.92,
    shimmerSpeed: 0.62,
    shimmerPhase: 0.3,
    baseAlpha: 0.22,
  },
  {
    baseX: 0.36,
    driftAmp: 0.11,
    driftSpeed: 0.19,
    widthRatio: 0.38,
    heightRatio: 1.0,
    shimmerSpeed: 0.48,
    shimmerPhase: 1.9,
    baseAlpha: 0.26,
  },
  {
    baseX: 0.58,
    driftAmp: 0.1,
    driftSpeed: 0.27,
    widthRatio: 0.36,
    heightRatio: 0.95,
    shimmerSpeed: 0.74,
    shimmerPhase: 3.4,
    baseAlpha: 0.24,
  },
  {
    baseX: 0.8,
    driftAmp: 0.08,
    driftSpeed: 0.21,
    widthRatio: 0.32,
    heightRatio: 0.88,
    shimmerSpeed: 0.55,
    shimmerPhase: 5.1,
    baseAlpha: 0.22,
  },
  {
    baseX: 0.48,
    driftAmp: 0.16,
    driftSpeed: 0.14,
    widthRatio: 0.52,
    heightRatio: 0.76,
    shimmerSpeed: 0.36,
    shimmerPhase: 2.6,
    baseAlpha: 0.16,
  },
];

const CANVAS_W = 640;
const CANVAS_H = 180;

interface AuroraBackdropProps {
  activeStatus: BoardTabStatus;
}

export function AuroraBackdrop({ activeStatus }: AuroraBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetColorRef = useRef<RgbTuple>(TAB_AURORA_COLORS[activeStatus]);
  const currentColorRef = useRef<RgbTuple>([...TAB_AURORA_COLORS[activeStatus]]);

  // Update target color without restarting the animation loop (ensures silky ~2s glide even on rapid tab clicks)
  useEffect(() => {
    targetColorRef.current = TAB_AURORA_COLORS[activeStatus];
  }, [activeStatus]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastMs = performance.now();

    function render(nowMs: number) {
      if (!ctx) return;
      const dt = Math.min(0.1, Math.max(0.001, (nowMs - lastMs) * 0.001));
      lastMs = nowMs;
      const t = nowMs * 0.001;

      // Exponential smoothing with tau = 0.48s -> reaches ~95% of target in ~1.5s without ever jumping
      const blend = reducedMotion ? 1 : 1 - Math.exp(-dt / 0.48);
      const cur = currentColorRef.current;
      const tgt = targetColorRef.current;
      cur[0] += (tgt[0] - cur[0]) * blend;
      cur[1] += (tgt[1] - cur[1]) * blend;
      cur[2] += (tgt[2] - cur[2]) * blend;

      const r = Math.round(cur[0]);
      const g = Math.round(cur[1]);
      const b = Math.round(cur[2]);

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      // Soft ambient base wash rising from bottom edge
      const baseGrad = ctx.createLinearGradient(0, CANVAS_H, 0, 12);
      baseGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.19)`);
      baseGrad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, 0.07)`);
      baseGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Uneven horizontal aurora curtains with organic shimmer
      ctx.globalCompositeOperation = 'lighter';
      for (const band of AURORA_BANDS) {
        const cx =
          (band.baseX + Math.sin(t * band.driftSpeed + band.shimmerPhase) * band.driftAmp) *
          CANVAS_W;
        const radiusX = band.widthRatio * CANVAS_W;
        const radiusY = band.heightRatio * CANVAS_H;

        const shimmer =
          0.62 +
          0.26 * Math.sin(t * band.shimmerSpeed + band.shimmerPhase) +
          0.12 * Math.sin(t * band.shimmerSpeed * 1.73 + band.shimmerPhase * 2.1);
        const alpha = band.baseAlpha * shimmer;

        ctx.save();
        ctx.translate(cx, CANVAS_H + 14);
        ctx.scale(1, radiusY / radiusX);
        const radGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, radiusX);
        radGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
        radGrad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.42).toFixed(3)})`);
        radGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = radGrad;
        ctx.beginPath();
        ctx.arc(0, 0, radiusX, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    const tick = (nowMs: number) => {
      if (!document.hidden) {
        render(nowMs);
      } else {
        lastMs = nowMs;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="aurora-backdrop" aria-hidden="true">
      <canvas
        ref={canvasRef}
        className="aurora-backdrop-canvas"
        width={CANVAS_W}
        height={CANVAS_H}
      />
    </div>
  );
}
