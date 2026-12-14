import { useEffect, useRef, useState } from 'react';
import { FastForward, ThumbsUp } from 'lucide-react';
import type { SettlementPayload } from '../types/domain';
import {
  clampDifficultyLevel,
  getCelebrationProfile,
} from '../lib/celebrationConfig';
import {
  playCompleteFanfare,
  playLikeTickSound,
  playSettlementFinishSound,
  stopCelebrationSounds,
} from '../lib/soundEffects';
import { PersonaAvatar } from './PersonaAvatar';

interface FloatingParticle {
  id: number;
  emoji: string;
  kind: 'like' | 'heart';
  leftPercent: number;
  driftX: number;
  scale: number;
  durationMs: number;
}

interface ConfettiPiece {
  id: number;
  leftPercent: number;
  driftX: number;
  color: string;
  widthPx: number;
  heightPx: number;
  rotationDeg: number;
  durationMs: number;
}

interface PraiseBubble {
  id: number;
  slotIndex: number;
  text: string;
  topPercent: number;
  leftPercent: number;
  variant: 'lv9' | 'lv10';
}

interface SettlementModalProps {
  settlement: SettlementPayload;
  backdropClassName?: string;
  onClose: () => void;
}

const CONFETTI_COLORS = [
  '#38d9f5',
  '#f0a531',
  '#34d399',
  '#f472b6',
  '#a78bfa',
  '#fde047',
  '#fb7185',
];

const HEART_EMOJIS = ['❤️', '💖', '💛', '🩵'];

/**
 * Curated perimeter anchor zones around the modal so praise bubbles appear
 * organically around the screen ("此起彼落") without overlapping each other or blocking the center counter.
 */
const PRAISE_SLOTS: ReadonlyArray<{ left: number; top: number }> = [
  { left: 14, top: 18 },
  { left: 86, top: 20 },
  { left: 12, top: 44 },
  { left: 88, top: 46 },
  { left: 15, top: 70 },
  { left: 85, top: 72 },
  { left: 26, top: 10 },
  { left: 74, top: 11 },
  { left: 24, top: 88 },
  { left: 76, top: 89 },
];

