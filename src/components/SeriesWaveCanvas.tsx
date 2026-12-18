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

type Rgb = [number, number, number];

/**
 * Continuous color stops keyed by total series LV (1 ~ 30):
 *  1~5 White -> 6~10 Blue -> 11~15 Green -> 16~20 Yellow -> 21~25 Red -> 26~30 Purple
 *  31~40 Blue + Red dual aurora
 *  41+   Green + Purple dual aurora
 */
const LV_COLOR_STOPS: ReadonlyArray<{ lv: number; rgb: Rgb }> = [
  { lv: 1, rgb: [220, 232, 245] }, // 白
  { lv: 6, rgb: [94, 184, 214] }, // 藍
  { lv: 11, rgb: [82, 198, 146] }, // 綠
  { lv: 16, rgb: [226, 196, 86] }, // 黃
  { lv: 21, rgb: [222, 96, 96] }, // 紅
  { lv: 26, rgb: [168, 120, 226] }, // 紫
];

const AURORA_DUAL_BLUE_RED: [Rgb, Rgb] = [
  [66, 152, 236], // 藍
  [226, 72, 94], // 紅
];

const AURORA_DUAL_GREEN_PURPLE: [Rgb, Rgb] = [
  [62, 210, 148], // 綠
  [174, 98, 238], // 紫
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function brightenRgb(rgb: Rgb, amount = 0.35): Rgb {
  return [
    Math.round(lerp(rgb[0], 255, amount)),
    Math.round(lerp(rgb[1], 255, amount)),
    Math.round(lerp(rgb[2], 255, amount)),
  ];
}

function interpolateSeriesWaveRgb(totalDifficulty: number): {
  rgb: Rgb;
  crestRgb: Rgb;
  dualAurora: [Rgb, Rgb] | null;
} {
  if (totalDifficulty >= 41) {
    return {
      rgb: AURORA_DUAL_GREEN_PURPLE[1],
      crestRgb: brightenRgb(AURORA_DUAL_GREEN_PURPLE[0], 0.3),
      dualAurora: AURORA_DUAL_GREEN_PURPLE,
    };
  }
  if (totalDifficulty >= 31) {
    return {
      rgb: AURORA_DUAL_BLUE_RED[0],
      crestRgb: brightenRgb(AURORA_DUAL_BLUE_RED[1], 0.3),
      dualAurora: AURORA_DUAL_BLUE_RED,
    };
  }

  const clamped = Math.max(1, totalDifficulty);
  const lastStop = LV_COLOR_STOPS[LV_COLOR_STOPS.length - 1];
  if (clamped >= lastStop.lv) {
    return {
      rgb: lastStop.rgb,
      crestRgb: brightenRgb(lastStop.rgb),
      dualAurora: null,
    };
  }

  for (let i = 0; i < LV_COLOR_STOPS.length - 1; i++) {
    const curr = LV_COLOR_STOPS[i];
    const next = LV_COLOR_STOPS[i + 1];
    if (clamped >= curr.lv && clamped <= next.lv) {
      const t = (clamped - curr.lv) / (next.lv - curr.lv);
      const rgb: Rgb = [
        Math.round(lerp(curr.rgb[0], next.rgb[0], t)),
        Math.round(lerp(curr.rgb[1], next.rgb[1], t)),
        Math.round(lerp(curr.rgb[2], next.rgb[2], t)),
      ];
      return {
        rgb,
        crestRgb: brightenRgb(rgb),
        dualAurora: null,
      };
    }
  }

  const first = LV_COLOR_STOPS[0].rgb;
  return {
    rgb: first,
    crestRgb: [248, 252, 255],
    dualAurora: null,
  };
}

interface RainConfig {
  count: number;
  speedMin: number;
  speedMax: number;
  lenMin: number;
  lenMax: number;
  slant: number; // dx / dy ratio (negative leans right-to-left)
  alphaMin: number;
  alphaMax: number;
  lineWidth: number;
  splashes: boolean;
}

function getRainConfig(totalDifficulty: number): RainConfig | null {
  if (totalDifficulty <= 20) return null;
  if (totalDifficulty <= 25) {
    // 21~25: 毛毛雨
    return {
      count: 16,
      speedMin: 48,
      speedMax: 74,
      lenMin: 4,
      lenMax: 7,
      slant: -0.14,
      alphaMin: 0.16,
      alphaMax: 0.28,
      lineWidth: 0.7,
      splashes: false,
    };
  }
  if (totalDifficulty <= 30) {
    // 26~30: 小雨
    return {
      count: 28,
      speedMin: 78,
      speedMax: 114,
      lenMin: 7,
      lenMax: 11,
      slant: -0.2,
      alphaMin: 0.2,
      alphaMax: 0.36,
      lineWidth: 0.85,
      splashes: false,
    };
  }
  if (totalDifficulty <= 35) {
    // 31~35: 大雨
    return {
      count: 48,
      speedMin: 128,
      speedMax: 178,
      lenMin: 11,
      lenMax: 16,
      slant: -0.26,
      alphaMin: 0.24,
      alphaMax: 0.44,
      lineWidth: 0.95,
      splashes: false,
    };
  }
  // 36+: 滂沱大雨
  return {
    count: 76,
    speedMin: 185,
    speedMax: 255,
    lenMin: 15,
    lenMax: 23,
    slant: -0.34,
    alphaMin: 0.28,
    alphaMax: 0.56,
    lineWidth: 1.05,
    splashes: true,
  };
}

interface RainDrop {
  x: number;
  y: number;
  speed: number;
  length: number;
  alpha: number;
}

interface LightningBranch {
  points: Array<[number, number]>;
  widthScale: number;
}

interface LightningBolt {
  main: Array<[number, number]>;
  branches: LightningBranch[];
  originX: number;
  startMs: number;
  durationMs: number;
  isSubFlash: boolean;
}

function generateLightningBolt(isRedLarge: boolean, nowMs: number, isSubFlash = false): LightningBolt {
  const originX = 152 + Math.random() * 150;
  const segments = isRedLarge ? 7 : 6;
  const endY = isRedLarge ? CANVAS_H : 46 + Math.random() * 14;
  const jitter = isRedLarge ? 14 : 9;

  const main: Array<[number, number]> = [[originX, 0]];
  let cx = originX;
  for (let i = 1; i <= segments; i++) {
    const ty = (endY * i) / segments;
    cx += (Math.random() - 0.5) * jitter * 2;
    cx = Math.max(120, Math.min(CANVAS_W - 6, cx));
    main.push([cx, ty]);
  }

  const branchCount = isRedLarge ? 2 + (Math.random() < 0.6 ? 1 : 0) : 1 + (Math.random() < 0.45 ? 1 : 0);
  const branches: LightningBranch[] = [];
  for (let b = 0; b < branchCount; b++) {
    const startIdx = 1 + Math.floor(Math.random() * Math.max(1, segments - 2));
    const [bx0, by0] = main[startIdx];
    const dir = Math.random() < 0.5 ? -1 : 1;
    const bSegs = isRedLarge ? 3 : 2;
    const pts: Array<[number, number]> = [[bx0, by0]];
    let bx = bx0;
    let by = by0;
    for (let s = 1; s <= bSegs; s++) {
      bx += dir * (5 + Math.random() * (isRedLarge ? 11 : 7));
      by += 5 + Math.random() * (isRedLarge ? 10 : 7);
      pts.push([Math.max(100, Math.min(CANVAS_W - 2, bx)), Math.min(CANVAS_H, by)]);
    }
    branches.push({ points: pts, widthScale: isRedLarge ? 0.58 : 0.5 });
  }

  return {
    main,
    branches,
    originX,
    startMs: nowMs,
    durationMs: isSubFlash ? 160 + Math.random() * 110 : isRedLarge ? 260 + Math.random() * 140 : 210 + Math.random() * 110,
    isSubFlash,
  };
}

function drawPolyline(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.stroke();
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
  const { rgb, crestRgb, dualAurora } = interpolateSeriesWaveRgb(totalDifficulty);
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

    const rainConfig = getRainConfig(totalDifficulty);
    const rainDrops: RainDrop[] = [];
    if (rainConfig) {
      for (let i = 0; i < rainConfig.count; i++) {
        rainDrops.push({
          x: 75 + Math.random() * (CANVAS_W - 45),
          y: Math.random() * CANVAS_H,
          speed: lerp(rainConfig.speedMin, rainConfig.speedMax, Math.random()),
          length: lerp(rainConfig.lenMin, rainConfig.lenMax, Math.random()),
          alpha: lerp(rainConfig.alphaMin, rainConfig.alphaMax, Math.random()),
        });
      }
    }

    const lightningTier: 'none' | 'normal' | 'red' =
      totalDifficulty >= 41 ? 'red' : totalDifficulty >= 36 ? 'normal' : 'none';

    let activeBolt: LightningBolt | null = null;
    let pendingSubFlashAt = 0;
    let nextStrikeAt =
      performance.now() +
      (lightningTier === 'red'
        ? 900 + Math.random() * 2400
        : 1600 + Math.random() * 3800);

    let rafId = 0;
    let lastMs = performance.now();

    function drawFrame(nowMs: number) {
      if (!ctx) return;
      const dt = Math.min(0.05, Math.max(0, (nowMs - lastMs) * 0.001));
      lastMs = nowMs;
      const t = nowMs * 0.001;

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      // 1. Dual-color flowing aurora backdrop for LV >= 31
      if (dualAurora) {
        const [c1, c2] = dualAurora;
        const ribbons = [
          { baseX: 0.48, amp: 0.14, speed: 0.42, phase: 0.2, radius: 110, color: c1, alpha: 0.26 },
          { baseX: 0.72, amp: 0.16, speed: 0.34, phase: 2.1, radius: 118, color: c2, alpha: 0.28 },
          { baseX: 0.9, amp: 0.12, speed: 0.52, phase: 4.0, radius: 96, color: c1, alpha: 0.24 },
          { baseX: 0.62, amp: 0.18, speed: 0.29, phase: 5.3, radius: 105, color: c2, alpha: 0.22 },
        ];

        for (let i = 0; i < ribbons.length; i++) {
          const rb = ribbons[i];
          const cx =
            (rb.baseX + Math.sin(t * rb.speed + rb.phase) * rb.amp) * CANVAS_W;
          const cy =
            CANVAS_H * (0.45 + 0.25 * Math.cos(t * (rb.speed * 0.8) + rb.phase));
          const shimmer = 0.72 + 0.28 * Math.sin(t * (rb.speed * 1.7) + rb.phase * 1.3);
          const a = rb.alpha * shimmer;
          const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, rb.radius);
          grad.addColorStop(
            0,
            `rgba(${rb.color[0]}, ${rb.color[1]}, ${rb.color[2]}, ${a.toFixed(3)})`,
          );
          grad.addColorStop(
            0.55,
            `rgba(${rb.color[0]}, ${rb.color[1]}, ${rb.color[2]}, ${(a * 0.38).toFixed(3)})`,
          );
          grad.addColorStop(
            1,
            `rgba(${rb.color[0]}, ${rb.color[1]}, ${rb.color[2]}, 0)`,
          );
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        }
      }

      // 2. Flowing ocean waves (always retained)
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

        // Choose wave palette (alternating dual aurora colors for LV >= 31)
        const waveRgb: Rgb = dualAurora ? dualAurora[i % 2] : [r, g, b];
        const waveCrestRgb: Rgb = dualAurora
          ? brightenRgb(dualAurora[i % 2], 0.38)
          : [cr, cg, cb];

        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let p = 1; p < pts.length; p += 1) {
          ctx.lineTo(pts[p][0], pts[p][1]);
        }
        ctx.lineTo(CANVAS_W, CANVAS_H);
        ctx.lineTo(0, CANVAS_H);
        ctx.closePath();

        const fillGrad = ctx.createLinearGradient(0, 0, CANVAS_W, 0);
        fillGrad.addColorStop(0, `rgba(${waveRgb[0]}, ${waveRgb[1]}, ${waveRgb[2]}, 0)`);
        fillGrad.addColorStop(0.28, `rgba(${waveRgb[0]}, ${waveRgb[1]}, ${waveRgb[2]}, 0)`);
        fillGrad.addColorStop(
          0.66,
          `rgba(${waveRgb[0]}, ${waveRgb[1]}, ${waveRgb[2]}, ${spec.fillAlpha * 0.65})`,
        );
        fillGrad.addColorStop(
          1,
          `rgba(${waveRgb[0]}, ${waveRgb[1]}, ${waveRgb[2]}, ${spec.fillAlpha})`,
        );
        ctx.fillStyle = fillGrad;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let p = 1; p < pts.length; p += 1) {
          ctx.lineTo(pts[p][0], pts[p][1]);
        }
        const strokeGrad = ctx.createLinearGradient(0, 0, CANVAS_W, 0);
        strokeGrad.addColorStop(
          0,
          `rgba(${waveCrestRgb[0]}, ${waveCrestRgb[1]}, ${waveCrestRgb[2]}, 0)`,
        );
        strokeGrad.addColorStop(
          0.26,
          `rgba(${waveCrestRgb[0]}, ${waveCrestRgb[1]}, ${waveCrestRgb[2]}, 0)`,
        );
        strokeGrad.addColorStop(
          0.62,
          `rgba(${waveCrestRgb[0]}, ${waveCrestRgb[1]}, ${waveCrestRgb[2]}, ${spec.strokeAlpha * 0.6})`,
        );
        strokeGrad.addColorStop(
          1,
          `rgba(${waveCrestRgb[0]}, ${waveCrestRgb[1]}, ${waveCrestRgb[2]}, ${spec.strokeAlpha})`,
        );
        ctx.strokeStyle = strokeGrad;
        ctx.lineWidth = spec.lineWidth;
        ctx.stroke();
      }

      // 3. Rain streaks (LV 21+: drizzle -> light -> heavy -> torrential)
      if (rainConfig && rainDrops.length > 0) {
        ctx.lineCap = 'round';
        ctx.lineWidth = rainConfig.lineWidth;
        const rainRgb =
          lightningTier === 'red' ? '235, 215, 228' : '212, 232, 248';

        for (let i = 0; i < rainDrops.length; i++) {
          const drop = rainDrops[i];
          if (!reducedMotion) {
            drop.y += drop.speed * dt;
            drop.x += drop.speed * rainConfig.slant * dt;
            if (drop.y - drop.length > CANVAS_H || drop.x < 55) {
              drop.y = -Math.random() * 14;
              drop.x = 85 + Math.random() * (CANVAS_W - 45);
            }
          }

          const rightWeight = Math.min(1, Math.max(0, (drop.x - 80) / 140));
          const a = drop.alpha * rightWeight;
          if (a <= 0.01) continue;

          const dx = drop.length * rainConfig.slant;
          const dy = drop.length;
          ctx.strokeStyle = `rgba(${rainRgb}, ${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(drop.x, drop.y);
          ctx.lineTo(drop.x + dx, drop.y + dy);
          ctx.stroke();

          // Subtle splash mist tick at bottom edge for torrential rain (LV 36+)
          if (rainConfig.splashes && drop.y + dy >= CANVAS_H - 2) {
            ctx.fillStyle = `rgba(${rainRgb}, ${(a * 0.55).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(drop.x + dx, CANVAS_H - 1.5, 1.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 4. Realistic lightning bolts + ambient glow halo (LV 36~40 white/blue, LV 41+ larger red)
      if (lightningTier !== 'none' && !reducedMotion) {
        const isRedLarge = lightningTier === 'red';

        if (!activeBolt) {
          if (pendingSubFlashAt > 0 && nowMs >= pendingSubFlashAt) {
            activeBolt = generateLightningBolt(isRedLarge, nowMs, true);
            pendingSubFlashAt = 0;
          } else if (nowMs >= nextStrikeAt) {
            activeBolt = generateLightningBolt(isRedLarge, nowMs, false);
            // Realistic chance of a rapid secondary re-strike flicker
            const doubleFlashChance = isRedLarge ? 0.52 : 0.36;
            if (Math.random() < doubleFlashChance) {
              pendingSubFlashAt = nowMs + 110 + Math.random() * 110;
            }
            nextStrikeAt =
              nowMs +
              (isRedLarge
                ? 1650 + Math.random() * 2950
                : 2900 + Math.random() * 4800);
          }
        }

        if (activeBolt) {
          const age = nowMs - activeBolt.startMs;
          const progress = age / activeBolt.durationMs;
          if (progress >= 1) {
            activeBolt = null;
          } else {
            // Sharp peak + realistic exponential-like decay with subtle micro-flicker
            const envelope =
              progress < 0.14
                ? progress / 0.14
                : Math.pow(1 - (progress - 0.14) / 0.86, 1.85);
            const flicker = 0.86 + 0.14 * Math.sin(age * 0.12);
            const intensity = Math.max(0, Math.min(1, envelope * flicker));

            const haloRgb = isRedLarge ? '255, 52, 74' : '168, 220, 255';
            const midRgb = isRedLarge ? '255, 86, 102' : '212, 238, 255';
            const coreRgb = isRedLarge ? '255, 228, 234' : '255, 255, 255';

            // Ambient sky flash glow halo around the strike zone
            const haloRadius = isRedLarge ? 128 : 92;
            const haloGrad = ctx.createRadialGradient(
              activeBolt.originX,
              CANVAS_H * 0.42,
              4,
              activeBolt.originX,
              CANVAS_H * 0.42,
              haloRadius,
            );
            haloGrad.addColorStop(
              0,
              `rgba(${haloRgb}, ${(intensity * (isRedLarge ? 0.44 : 0.3)).toFixed(3)})`,
            );
            haloGrad.addColorStop(
              0.45,
              `rgba(${haloRgb}, ${(intensity * (isRedLarge ? 0.18 : 0.11)).toFixed(3)})`,
            );
            haloGrad.addColorStop(1, `rgba(${haloRgb}, 0)`);
            ctx.fillStyle = haloGrad;
            ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            // Outer glow stroke
            ctx.shadowColor = `rgba(${haloRgb}, ${(intensity * 0.95).toFixed(3)})`;
            ctx.shadowBlur = isRedLarge ? 14 : 9;
            ctx.strokeStyle = `rgba(${midRgb}, ${(intensity * 0.72).toFixed(3)})`;
            ctx.lineWidth = isRedLarge ? 4.4 : 2.8;
            drawPolyline(ctx, activeBolt.main);

            // Bright hot core stroke
            ctx.shadowBlur = isRedLarge ? 6 : 4;
            ctx.strokeStyle = `rgba(${coreRgb}, ${(intensity * 0.96).toFixed(3)})`;
            ctx.lineWidth = isRedLarge ? 1.85 : 1.15;
            drawPolyline(ctx, activeBolt.main);

            // Forked branches
            for (const branch of activeBolt.branches) {
              ctx.shadowBlur = isRedLarge ? 8 : 5;
              ctx.strokeStyle = `rgba(${midRgb}, ${(intensity * 0.65).toFixed(3)})`;
              ctx.lineWidth = (isRedLarge ? 2.4 : 1.5) * branch.widthScale;
              drawPolyline(ctx, branch.points);

              ctx.shadowBlur = 0;
              ctx.strokeStyle = `rgba(${coreRgb}, ${(intensity * 0.85).toFixed(3)})`;
              ctx.lineWidth = (isRedLarge ? 1.05 : 0.7) * branch.widthScale;
              drawPolyline(ctx, branch.points);
            }

            ctx.restore();
          }
        }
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
        lastMs = performance.now();
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [r, g, b, cr, cg, cb, dualAurora, totalDifficulty, waveCount]);

  return (
    <span
      className="compact-series-wave-bg"
      style={
        {
          '--wave-glow-mid': dualAurora
            ? 'rgba(20, 26, 38, 0.04)'
            : `rgba(${r}, ${g}, ${b}, 0.1)`,
          '--wave-glow-end': dualAurora
            ? 'rgba(20, 26, 38, 0.1)'
            : `rgba(${r}, ${g}, ${b}, 0.28)`,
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
