// 돌발 바람 이벤트. 한 번에 하나만 일어나고(경고 → 진행 → 잔잔), 끝난 뒤 간격을 둔다.

import { WIND, type WindKind, type WindKindConfig } from '../constants';
import type { SimEvent, WindState } from '../types';

type Rng = () => number;
type EventKind = Exclude<WindKind, 'normal'>;

/** 지금 막대·구간에 적용할 바람 효과 */
export interface WindEffect {
  barPush: number;
  barJitter: number;
  barDamping: number;
  barAccelMult: number;
  barSpeedMult: number;
  zoneShake: number;
  zoneSizeAdd: number;
  drainMult: number;
  visualStrength: number;
}

export const NO_WIND_EFFECT: WindEffect = {
  barPush: 0,
  barJitter: 0,
  barDamping: 0,
  barAccelMult: 1,
  barSpeedMult: 1,
  zoneShake: 0,
  zoneSizeAdd: 0,
  drainMult: 1,
  visualStrength: 0,
};

/** 효과가 갑자기 켜지거나 꺼지지 않도록 앞뒤로 섞는 시간 */
const BLEND_TIME = 0.4;

const randRange = (rng: Rng, [lo, hi]: readonly [number, number]) => lo + (hi - lo) * rng();

export function windConfig(kind: EventKind): WindKindConfig {
  return WIND.KINDS[kind];
}

export function createWindState(): WindState {
  return { stage: 'calm', kind: 'normal', timer: 0, total: 0, nextIn: WIND.FIRST_EVENT_AT, intensity: 1, count: 0 };
}

/** STEP 2 경과 시간에 따라 뽑을 수 있는 바람과 가중치 (일반 바람 포함) */
export function windWeights(t: number): Array<[WindKind, number]> {
  const fade = Math.min(1, t / WIND.NORMAL_WEIGHT_FADE_TIME);
  const list: Array<[WindKind, number]> = [
    ['normal', WIND.NORMAL_WEIGHT_START + (WIND.NORMAL_WEIGHT_END - WIND.NORMAL_WEIGHT_START) * fade],
  ];
  for (const kind of Object.keys(WIND.KINDS) as EventKind[]) {
    const cfg = WIND.KINDS[kind];
    if (t >= cfg.unlockAt) list.push([kind, cfg.weight]);
  }
  return list;
}

export function pickWindKind(t: number, rng: Rng): WindKind {
  const weights = windWeights(t);
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [kind, w] of weights) {
    r -= w;
    if (r < 0) return kind;
  }
  return 'normal';
}

/** 바람 상태 진행 */
export function updateWind(w: WindState, t: number, dt: number, rng: Rng): SimEvent[] {
  const events: SimEvent[] = [];
  w.intensity = Math.min(WIND.INTENSITY_MAX, 1 + t * WIND.INTENSITY_PER_SEC);

  if (w.stage === 'calm') {
    w.nextIn -= dt;
    if (w.nextIn > 0) return events;
    const kind = pickWindKind(t, rng);
    if (kind === 'normal') {
      // 일반 바람: 이번엔 그냥 넘어가고 조금 뒤 다시 뽑는다
      w.nextIn = randRange(rng, [WIND.GAP_MIN, WIND.GAP_MAX]) * 0.5;
      return events;
    }
    w.kind = kind;
    if (windConfig(kind).warn) {
      w.stage = 'warning';
      w.timer = WIND.WARNING_TIME;
      events.push('windWarning');
    } else {
      startActive(w, rng, events);
    }
    return events;
  }

  w.timer -= dt;
  if (w.timer > 0) return events;
  if (w.stage === 'warning') {
    startActive(w, rng, events);
  } else {
    w.stage = 'calm';
    w.kind = 'normal';
    w.timer = 0;
    w.nextIn = randRange(rng, [WIND.GAP_MIN, WIND.GAP_MAX]);
    events.push('windEnd');
  }
  return events;
}

function startActive(w: WindState, rng: Rng, events: SimEvent[]) {
  w.stage = 'active';
  w.total = randRange(rng, windConfig(w.kind as EventKind).duration);
  w.timer = w.total;
  w.count += 1;
  events.push('windStart');
}

/** 지금 적용할 바람 효과. 진행 중일 때만, 앞뒤 BLEND_TIME 동안 서서히 섞는다. */
export function windEffect(w: WindState): WindEffect {
  if (w.stage !== 'active' || w.kind === 'normal') return NO_WIND_EFFECT;
  const cfg = windConfig(w.kind);
  const elapsed = w.total - w.timer;
  const blend = Math.max(0, Math.min(1, elapsed / BLEND_TIME, w.timer / BLEND_TIME));
  const k = blend * w.intensity;
  const scale = (m: number) => 1 + (m - 1) * blend;
  return {
    barPush: cfg.barPush * k,
    barJitter: cfg.barJitter * k,
    barDamping: cfg.barDamping * blend,
    barAccelMult: scale(cfg.barAccelMult),
    barSpeedMult: scale(cfg.barSpeedMult),
    zoneShake: cfg.zoneShake * k,
    zoneSizeAdd: cfg.zoneSizeAdd * blend,
    drainMult: scale(cfg.drainMult),
    visualStrength: cfg.visualStrength * blend,
  };
}
