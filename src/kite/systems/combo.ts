// PERFECT · 콤보. 구간 안에서 연속으로 버틴 시간에 따라 단계가 오른다.
// 균형은 회복시키지 않고, PERFECT COMBO가 오를 때마다 복주머니를 준다.

import { COMBO, REWARDS } from '../constants';
import type { ComboState, SimEvent } from '../types';

export function createCombo(): ComboState {
  return { streak: 0, combo: 0, tier: 'none', maxCombo: 0, bestStreak: 0, pouches: 0 };
}

/** PERFECT COMBO 횟수: 연속 10초 = 1, 이후 5초마다 +1 */
export function comboCountAt(streak: number): number {
  if (streak < COMBO.COMBO_AT) return 0;
  return 1 + Math.floor((streak - COMBO.COMBO_AT) / COMBO.COMBO_EVERY);
}

/** 콤보 단계 하나에 주는 복주머니 */
export function pouchesForCombo(count: number): number {
  return count >= REWARDS.BIG_COMBO_AT ? REWARDS.POUCH_PER_BIG_COMBO : REWARDS.POUCH_PER_COMBO;
}

export function updateCombo(c: ComboState, overlap: number, dt: number): { events: SimEvent[]; pouches: number } {
  const events: SimEvent[] = [];

  if (overlap < COMBO.MIN_OVERLAP) {
    if (c.streak >= COMBO.GOOD_AT) events.push('comboBreak');
    c.streak = 0;
    c.combo = 0;
    c.tier = 'none';
    return { events, pouches: 0 };
  }

  const prev = c.streak;
  c.streak += dt;
  c.bestStreak = Math.max(c.bestStreak, c.streak);
  const crossed = (at: number) => prev < at && c.streak >= at;
  let pouches = 0;

  if (crossed(COMBO.GOOD_AT)) {
    c.tier = 'good';
    events.push('good');
  }
  if (crossed(COMBO.PERFECT_AT)) {
    c.tier = 'perfect';
    events.push('perfect');
  }
  const count = comboCountAt(c.streak);
  if (count > c.combo) {
    c.combo = count;
    c.tier = 'combo';
    c.maxCombo = Math.max(c.maxCombo, count);
    pouches = pouchesForCombo(count);
    c.pouches += pouches;
    events.push('combo');
  }
  return { events, pouches };
}