export function SettlementModal({
  settlement,
  backdropClassName = 'modal-backdrop-top',
  onClose,
}: SettlementModalProps) {
  const awardedTotal = settlement.totalLikes;
  const difficulty = clampDifficultyLevel(settlement.order.difficulty);
  const profile = getCelebrationProfile(difficulty);

  const [displayAwarded, setDisplayAwarded] = useState(0);
  const [displayGrandTotal, setDisplayGrandTotal] = useState(
    settlement.previousTotalLikes,
  );
  const [isCounting, setIsCounting] = useState(awardedTotal > 0);
  const [particles, setParticles] = useState<FloatingParticle[]>([]);
  const [confetti, setConfetti] = useState<ConfettiPiece[]>([]);
  const [praiseBubbles, setPraiseBubbles] = useState<PraiseBubble[]>([]);

  const rafRef = useRef<number | null>(null);
  const likeTimerRef = useRef<number | null>(null);
  const confettiTimerRef = useRef<number | null>(null);
  const heartTimerRef = useRef<number | null>(null);
  const praiseTimerRef = useRef<number | null>(null);
  const praiseTimeoutsRef = useRef<Set<number>>(new Set());

  const nextIdRef = useRef(1);
  const lastSoundTickMsRef = useRef(0);
  const lastSoundCountRef = useRef(0);
  const finishedRef = useRef(false);
  const occupiedSlotsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    finishedRef.current = false;
    lastSoundTickMsRef.current = 0;
    lastSoundCountRef.current = 0;
    occupiedSlotsRef.current.clear();

    const activeProfile = getCelebrationProfile(difficulty);
    playCompleteFanfare(difficulty);

    const spawnLikeParticle = () => {
      const id = nextIdRef.current++;
      const seedA = ((id * 37) % 100) / 100;
      const seedB = ((id * 53) % 100) / 100;
      const seedC = ((id * 71) % 100) / 100;
      const scaleSpan = activeProfile.likeScaleMax - activeProfile.likeScaleMin;
      const particle: FloatingParticle = {
        id,
        emoji: '👍',
        kind: 'like',
        leftPercent: 10 + seedA * 80,
        driftX: (seedB - 0.5) * 48,
        scale: activeProfile.likeScaleMin + seedC * scaleSpan,
        durationMs: 1050 + Math.round(seedB * 380),
      };
      setParticles((prev) => [...prev.slice(-34), particle]);
    };

    const spawnHeartParticle = () => {
      const id = nextIdRef.current++;
      const seedA = ((id * 41) % 100) / 100;
      const seedB = ((id * 67) % 100) / 100;
      const seedC = ((id * 83) % 100) / 100;
      const particle: FloatingParticle = {
        id,
        emoji: HEART_EMOJIS[id % HEART_EMOJIS.length],
        kind: 'heart',
        leftPercent: 8 + seedA * 84,
        driftX: (seedB - 0.5) * 56,
        scale: 0.92 + seedC * 0.52,
        durationMs: 1200 + Math.round(seedB * 420),
      };
      setParticles((prev) => [...prev.slice(-38), particle]);
    };

    const spawnConfettiBatch = () => {
      const batch: ConfettiPiece[] = [];
      for (let i = 0; i < activeProfile.confettiBatch; i++) {
        const id = nextIdRef.current++;
        const s1 = ((id * 29 + i * 17) % 100) / 100;
        const s2 = ((id * 59 + i * 31) % 100) / 100;
        const s3 = ((id * 73 + i * 43) % 100) / 100;
        batch.push({
          id,
          leftPercent: 4 + s1 * 92,
          driftX: (s2 - 0.5) * 110,
          color: CONFETTI_COLORS[id % CONFETTI_COLORS.length],
          widthPx: 7 + Math.round(s3 * 5),
          heightPx: 12 + Math.round(s2 * 10),
          rotationDeg: Math.round(s1 * 360),
          durationMs: 2200 + Math.round(s3 * 1300),
        });
      }
      setConfetti((prev) => [...prev.slice(-70), ...batch]);
    };

    const spawnPraiseBubble = () => {
      if (activeProfile.praisePhrases.length === 0) return;
      if (occupiedSlotsRef.current.size >= activeProfile.maxConcurrentPraise) return;

      const freeSlots: number[] = [];
      for (let idx = 0; idx < PRAISE_SLOTS.length; idx++) {
        if (!occupiedSlotsRef.current.has(idx)) {
          freeSlots.push(idx);
        }
      }
      if (freeSlots.length === 0) return;

      const id = nextIdRef.current++;
      const slotIndex = freeSlots[Math.floor(Math.random() * freeSlots.length)];
      const anchor = PRAISE_SLOTS[slotIndex];
      const jitterX = (Math.random() - 0.5) * 6;
      const jitterY = (Math.random() - 0.5) * 5;
      const text =
        activeProfile.praisePhrases[
          Math.floor(Math.random() * activeProfile.praisePhrases.length)
        ];

      occupiedSlotsRef.current.add(slotIndex);
      const bubble: PraiseBubble = {
        id,
        slotIndex,
        text,
        leftPercent: Math.max(8, Math.min(92, anchor.left + jitterX)),
        topPercent: Math.max(7, Math.min(92, anchor.top + jitterY)),
        variant: difficulty >= 10 ? 'lv10' : 'lv9',
      };

      setPraiseBubbles((prev) => [...prev, bubble]);

      // Exact lifecycle: 2s fade-in + 1s hold + 2s fade-out = 5000ms (cleanup at 5150ms)
      const cleanupTimer = window.setTimeout(() => {
        praiseTimeoutsRef.current.delete(cleanupTimer);
        occupiedSlotsRef.current.delete(slotIndex);
        setPraiseBubbles((prev) => prev.filter((b) => b.id !== id));
      }, 5150);
      praiseTimeoutsRef.current.add(cleanupTimer);
    };

    // Start LV.3+ confetti rain
    if (activeProfile.confettiIntervalMs > 0 && activeProfile.confettiBatch > 0) {
      spawnConfettiBatch();
      confettiTimerRef.current = window.setInterval(
        spawnConfettiBatch,
        activeProfile.confettiIntervalMs,
      );
    }

    // Start LV.6+ floating hearts
    if (activeProfile.heartIntervalMs > 0) {
      const firstHeartTimer = window.setTimeout(() => {
        praiseTimeoutsRef.current.delete(firstHeartTimer);
        spawnHeartParticle();
        heartTimerRef.current = window.setInterval(
          spawnHeartParticle,
          activeProfile.heartIntervalMs,
        );
      }, 160);
      praiseTimeoutsRef.current.add(firstHeartTimer);
    }

    // Start LV.9+ staggered praise speech bubbles (not simultaneous: 此起彼落)
    if (activeProfile.praiseIntervalMs > 0 && activeProfile.praisePhrases.length > 0) {
      const firstPraiseTimer = window.setTimeout(() => {
        praiseTimeoutsRef.current.delete(firstPraiseTimer);
        spawnPraiseBubble();
        praiseTimerRef.current = window.setInterval(
          spawnPraiseBubble,
          activeProfile.praiseIntervalMs,
        );
      }, 320);
      praiseTimeoutsRef.current.add(firstPraiseTimer);
    }

    if (awardedTotal <= 0) {
      playSettlementFinishSound(difficulty);
      return () => {
        stopCelebrationSounds();
      };
    }

    const durationMs = activeProfile.durationMs;
    let startTime: number | null = null;

    spawnLikeParticle();
    likeTimerRef.current = window.setInterval(
      spawnLikeParticle,
      activeProfile.likeIntervalMs,
    );

    const step = (now: number) => {
      if (startTime === null) {
        startTime = now;
      }
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Accelerating ease-in curve: starts slow and accelerates rapidly toward the end
      const eased = Math.pow(t, 2.35);
      const nextValue =
        t >= 1 ? awardedTotal : Math.floor(awardedTotal * eased);

      setDisplayAwarded(nextValue);
      setDisplayGrandTotal(settlement.previousTotalLikes + nextValue);

      if (
        nextValue > lastSoundCountRef.current &&
        now - lastSoundTickMsRef.current >= activeProfile.tickIntervalMs
      ) {
        lastSoundCountRef.current = nextValue;
        lastSoundTickMsRef.current = now;
        playLikeTickSound(eased, difficulty);
      }

      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        if (likeTimerRef.current !== null) {
          window.clearInterval(likeTimerRef.current);
          likeTimerRef.current = null;
        }
        if (heartTimerRef.current !== null) {
          window.clearInterval(heartTimerRef.current);
          heartTimerRef.current = null;
        }
        if (confettiTimerRef.current !== null && difficulty < 9) {
          window.clearInterval(confettiTimerRef.current);
          confettiTimerRef.current = null;
        }
        setIsCounting(false);
        if (!finishedRef.current) {
          finishedRef.current = true;
          playSettlementFinishSound(difficulty);
        }
      }
    };

    rafRef.current = window.requestAnimationFrame(step);

    const timeoutSet = praiseTimeoutsRef.current;
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (likeTimerRef.current !== null) {
        window.clearInterval(likeTimerRef.current);
        likeTimerRef.current = null;
      }
      if (confettiTimerRef.current !== null) {
        window.clearInterval(confettiTimerRef.current);
        confettiTimerRef.current = null;
      }
      if (heartTimerRef.current !== null) {
        window.clearInterval(heartTimerRef.current);
        heartTimerRef.current = null;
      }
      if (praiseTimerRef.current !== null) {
        window.clearInterval(praiseTimerRef.current);
        praiseTimerRef.current = null;
      }
      for (const tid of timeoutSet) {
        window.clearTimeout(tid);
      }
      timeoutSet.clear();
      stopCelebrationSounds();
    };
  }, [awardedTotal, difficulty, settlement.previousTotalLikes]);

  function handleSkipAnimation() {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (likeTimerRef.current !== null) {
      window.clearInterval(likeTimerRef.current);
      likeTimerRef.current = null;
    }
    if (heartTimerRef.current !== null) {
      window.clearInterval(heartTimerRef.current);
      heartTimerRef.current = null;
    }
    if (confettiTimerRef.current !== null && difficulty < 9) {
      window.clearInterval(confettiTimerRef.current);
      confettiTimerRef.current = null;
    }
    setDisplayAwarded(awardedTotal);
    setDisplayGrandTotal(settlement.newTotalLikes);
    setIsCounting(false);
    if (!finishedRef.current) {
      finishedRef.current = true;
      playSettlementFinishSound(difficulty);
    }
  }

  function handleCloseModal() {
    stopCelebrationSounds();
    onClose();
  }

  return (
    <div
      id="settlement-modal"
      className={`modal-backdrop ${backdropClassName}`.trim()}
      data-celebration-lv={difficulty}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settlement-modal-title"
    >
      {/* LV.3+ Falling Confetti Layer */}
      {confetti.length > 0 && (
        <div className="settlement-confetti-layer" aria-hidden="true">
          {confetti.map((piece) => (
            <span
              key={piece.id}
              className="confetti-ribbon"
              style={
                {
                  left: `${piece.leftPercent}%`,
                  width: `${piece.widthPx}px`,
                  height: `${piece.heightPx}px`,
                  backgroundColor: piece.color,
                  '--confetti-drift': `${piece.driftX}px`,
                  '--confetti-rot': `${piece.rotationDeg}deg`,
                  '--confetti-duration': `${piece.durationMs}ms`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* LV.9 & LV.10 Staggered Crowd Praise Speech Bubbles (2s in -> 1s hold -> 2s out) */}
      {praiseBubbles.length > 0 && (
        <div className="settlement-praise-layer" aria-hidden="true">
          {praiseBubbles.map((bubble) => (
            <div
              key={bubble.id}
              className={`praise-speech-bubble ${bubble.variant}`}
              style={{
                left: `${bubble.leftPercent}%`,
                top: `${bubble.topPercent}%`,
              }}
            >
              {bubble.text}
            </div>
          ))}
        </div>
      )}

      <div className="modal-dialog settlement-modal">
        <div className="modal-header" style={{ marginBottom: 12 }}>
          <div>
            <div className="page-eyebrow">
              DELIVERY COMPLETED // LV.{difficulty} SETTLEMENT
            </div>
            <h2 id="settlement-modal-title" className="modal-title">
              配送結案領讚
            </h2>
          </div>
          {isCounting && (
            <button
              type="button"
              id="btn-skip-settlement"
              className="btn btn-ghost btn-sm"
              onClick={handleSkipAnimation}
            >
              <FastForward size={14} />
              略過動畫
            </button>
          )}
        </div>

        <div className="settlement-persona-row">
          <PersonaAvatar
            name={settlement.personaName}
            avatarUrl={settlement.personaAvatarUrl}
            size="xl"
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="mono" style={{ fontSize: 12, color: 'var(--accent-cyan)' }}>
              {settlement.order.orderCode} · {settlement.personaName}（{settlement.personaUnitName}
              {settlement.personaTitle?.trim() ? ` · ${settlement.personaTitle.trim()}` : ''}）
            </div>
            <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>
              {settlement.order.title}
            </div>
          </div>
        </div>

        <div className="settlement-counter-stage">
          <div className="floating-likes-layer" aria-hidden="true">
            {particles.map((particle) => (
              <span
                key={particle.id}
                className={`floating-like-particle${
                  particle.kind === 'heart' ? ' is-heart' : ''
                }`}
                style={
                  {
                    left: `${particle.leftPercent}%`,
                    '--drift-x': `${particle.driftX}px`,
                    '--part-scale': particle.scale,
                    '--part-duration': `${particle.durationMs}ms`,
                  } as React.CSSProperties
                }
              >
                {particle.emoji}
              </span>
            ))}
          </div>

          <div className="settlement-counter-eyebrow">
            {isCounting ? 'TOTAL LIKES UPDATING...' : 'NEW TOTAL LIKES'}
          </div>
          <div
            id="settlement-likes-counter"
            className={`settlement-likes-number ${!isCounting ? 'settled' : ''}`}
          >
            <ThumbsUp size={32} />
            <span>{displayGrandTotal.toLocaleString()}</span>
          </div>

          <div className="settlement-breakdown">
            <span style={{ color: 'var(--accent-cyan)', fontWeight: 700 }}>
              本次 +{displayAwarded.toLocaleString()} 讚
            </span>
            <span>·</span>
            <span>結算前 {settlement.previousTotalLikes.toLocaleString()} 讚</span>
          </div>
          {settlement.bonusSummary && (
            <div className="settlement-bonus-note">{settlement.bonusSummary}</div>
          )}
          {settlement.seriesBonusLikes > 0 && settlement.seriesBonusSummary && (
            <div className="settlement-bonus-note" style={{ color: 'var(--accent-cyan)', marginTop: 4 }}>
              🏆 {settlement.seriesBonusSummary}
            </div>
          )}
        </div>

        <div className="settlement-total-bar">
          <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
            本次訂單獲得（基本 + 額外{settlement.seriesBonusLikes > 0 ? ' + 系列獎勵' : ''}）
          </span>
          <span
            id="settlement-formula-breakdown"
            className="mono"
            style={{ fontSize: 16, fontWeight: 700, color: 'var(--accent-amber)' }}
          >
            {settlement.seriesBonusLikes > 0
              ? `${settlement.baseLikes.toLocaleString()} + ${settlement.bonusLikes.toLocaleString()} + ${settlement.seriesBonusLikes.toLocaleString()} = ${settlement.totalLikes.toLocaleString()} 讚`
              : `${settlement.baseLikes.toLocaleString()} + ${settlement.bonusLikes.toLocaleString()} = ${settlement.totalLikes.toLocaleString()} 讚`}
          </span>
        </div>

        <div className="modal-actions" style={{ marginTop: 18 }}>
          <button
            type="button"
            id="btn-close-settlement"
            className="btn btn-primary btn-full"
            onClick={handleCloseModal}
          >
            確認收下（+{settlement.totalLikes.toLocaleString()} 讚）
            {profile.praisePhrases.length > 0 && !isCounting ? ' · 關閉慶祝' : ''}
          </button>
        </div>
      </div>
    </div>
  );
}
