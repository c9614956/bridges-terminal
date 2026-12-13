import { useEffect, useRef, useState } from 'react';
import { FastForward, ThumbsUp } from 'lucide-react';
import type { SettlementPayload } from '../types/domain';
import {
  playCompleteFanfare,
  playLikeTickSound,
  playSettlementFinishSound,
} from '../lib/soundEffects';
import { PersonaAvatar } from './PersonaAvatar';

interface FloatingParticle {
  id: number;
  leftPercent: number;
  driftX: number;
  scale: number;
  durationMs: number;
}

interface SettlementModalProps {
  settlement: SettlementPayload;
  backdropClassName?: string;
  onClose: () => void;
}

export function SettlementModal({
  settlement,
  backdropClassName = 'modal-backdrop-top',
  onClose,
}: SettlementModalProps) {
  const awardedTotal = settlement.totalLikes;
  const [displayAwarded, setDisplayAwarded] = useState(0);
  const [displayGrandTotal, setDisplayGrandTotal] = useState(
    settlement.previousTotalLikes,
  );
  const [isCounting, setIsCounting] = useState(awardedTotal > 0);
  const [particles, setParticles] = useState<FloatingParticle[]>([]);

  const rafRef = useRef<number | null>(null);
  const particleTimerRef = useRef<number | null>(null);
  const nextParticleIdRef = useRef(1);
  const lastSoundTickMsRef = useRef(0);
  const lastSoundCountRef = useRef(0);
  const finishedRef = useRef(false);

  useEffect(() => {
    finishedRef.current = false;
    lastSoundTickMsRef.current = 0;
    lastSoundCountRef.current = 0;

    playCompleteFanfare();

    if (awardedTotal <= 0) {
      playSettlementFinishSound();
      return;
    }

    const durationMs =
      awardedTotal <= 20
        ? 1500
        : Math.min(2900, Math.round(1700 + Math.log10(awardedTotal) * 340));

    let startTime: number | null = null;

    const spawnParticle = () => {
      const id = nextParticleIdRef.current++;
      const seedA = ((id * 37) % 100) / 100;
      const seedB = ((id * 53) % 100) / 100;
      const seedC = ((id * 71) % 100) / 100;
      const particle: FloatingParticle = {
        id,
        leftPercent: 12 + seedA * 76,
        driftX: (seedB - 0.5) * 44,
        scale: 0.9 + seedC * 0.55,
        durationMs: 1050 + Math.round(seedB * 350),
      };
      setParticles((prev) => [...prev.slice(-26), particle]);
    };

    spawnParticle();
    particleTimerRef.current = window.setInterval(spawnParticle, 95);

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

      if (nextValue > lastSoundCountRef.current && now - lastSoundTickMsRef.current >= 45) {
        lastSoundCountRef.current = nextValue;
        lastSoundTickMsRef.current = now;
        playLikeTickSound(eased);
      }

      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        if (particleTimerRef.current !== null) {
          window.clearInterval(particleTimerRef.current);
          particleTimerRef.current = null;
        }
        setIsCounting(false);
        if (!finishedRef.current) {
          finishedRef.current = true;
          playSettlementFinishSound();
        }
      }
    };

    rafRef.current = window.requestAnimationFrame(step);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (particleTimerRef.current !== null) {
        window.clearInterval(particleTimerRef.current);
        particleTimerRef.current = null;
      }
    };
  }, [awardedTotal, settlement.previousTotalLikes]);

  function handleSkipAnimation() {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (particleTimerRef.current !== null) {
      window.clearInterval(particleTimerRef.current);
      particleTimerRef.current = null;
    }
    setDisplayAwarded(awardedTotal);
    setDisplayGrandTotal(settlement.newTotalLikes);
    setIsCounting(false);
    if (!finishedRef.current) {
      finishedRef.current = true;
      playSettlementFinishSound();
    }
  }

  return (
    <div
      id="settlement-modal"
      className={`modal-backdrop ${backdropClassName}`.trim()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settlement-modal-title"
    >
      <div className="modal-dialog settlement-modal">
        <div className="modal-header" style={{ marginBottom: 12 }}>
          <div>
            <div className="page-eyebrow">DELIVERY COMPLETED // LIKES SETTLEMENT</div>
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
                className="floating-like-particle"
                style={
                  {
                    left: `${particle.leftPercent}%`,
                    '--drift-x': `${particle.driftX}px`,
                    '--part-scale': particle.scale,
                    '--part-duration': `${particle.durationMs}ms`,
                  } as React.CSSProperties
                }
              >
                👍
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
              ? `${settlement.baseLikes.toLocaleString()} + ${settlement.orderBonusLikes.toLocaleString()} + ${settlement.seriesBonusLikes.toLocaleString()} = ${settlement.totalLikes.toLocaleString()} 讚`
              : `${settlement.baseLikes.toLocaleString()} + ${settlement.orderBonusLikes.toLocaleString()} = ${settlement.totalLikes.toLocaleString()} 讚`}
          </span>
        </div>

        {settlement.unlockedOrders && settlement.unlockedOrders.length > 0 && (
          <div className="banner cyan" id="settlement-unlocked-banner" style={{ marginTop: 12 }}>
            {settlement.unlockedOrders.map((u) => (
              <div key={u.id}>
                🔓 已自動解鎖系列下一單：<strong>{u.orderCode}</strong> — {u.title}
                {u.status === 'accepted' ? '（已自動強制承接）' : '（已進入待承接）'}
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
          <button
            type="button"
            id="btn-confirm-settlement"
            className="btn btn-primary btn-full"
            onClick={onClose}
          >
            確認收下（+{awardedTotal.toLocaleString()} 讚）
          </button>
        </div>
      </div>
    </div>
  );
}
