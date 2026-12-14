import { useEffect, useRef } from 'react';
import type { TerminalMode } from '../types/domain';

interface CircuitBackdropProps {
  terminalMode: TerminalMode;
}

interface Point {
  x: number;
  y: number;
}

interface CircuitTrace {
  points: Point[];
  lengths: number[];
  totalLength: number;
  opacity: number;
  width: number;
  hasEndPad: boolean;
  hasStartPad: boolean;
  flowPhase: number;
  flowSpeed: number;
}

interface CircuitPulse {
  traceIdx: number;
  progress: number;
  speed: number;
  direction: 1 | -1;
  length: number;
  brightness: number;
}

interface CircuitNode {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
  isHollow: boolean;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildCircuitLayout(width: number, height: number) {
  const rand = seededRandom(20261214);
  const traces: CircuitTrace[] = [];
  const nodes: CircuitNode[] = [];

  // Horizontal lanes distributed vertically; more traces start further right (左疏右密)
  const laneSpacing = 26;
  const laneCount = Math.max(12, Math.floor(height / laneSpacing));

  for (let i = 0; i < laneCount; i++) {
    const baseY = (i + 0.5) * (height / laneCount) + (rand() - 0.5) * 6;

    // 1 to 3 horizontal traces per vertical band, biased toward the right side
    const tracesInLane = rand() < 0.45 ? 2 : rand() < 0.25 ? 3 : 1;

    for (let t = 0; t < tracesInLane; t++) {
      // Density bias: xStart uses sqrt/power distribution so right side is denser, left side is sparse
      const densityRoll = rand();
      let startXRatio: number;
      if (t === 0 && densityRoll < 0.28) {
        // Occasional long sparse trace reaching into the left side
        startXRatio = 0.04 + rand() * 0.24;
      } else if (densityRoll < 0.65) {
        // Mid-right traces
        startXRatio = 0.34 + rand() * 0.34;
      } else {
        // Dense far-right traces
        startXRatio = 0.62 + rand() * 0.26;
      }

      const startX = Math.round(width * startXRatio);
      const endX =
        rand() < 0.62
          ? width + 8 // exits right viewport edge
          : Math.min(width - 10, Math.round(startX + (width - startX) * (0.45 + rand() * 0.55)));

      if (endX - startX < 48) continue;

      const pts: Point[] = [{ x: startX, y: baseY + (t - 0.5) * 8 }];
      let curX = startX;
      let curY = pts[0].y;

      // 1 to 3 crisp 45-degree PCB jogs along the horizontal trace
      const jogCount = rand() < 0.35 ? 1 : rand() < 0.78 ? 2 : 3;
      const span = endX - startX;

      for (let j = 0; j < jogCount; j++) {
        const segX = Math.round(startX + (span * (j + 0.4 + rand() * 0.35)) / (jogCount + 0.4));
        if (segX <= curX + 18 || segX >= endX - 24) continue;

        pts.push({ x: segX, y: curY });

        const dy = (rand() < 0.5 ? -1 : 1) * (10 + Math.round(rand() * 22));
        const nextY = Math.max(16, Math.min(height - 16, curY + dy));
        const diagDx = Math.abs(nextY - curY);

        if (segX + diagDx < endX - 14) {
          pts.push({ x: segX + diagDx, y: nextY });
          curX = segX + diagDx;
          curY = nextY;
        } else {
          curX = segX;
        }
      }

      pts.push({ x: endX, y: curY });

      const lengths: number[] = [];
      let totalLength = 0;
      for (let p = 1; p < pts.length; p++) {
        const len = Math.hypot(pts[p].x - pts[p - 1].x, pts[p].y - pts[p - 1].y);
        lengths.push(len);
        totalLength += len;
      }
      if (totalLength < 40) continue;

      // Right-side traces are slightly brighter & crisper
      const rightWeight = Math.min(1, Math.max(0, startXRatio));
      const opacity = 0.08 + rightWeight * 0.14 + rand() * 0.06;

      traces.push({
        points: pts,
        lengths,
        totalLength,
        opacity,
        width: rand() < 0.25 ? 1.35 : 0.9,
        hasStartPad: rand() < 0.78,
        hasEndPad: endX < width && rand() < 0.85,
        flowPhase: rand() * Math.PI * 2,
        flowSpeed: 0.45 + rand() * 0.65,
      });

      if (rand() < 0.72) {
        nodes.push({
          x: pts[0].x,
          y: pts[0].y,
          r: rand() < 0.35 ? 3 : 2,
          phase: rand() * Math.PI * 2,
          speed: 0.8 + rand() * 1.4,
          isHollow: rand() < 0.45,
        });
      }
      if (endX < width && rand() < 0.75) {
        const last = pts[pts.length - 1];
        nodes.push({
          x: last.x,
          y: last.y,
          r: rand() < 0.35 ? 3 : 2,
          phase: rand() * Math.PI * 2,
          speed: 0.9 + rand() * 1.6,
          isHollow: rand() < 0.5,
        });
      }
    }
  }

  // Spawn sparse traveling light pulses across traces
  const pulseCount = Math.min(16, Math.max(7, Math.floor(traces.length * 0.18)));
  const pulses: CircuitPulse[] = [];
  for (let i = 0; i < pulseCount; i++) {
    pulses.push({
      traceIdx: Math.floor(rand() * traces.length),
      progress: rand(),
      speed: 0.11 + rand() * 0.18,
      direction: rand() < 0.72 ? -1 : 1, // mostly flowing right-to-left or left-to-right
      length: 28 + rand() * 44,
      brightness: 0.55 + rand() * 0.45,
    });
  }

  return { traces, nodes, pulses };
}

function samplePointOnTrace(trace: CircuitTrace, dist: number): Point {
  const clamped = Math.max(0, Math.min(trace.totalLength, dist));
  let acc = 0;
  for (let i = 0; i < trace.lengths.length; i++) {
    const segLen = trace.lengths[i];
    if (acc + segLen >= clamped || i === trace.lengths.length - 1) {
      const t = segLen > 0 ? (clamped - acc) / segLen : 0;
      const a = trace.points[i];
      const b = trace.points[i + 1];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
    acc += segLen;
  }
  return trace.points[0];
}

export function CircuitBackdrop({ terminalMode }: CircuitBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<TerminalMode>(terminalMode);

  useEffect(() => {
    modeRef.current = terminalMode;
  }, [terminalMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let layout = buildCircuitLayout(600, 900);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      layout = buildCircuitLayout(width, height);
    };

    resize();
    window.addEventListener('resize', resize);

    let lastTime = performance.now();
    let elapsed = 0;

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      if (!prefersReducedMotion) {
        elapsed += dt;
      }

      ctx.clearRect(0, 0, width, height);

      const isAdmin = modeRef.current === 'admin';
      // Porter cyan-blue vs Admin warm amber-orange
      const baseRgb = isAdmin ? '217, 150, 74' : '94, 184, 204';
      const brightRgb = isAdmin ? '255, 205, 138' : '170, 238, 252';

      // 1. Draw circuit traces with subtle flowing shimmer
      for (let i = 0; i < layout.traces.length; i++) {
        const trace = layout.traces[i];
        const shimmer = 0.78 + 0.22 * Math.sin(elapsed * trace.flowSpeed + trace.flowPhase);
        const alpha = trace.opacity * shimmer;

        ctx.beginPath();
        ctx.moveTo(trace.points[0].x, trace.points[0].y);
        for (let p = 1; p < trace.points.length; p++) {
          ctx.lineTo(trace.points[p].x, trace.points[p].y);
        }
        ctx.strokeStyle = `rgba(${baseRgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = trace.width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      // 2. Draw solder pads / junction nodes with gentle occasional twinkle
      for (let i = 0; i < layout.nodes.length; i++) {
        const node = layout.nodes[i];
        const wave = Math.sin(elapsed * node.speed + node.phase);
        // Occasional soft flare when wave peaks
        const flare = wave > 0.86 ? (wave - 0.86) / 0.14 : 0;
        const baseAlpha = 0.16 + 0.12 * (0.5 + 0.5 * wave);

        ctx.beginPath();
        ctx.arc(node.x, node.y, node.r, 0, Math.PI * 2);
        if (node.isHollow) {
          ctx.strokeStyle = `rgba(${baseRgb}, ${(baseAlpha + flare * 0.45).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(${baseRgb}, ${(baseAlpha + flare * 0.45).toFixed(3)})`;
          ctx.fill();
        }

        if (flare > 0.02) {
          const glow = ctx.createRadialGradient(
            node.x,
            node.y,
            0.5,
            node.x,
            node.y,
            node.r * 4.5,
          );
          glow.addColorStop(0, `rgba(${brightRgb}, ${(flare * 0.55).toFixed(3)})`);
          glow.addColorStop(1, `rgba(${brightRgb}, 0)`);
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(node.x, node.y, node.r * 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 3. Draw traveling light pulses along traces
      if (!prefersReducedMotion && layout.traces.length > 0) {
        for (let i = 0; i < layout.pulses.length; i++) {
          const pulse = layout.pulses[i];
          pulse.progress += pulse.speed * dt * pulse.direction;

          if (pulse.progress > 1.15 || pulse.progress < -0.15) {
            pulse.traceIdx = (pulse.traceIdx + 7 + i * 3) % layout.traces.length;
            pulse.progress = pulse.direction > 0 ? -0.05 : 1.05;
          }

          const trace = layout.traces[pulse.traceIdx];
          if (!trace) continue;

          const headDist = pulse.progress * trace.totalLength;
          if (headDist < -pulse.length || headDist > trace.totalLength + pulse.length) {
            continue;
          }

          const tailDist = headDist - pulse.direction * pulse.length;
          const headPt = samplePointOnTrace(trace, headDist);
          const tailPt = samplePointOnTrace(trace, tailDist);

          // Fade in/out at trace ends
          const edgeFade = Math.min(
            1,
            Math.max(0, Math.min(pulse.progress * 5, (1 - pulse.progress) * 5)),
          );
          if (edgeFade <= 0.01) continue;

          const grad = ctx.createLinearGradient(tailPt.x, tailPt.y, headPt.x, headPt.y);
          grad.addColorStop(0, `rgba(${baseRgb}, 0)`);
          grad.addColorStop(0.65, `rgba(${baseRgb}, ${(0.32 * pulse.brightness * edgeFade).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${brightRgb}, ${(0.78 * pulse.brightness * edgeFade).toFixed(3)})`);

          // Draw multi-segment trail along the trace
          const steps = 6;
          ctx.beginPath();
          for (let s = 0; s <= steps; s++) {
            const d = tailDist + ((headDist - tailDist) * s) / steps;
            const pt = samplePointOnTrace(trace, d);
            if (s === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.8;
          ctx.lineCap = 'round';
          ctx.stroke();

          // Glowing head dot
          const headGlow = ctx.createRadialGradient(
            headPt.x,
            headPt.y,
            0.5,
            headPt.x,
            headPt.y,
            7,
          );
          headGlow.addColorStop(0, `rgba(${brightRgb}, ${(0.82 * pulse.brightness * edgeFade).toFixed(3)})`);
          headGlow.addColorStop(1, `rgba(${brightRgb}, 0)`);
          ctx.fillStyle = headGlow;
          ctx.beginPath();
          ctx.arc(headPt.x, headPt.y, 7, 0, Math.PI * 2);
          ctx.fill();
        }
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
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="circuit-backdrop" aria-hidden="true">
      <canvas ref={canvasRef} className="circuit-backdrop-canvas" />
    </div>
  );
}
