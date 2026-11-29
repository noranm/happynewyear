// STEP 1 타이밍 막대. 표시가 가로 막대 위를 좌우로 오가고, 과녁 칸에 있을 때 누르면 성공.
// 맞힐 때마다 표시는 빨라지고 칸은 좁아지며 자리를 옮긴다. 빗나가면 성공 횟수가 하나 줄어든다.

import { STEP1 } from '../constants';
import type { SimEvent, TimingState } from '../types';

type Rng = () => number;

const MIN_ZONE_WIDTH = 0.1;
/** 칸이 막대 끝에 너무 붙지 않게 두는 여백 */
const EDGE = 0.05;
/** 새 칸은 지금 표시 위치에서 이만큼은 떨어진 곳에 */
const MIN_JUMP = 0.25;

export function createTiming(): TimingState {
  return {
    cursor: 0,
    dir: 1,
    speed: STEP1.CURSOR_SPEED,
    zoneCenter: 0.62,
    zoneWidth: STEP1.ZONE_WIDTH,
    hits: 0,
    cooldown: 0,
    last: null,
  };
}

export function cursorInZone(t: TimingState): boolean {
  return Math.abs(t.cursor - t.zoneCenter) <= t.zoneWidth / 2;
}

function moveZone(t: TimingState, rng: Rng) {
  const half = t.zoneWidth / 2;
  const lo = half + EDGE;
  const hi = 1 - half - EDGE;
  for (let i = 0; i < 8; i++) {
    const c = lo + (hi - lo) * rng();
    if (Math.abs(c - t.cursor) >= MIN_JUMP) {
      t.zoneCenter = c;
      return;
    }
  }
  t.zoneCenter = t.cursor > 0.5 ? lo : hi;
}

/** 한 프레임: 이번 프레임에 누른 게 있으면 지금 표시 위치로 판정하고, 표시를 움직인다. */
export function updateTiming(t: TimingState, dt: number, taps: number, rng: Rng): SimEvent[] {
  const events: SimEvent[] = [];
  t.cooldown = Math.max(0, t.cooldown - dt);

  if (taps > 0 && t.cooldown <= 0) {
    t.cooldown = STEP1.TAP_COOLDOWN;
    if (cursorInZone(t)) {
      t.hits += 1;
      t.last = 'hit';
      t.speed += STEP1.CURSOR_SPEED_UP;
      t.zoneWidth = Math.max(MIN_ZONE_WIDTH, t.zoneWidth - STEP1.ZONE_SHRINK);
      moveZone(t, rng);
      events.push('step1Hit');
    } else {
      t.hits = Math.max(0, t.hits - STEP1.MISS_PENALTY);
      t.last = 'miss';
      events.push('step1Miss');
    }
  }

  t.cursor += t.dir * t.speed * dt;
  if (t.cursor > 1) {
    t.cursor = 2 - t.cursor;
    t.dir = -1;
  } else if (t.cursor < 0) {
    t.cursor = -t.cursor;
    t.dir = 1;
  }
  return events;
}
