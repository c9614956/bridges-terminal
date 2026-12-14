import { describe, expect, it } from 'vitest';
import {
  LV10_EXTRA_PRAISE_PHRASES,
  LV10_PRAISE_PHRASES,
  LV9_PRAISE_PHRASES,
  getCelebrationProfile,
} from '../celebrationConfig';
import { SOUND_CATALOG } from '../soundEffects';

describe('LV.1-LV.10 Celebration Config & Sound Catalog', () => {
  it('scales likes density, tick speed, and duration monotonically from LV.1 to LV.10', () => {
    for (let lv = 1; lv < 10; lv++) {
      const curr = getCelebrationProfile(lv);
      const next = getCelebrationProfile(lv + 1);
      expect(next.durationMs).toBeGreaterThan(curr.durationMs);
      expect(next.likeIntervalMs).toBeLessThan(curr.likeIntervalMs);
      expect(next.tickIntervalMs).toBeLessThan(curr.tickIntervalMs);
    }
  });

  it('activates celebration layers strictly by level tiers (1-2, 3-5, 6-8, 9-10)', () => {
    // LV.1 & LV.2: no cheer audio, no confetti, no hearts, no praise bubbles
    for (const lv of [1, 2]) {
      const p = getCelebrationProfile(lv);
      expect(p.hasCheerAudio).toBe(false);
      expect(p.confettiIntervalMs).toBe(0);
      expect(p.heartIntervalMs).toBe(0);
      expect(p.praiseIntervalMs).toBe(0);
      expect(p.praisePhrases).toHaveLength(0);
    }

    // LV.3 - LV.5: applause + confetti increasing, no hearts, no praise
    for (const lv of [3, 4, 5]) {
      const p = getCelebrationProfile(lv);
      expect(p.hasCheerAudio).toBe(true);
      expect(p.confettiIntervalMs).toBeGreaterThan(0);
      expect(p.confettiBatch).toBeGreaterThanOrEqual(1);
      expect(p.heartIntervalMs).toBe(0);
      expect(p.praiseIntervalMs).toBe(0);
    }
    expect(getCelebrationProfile(5).confettiIntervalMs).toBeLessThan(
      getCelebrationProfile(4).confettiIntervalMs,
    );
    expect(getCelebrationProfile(4).confettiIntervalMs).toBeLessThan(
      getCelebrationProfile(3).confettiIntervalMs,
    );

    // LV.6 - LV.8: applause + bubble pops + confetti + hearts increasing, no praise
    for (const lv of [6, 7, 8]) {
      const p = getCelebrationProfile(lv);
      expect(p.hasCheerAudio).toBe(true);
      expect(p.confettiIntervalMs).toBeGreaterThan(0);
      expect(p.heartIntervalMs).toBeGreaterThan(0);
      expect(p.praiseIntervalMs).toBe(0);
    }
    expect(getCelebrationProfile(8).heartIntervalMs).toBeLessThan(
      getCelebrationProfile(7).heartIntervalMs,
    );
    expect(getCelebrationProfile(7).heartIntervalMs).toBeLessThan(
      getCelebrationProfile(6).heartIntervalMs,
    );

    // LV.9 & LV.10: full celebration + staggered praise bubbles
    const p9 = getCelebrationProfile(9);
    const p10 = getCelebrationProfile(10);
    expect(p9.praiseIntervalMs).toBeGreaterThan(0);
    expect(p10.praiseIntervalMs).toBeGreaterThan(0);
    expect(p10.praiseIntervalMs).toBeLessThan(p9.praiseIntervalMs);
    expect(p10.maxConcurrentPraise).toBeGreaterThan(p9.maxConcurrentPraise);
  });

  it('enforces praise phrase character limits (LV.9 <= 5 chars, LV.10 <= 6 chars & includes LV.9)', () => {
    expect(LV9_PRAISE_PHRASES.length).toBeGreaterThanOrEqual(8);
    for (const phrase of LV9_PRAISE_PHRASES) {
      expect([...phrase].length).toBeLessThanOrEqual(5);
    }

    expect(LV10_EXTRA_PRAISE_PHRASES.length).toBeGreaterThanOrEqual(6);
    for (const phrase of LV10_EXTRA_PRAISE_PHRASES) {
      expect([...phrase].length).toBeLessThanOrEqual(6);
    }

    // LV.10 pool must include all LV.9 phrases as well
    for (const phrase of LV9_PRAISE_PHRASES) {
      expect(LV10_PRAISE_PHRASES).toContain(phrase);
    }
  });

  it('registers all 12 independent MP3 sound assets in SOUND_CATALOG', () => {
    expect(SOUND_CATALOG).toHaveLength(12);
    const files = SOUND_CATALOG.map((s) => s.fileName);
    expect(files).toContain('ui_expand.mp3');
    expect(files).toContain('ui_collapse.mp3');
    expect(files).toContain('order_accept_1bar.mp3');
    expect(files).toContain('order_complete_2bar.mp3');
    for (let lv = 3; lv <= 10; lv++) {
      expect(files).toContain(`cheer_lv${String(lv).padStart(2, '0')}.mp3`);
    }
  });
});
