import { useEffect, useRef } from 'react';

interface OrderFireflyCanvasProps {
  difficulty: number;
  color: string;
  seedKey: string;
}

interface Firefly {
  /** Normalized x position biased toward the right side (0.28 ~ 0.98) */
  x: number;
  /** Normalized y position (0.12 ~ 0.88) */
  y: number;
  vx: number;
  vy: number;
  radius: number;
  phase: number;
  twinkleSpeed: number;
  maxAlpha: number;
  driftPhase: number;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) || 1337;
}

function createRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return [r, g, b];
  }
  return [140, 210, 230];
}

function getFireflyCount(difficulty: number): number {
  const lv = Math.max(1, Math.min(10, Math.round(difficulty)));
  // LV.1 -> 4 particles, scaling smoothly up to LV.10 -> 24 particles
  return Math.round(2 + lv * 2.2);
}

export function OrderFireflyCanvas({
  difficulty,
  color,
  seedKey,
}: OrderFireflyCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const [r, g, b] = hexToRgb(color);
    const rng = createRng(hashSeed(`${seedKey}-${difficulty}`));
    const count = getFireflyCount(difficulty);

    const fireflies: Firefly[] = [];
    for (let i = 0; i < count; i++) {
      // Bias strongly toward the right half so the left title area stays clean
      const biasRight = Math.pow(rng(), 0.65);
      fireflies.push({
        x: 0.3 + biasRight * 0.68,
        y: 0.14 + rng() * 0.72,
        vx: (rng() - 0.5) * 0.022,
        vy: (rng() - 0.5) * 0.048,
        radius: 0.9 + rng() * 1.45,
        phase: rng() * Math.PI * 2,
        twinkleSpeed: 0.75 + rng() * 1.45,
        // Keep max brightness subtle and gentle
        maxAlpha: 0.28 + rng() * 0.28,
        driftPhase: rng() * Math.PI * 2,
      });
    }

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let lastTime = performance.now();
    let elapsed = 0;

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      if (!prefersReducedMotion) {
        elapsed += dt;
      }

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < fireflies.length; i++) {
        const f = fireflies[i];

        if (!prefersReducedMotion) {
          // Gentle organic firefly wander
          f.x += (f.vx + Math.sin(elapsed * 0.6 + f.driftPhase) * 0.008) * dt;
          f.y += (f.vy + Math.cos(elapsed * 0.8 + f.driftPhase) * 0.018) * dt;

          if (f.x < 0.28) {
            f.x = 0.28;
            f.vx = Math.abs(f.vx);
          } else if (f.x > 0.98) {
            f.x = 0.98;
            f.vx = -Math.abs(f.vx);
          }

          if (f.y < 0.1) {
            f.y = 0.1;
            f.vy = Math.abs(f.vy);
          } else if (f.y > 0.9) {
            f.y = 0.9;
            f.vy = -Math.abs(f.vy);
          }
        }

        // Smooth fade in / out twinkle (0.04 .. 1.0)
        const twinkle = 0.5 + 0.5 * Math.sin(elapsed * f.twinkleSpeed + f.phase);
        const softCurve = twinkle * twinkle;

        // Horizontal fade: completely clean on left (< 30%), stronger toward right
        const rightFade = Math.min(1, Math.max(0, (f.x - 0.28) / 0.36));
        const alpha = f.maxAlpha * (0.08 + 0.92 * softCurve) * rightFade;
        if (alpha <= 0.01) continue;

        const px = f.x * width;
        const py = f.y * height;

        // Soft outer halo
        const haloRadius = f.radius * 3.8;
        const grad = ctx.createRadialGradient(px, py, 0.2, px, py, haloRadius);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.95).toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.32).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, haloRadius, 0, Math.PI * 2);
        ctx.fill();

        // Subtle bright core
        ctx.fillStyle = `rgba(245, 250, 255, ${(alpha * 0.72).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, f.radius * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!prefersReducedMotion && !rafId) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      ro.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [difficulty, color, seedKey]);

  return (
    <span className="compact-firefly-bg" aria-hidden="true">
      <canvas ref={canvasRef} className="compact-firefly-canvas" />
    </span>
  );
}
