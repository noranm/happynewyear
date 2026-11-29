// 연날리기 순수 게임 로직. DOM·React에 의존하지 않으므로 단위 테스트가 가능하다.
// 모든 갱신은 dt(초) 기반이라 프레임 속도와 무관하다.
// 배경·카메라 같은 연출은 여기 없다 (render.ts / camera.ts). 고도(altitude)는 여기서 정하지만
// 난이도·기록 계산에는 쓰이지 않는다 → 화면 연출이 물리에 영향을 주지 않는다.

import {
  ALTITUDE,
  COMBO,
  COUNTDOWN_DURATION,
  DIFFICULTY_CURVE,
  ENDLESS_RAMP,
  MAX_FRAME_DT,
  PARTIAL_DRAIN_BONUS_RATIO,
  RECORD,
  STEP1,
  STORM_KITE,
  WIND,
  STEP2,
  type DifficultyPoint,
} from './constants';
import { createCombo, updateCombo } from './systems/combo';
import { createTiming, updateTiming } from './systems/timing';
import { createWindState, NO_WIND_EFFECT, updateWind, windEffect, type WindEffect } from './systems/wind';
import type { Bar, FrameInput, Phase, Sim, SimEvent, Zone } from './types';

export type Rng = () => number;

/** 연의 화면 기준 위치 (가로·세로 비율) */
export const KITE_GROUND = { x: 0.36, y: 0.8 };
export const KITE_STEP1_TOP = { x: 0.42, y: 0.44 };
export const KITE_SKY = { x: 0.42, y: 0.3 };

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const randRange = (rng: Rng, lo: number, hi: number) => lo + (hi - lo) * rng();

export function createSim(): Sim {
  return {
    phase: 'idle',
    paused: false,
    phaseTime: 0,
    clock: 0,
    taps: 0,
    timing: createTiming(),
    gauge: 0,
    lift: 0,
    flightTime: 0,
    bar: { pos: 0, vel: 0, size: STEP2.BAR_SIZE },
    zone: { center: 0.5, vel: 0, size: DIFFICULTY_CURVE[0].zoneSize, goal: 0.5, retargetIn: 2, shake: 0 },
    balance: STEP2.BALANCE_START,
    overlap: 0,
    windStrength: 0.15,
    windEvent: createWindState(),
    combo: createCombo(),
    altitude: 0,
    climbRate: 0,
    maxAltitude: 0,
    boost: 0,
    kite: { x: KITE_GROUND.x, y: KITE_GROUND.y, rot: -0.15, vy: 0, spin: 0 },
    record: 0,
  };
}

/** 처음 시작·재도전 모두 이 함수로 판 단위 상태를 완전히 초기화한다. */
export function startGame(sim: Sim): void {
  const clock = sim.clock;
  Object.assign(sim, createSim(), { clock });
  setPhase(sim, 'countdown');
}

export function resetToIdle(sim: Sim): void {
  const clock = sim.clock;
  Object.assign(sim, createSim(), { clock });
}

function setPhase(sim: Sim, phase: Phase) {
  sim.phase = phase;
  sim.phaseTime = 0;
}

/** STEP 2 경과 시간에 따른 기본 난이도 (구간 사이 선형 보간, 마지막 구간 이후 완만히 계속 상승) */
export function difficultyAt(t: number): DifficultyPoint {
  const curve = DIFFICULTY_CURVE;
  if (t <= curve[0].t) return { ...curve[0] };
  const last = curve[curve.length - 1];
  if (t >= last.t) {
    const extra = t - last.t;
    return {
      ...last,
      t,
      maxSpeed: Math.min(ENDLESS_RAMP.MAX_SPEED, last.maxSpeed + extra * ENDLESS_RAMP.SPEED_PER_SEC),
      zoneSize: Math.max(ENDLESS_RAMP.MIN_SIZE, last.zoneSize - extra * ENDLESS_RAMP.SIZE_PER_SEC),
      drainBonus: Math.min(ENDLESS_RAMP.MAX_DRAIN_BONUS, last.drainBonus + extra * ENDLESS_RAMP.DRAIN_PER_SEC),
    };
  }
  let i = 0;
  while (curve[i + 1].t < t) i++;
  const a = curve[i];
  const b = curve[i + 1];
  const k = (t - a.t) / (b.t - a.t);
  return {
    t,
    zoneSize: lerp(a.zoneSize, b.zoneSize, k),
    maxSpeed: lerp(a.maxSpeed, b.maxSpeed, k),
    accel: lerp(a.accel, b.accel, k),
    retargetMin: lerp(a.retargetMin, b.retargetMin, k),
    retargetMax: lerp(a.retargetMax, b.retargetMax, k),
    drainBonus: lerp(a.drainBonus, b.drainBonus, k),
  };
}

/** 조작 바와 목표 구간의 겹침 비율. 짧은 쪽 길이를 기준으로 0~1. */
export function computeOverlap(bar: Bar, zone: { center: number; size: number }): number {
  const zoneLo = zone.center - zone.size / 2;
  const zoneHi = zone.center + zone.size / 2;
  const overlap = Math.min(bar.pos + bar.size, zoneHi) - Math.max(bar.pos, zoneLo);
  if (overlap <= 0) return 0;
  return clamp(overlap / Math.min(bar.size, zone.size), 0, 1);
}

/** 겹침 정도에 따른 초당 균형 변화량 */
export function balanceRate(overlap: number, drainBonus: number): number {
  if (overlap <= 0) return -(STEP2.BALANCE_DRAIN + drainBonus);
  const partialDrain = STEP2.BALANCE_PARTIAL_DRAIN + drainBonus * PARTIAL_DRAIN_BONUS_RATIO;
  return STEP2.BALANCE_GAIN * overlap - partialDrain * (1 - overlap);
}

/**
 * 조작 바 물리: 누르면 상승 가속, 떼면 하강 가속, 속도 제한, 경계 처리.
 * 바람은 막대에 직접 힘을 준다: 강풍은 아래위로 흔들고, 역풍은 살짝 누르고, 순풍은 차분하게.
 * noise는 -1~1의 흔들림 값 (호출하는 쪽에서 시간에 따라 만든다).
 */
export function updateBar(bar: Bar, dt: number, input: FrameInput, eff: WindEffect = NO_WIND_EFFECT, noise = 0): void {
  const accel = eff.barAccelMult;
  bar.vel += input.taps * STEP2.TAP_IMPULSE * accel;
  bar.vel += ((input.pressed ? STEP2.RISE_ACCEL : -STEP2.FALL_ACCEL) * accel + eff.barPush + eff.barJitter * noise) * dt;
  if (eff.barDamping > 0) bar.vel *= Math.exp(-eff.barDamping * dt);
  bar.vel = clamp(bar.vel, -STEP2.MAX_FALL_SPEED * eff.barSpeedMult, STEP2.MAX_RISE_SPEED * eff.barSpeedMult);
  bar.pos += bar.vel * dt;
  const top = 1 - bar.size;
  if (bar.pos < 0) {
    bar.pos = 0;
    bar.vel = bar.vel < -0.2 ? -bar.vel * STEP2.BOTTOM_BOUNCE : 0;
  } else if (bar.pos > top) {
    bar.pos = top;
    if (bar.vel > 0) bar.vel = 0;
  }
}

/** 지금 실제로 판정하고 그리는 구간 중심 (돌풍 흔들림 포함, 게이지 밖으로 나가지 않게) */
export function zoneCenterNow(zone: Zone): number {
  const half = zone.size / 2;
  return clamp(zone.center + zone.shake, half, 1 - half);
}

/**
 * 목표 구간: 정해진 목표 지점을 가속도 제한을 두고 부드럽게 따라간다.
 * 돌풍이면 그 위에 아래위 흔들림(shake)이 더해진다. shakeNoise는 -1~1.
 */
export function updateZone(
  sim: Sim,
  dt: number,
  diff: DifficultyPoint,
  rng: Rng,
  eff: WindEffect = NO_WIND_EFFECT,
  shakeNoise = 0,
): void {
  const zone = sim.zone;
  // 폭이 바뀌어도 순간이동하지 않도록 부드럽게
  const targetSize = diff.zoneSize + eff.zoneSizeAdd;
  zone.size += (targetSize - zone.size) * (1 - Math.exp(-4 * dt));
  const half = zone.size / 2;

  zone.retargetIn -= dt;
  if (zone.retargetIn <= 0 || Math.abs(zone.goal - zone.center) < 0.02) {
    zone.goal = pickGoal(zone.center, half, rng);
    zone.retargetIn = randRange(rng, diff.retargetMin, diff.retargetMax);
  }

  const desired = clamp((zone.goal - zone.center) * STEP2.ZONE_STEER, -diff.maxSpeed, diff.maxSpeed);
  const maxDv = diff.accel * dt;
  zone.vel += clamp(desired - zone.vel, -maxDv, maxDv);
  zone.center += zone.vel * dt;
  if (zone.center < half) {
    zone.center = half;
    zone.vel = Math.max(0, zone.vel);
  } else if (zone.center > 1 - half) {
    zone.center = 1 - half;
    zone.vel = Math.min(0, zone.vel);
  }
  zone.shake = eff.zoneShake * shakeNoise;
}

function pickGoal(center: number, half: number, rng: Rng): number {
  const lo = half;
  const hi = 1 - half;
  for (let i = 0; i < 6; i++) {
    const g = randRange(rng, lo, hi);
    if (Math.abs(g - center) >= STEP2.ZONE_MIN_JUMP) return g;
  }
  return center > 0.5 ? lo : hi;
}

/** 고도 → 기록 높이 (m, 정수) */
export function heightMeters(altitude: number): number {
  return Math.floor(altitude * RECORD.METERS_PER_ALTITUDE);
}

/** 고도 변화량: 구간에 맞추면 오르고, 놓치면 오를 때보다 빠르게 떨어진다 */
export function climbRateFor(overlap: number): number {
  if (overlap >= COMBO.MIN_OVERLAP) return ALTITUDE.CLIMB_PER_SEC * overlap;
  return -ALTITUDE.FALL_PER_SEC * (1 - overlap / COMBO.MIN_OVERLAP);
}

function beginStep2(sim: Sim) {
  setPhase(sim, 'step2');
  sim.flightTime = 0;
  sim.balance = STEP2.BALANCE_START;
  const diff = difficultyAt(0);
  sim.zone = { center: 0.45, vel: 0, size: diff.zoneSize, goal: 0.45, retargetIn: 1.2, shake: 0 };
  sim.bar = { pos: 0.45 - STEP2.BAR_SIZE / 2, vel: 0, size: STEP2.BAR_SIZE };
  sim.windEvent = createWindState();
  sim.combo = createCombo();
  sim.altitude = 0;
  sim.climbRate = 0;
  sim.maxAltitude = 0;
  sim.boost = 0;
}

/** 한 프레임 진행. 일어난 이벤트를 돌려준다. */
export function stepSim(sim: Sim, rawDt: number, input: FrameInput, rng: Rng = Math.random): SimEvent[] {
  const events: SimEvent[] = [];
  if (sim.paused || rawDt <= 0) return events;
  const dt = Math.min(rawDt, MAX_FRAME_DT);
  sim.clock += dt;
  sim.phaseTime += dt;
  const k = sim.kite;

  switch (sim.phase) {
    case 'idle':
      k.x = KITE_GROUND.x;
      k.y = KITE_GROUND.y;
      k.rot = -0.15 + Math.sin(sim.clock * 2) * 0.03;
      sim.windStrength = 0.15;
      break;

    case 'countdown':
      if (sim.phaseTime >= COUNTDOWN_DURATION) setPhase(sim, 'step1');
      break;

    case 'step1': {
      // 타이밍 막대: 과녁 칸에 맞춰 누를 때마다 연이 한 칸씩 오른다
      sim.taps += input.taps;
      events.push(...updateTiming(sim.timing, dt, input.taps, rng));
      sim.gauge = clamp(sim.timing.hits / STEP1.TARGET_HITS, 0, 1);
      sim.lift += (sim.gauge - sim.lift) * (1 - Math.exp(-STEP1.LIFT_SMOOTHING * dt));
      placeStep1Kite(sim);
      if (sim.timing.hits >= STEP1.TARGET_HITS) {
        setPhase(sim, 'launch');
        events.push('step1Success');
      } else if (sim.phaseTime >= STEP1.DURATION) {
        setPhase(sim, 'drop');
        k.vy = 0;
        events.push('step1Fail');
      }
      break;
    }

    case 'launch': {
      const t = clamp(sim.phaseTime / STEP1.LAUNCH_ANIM, 0, 1);
      const e = easeOutCubic(t);
      const startX = lerp(KITE_GROUND.x, KITE_STEP1_TOP.x, sim.lift);
      const startY = lerp(KITE_GROUND.y, KITE_STEP1_TOP.y, sim.lift);
      // 위로 크게 솟았다가 비행 위치에 자리잡는다
      k.x = lerp(startX, KITE_SKY.x, e) + Math.sin(t * Math.PI) * 0.06;
      k.y = lerp(startY, KITE_SKY.y, e) - Math.sin(t * Math.PI) * 0.1;
      k.rot = Math.sin(t * Math.PI * 3) * 0.25 * (1 - t);
      sim.windStrength = 0.6;
      if (sim.phaseTime >= STEP1.LAUNCH_ANIM) {
        beginStep2(sim);
        events.push('step2Start');
      }
      break;
    }

    case 'drop': {
      k.vy += 0.9 * dt;
      k.y = Math.min(KITE_GROUND.y + 0.04, k.y + k.vy * dt);
      k.x += Math.sin(sim.phaseTime * 7) * 0.06 * dt;
      k.rot = Math.sin(sim.phaseTime * 9) * 0.4;
      if (sim.phaseTime >= STEP1.DROP_ANIM) {
        setPhase(sim, 'fail');
        events.push('fail');
      }
      break;
    }

    case 'step2':
      stepFlight(sim, dt, input, rng, events);
      break;

    case 'crash': {
      k.vy += 0.8 * dt;
      k.y += k.vy * dt;
      k.x += (sim.windStrength * 0.08 + Math.sin(sim.phaseTime * 5) * 0.05) * dt;
      k.rot += k.spin * dt;
      // 하늘에서 마을로 곤두박질 (배경이 따라 내려온다)
      sim.climbRate = -ALTITUDE.CRASH_FALL_PER_SEC;
      sim.altitude = Math.max(0, sim.altitude + sim.climbRate * dt);
      if (sim.phaseTime >= STEP2.CRASH_ANIM) {
        setPhase(sim, 'result');
        events.push('result');
      }
      break;
    }

    case 'fail':
    case 'result':
      break;
  }
  return events;
}

function stepFlight(sim: Sim, dt: number, input: FrameInput, rng: Rng, events: SimEvent[]) {
  const k = sim.kite;
  sim.flightTime += dt;
  const diff = difficultyAt(sim.flightTime);

  // 바람 이벤트 → 막대(강풍·역풍·순풍) 또는 초록 구간(돌풍)에 주는 힘
  events.push(...updateWind(sim.windEvent, sim.flightTime, dt, rng));
  const eff = windEffect(sim.windEvent);
  // 흔들림: 서로 다른 주기의 사인을 섞어 불규칙하지만 결정적인 값.
  // 주기가 너무 빠르면 떨림이 상쇄돼 안 보이므로, 눈에 띄게 오르내리는 속도로 둔다.
  const noise = Math.sin(sim.clock * 4.7) * 0.6 + Math.sin(sim.clock * 9.3 + 1.3) * 0.4;
  const zoneNoise = Math.sin(sim.clock * 5.3) * 0.65 + Math.sin(sim.clock * 11.1 + 0.7) * 0.35;

  updateZone(sim, dt, diff, rng, eff, zoneNoise);
  updateBar(sim.bar, dt, input, eff, noise);
  sim.overlap = computeOverlap(sim.bar, { center: zoneCenterNow(sim.zone), size: sim.zone.size });

  let rate = balanceRate(sim.overlap, diff.drainBonus);
  if (rate < 0) rate *= eff.drainMult;
  if (sim.flightTime < STEP2.GRACE_TIME) rate = Math.max(0, rate);
  sim.balance = clamp(sim.balance + rate * dt, 0, 1);

  const combo = updateCombo(sim.combo, sim.overlap, dt);
  events.push(...combo.events);
  // PERFECT·PERFECT COMBO: 연을 위로 쑥 (아래에서 몇 프레임에 걸쳐 올려 준다)
  if (combo.events.includes('perfect') || combo.events.includes('combo')) sim.boost += ALTITUDE.PERFECT_BOOST;

  // 고도: 잘하면 오르고, 못하면 떨어진다
  const targetRate = sim.flightTime < STEP2.GRACE_TIME ? Math.max(0, climbRateFor(sim.overlap)) : climbRateFor(sim.overlap);
  sim.climbRate += (targetRate - sim.climbRate) * (1 - Math.exp(-3 * dt));
  const boostStep = Math.min(sim.boost, (ALTITUDE.PERFECT_BOOST / ALTITUDE.PERFECT_BOOST_TIME) * dt);
  sim.boost -= boostStep;
  sim.altitude = clamp(sim.altitude + sim.climbRate * dt + boostStep, 0, ALTITUDE.MAX);
  sim.maxAltitude = Math.max(sim.maxAltitude, sim.altitude);

  sim.windStrength = clamp(0.15 + Math.abs(sim.zone.vel) * 0.6 + eff.visualStrength, 0, 1);
  placeFlyingKite(sim, eff);

  if (sim.balance <= 0) {
    sim.record = heightMeters(sim.maxAltitude);
    setPhase(sim, 'crash');
    k.vy = -0.05;
    k.spin = 9;
    events.push('crash');
  }
}

function placeStep1Kite(sim: Sim) {
  const k = sim.kite;
  const l = sim.lift;
  const wobble = Math.sin(sim.clock * 6) * 0.012 * l;
  k.x = lerp(KITE_GROUND.x, KITE_STEP1_TOP.x, l) + wobble;
  k.y = lerp(KITE_GROUND.y, KITE_STEP1_TOP.y, l) + Math.cos(sim.clock * 5) * 0.008 * l;
  k.rot = -0.15 * (1 - l) + Math.sin(sim.clock * 4) * 0.12 * l;
  sim.windStrength = 0.15 + l * 0.3;
}

/**
 * 균형이 좋으면 잔잔하게, 나쁘면 크게 흔들린다. 바와 구간의 어긋남 방향으로 기운다.
 * 고도가 떨어지는 중이거나 균형이 나쁘면 화면에서도 연이 아래로 처진다.
 */
function placeFlyingKite(sim: Sim, eff: WindEffect) {
  const k = sim.kite;
  const c = sim.clock;
  const instability = Math.pow(1 - sim.balance, 1.4);
  const calm = sim.windEvent.kind === 'tailwind' && sim.windEvent.stage === 'active' ? 0.5 : 1;
  const amp = (0.008 + instability * 0.09) * calm;
  const shake = eff.barJitter * 0.005;
  const error = sim.bar.pos + sim.bar.size / 2 - zoneCenterNow(sim.zone);
  // 떨어지는 중엔 처지고, PERFECT로 오르는 중엔 화면에서도 위로 튀어 오른다
  const sag = Math.max(0, -sim.climbRate) * 1.6 + (1 - sim.balance) * 0.08 - Math.min(0.08, sim.boost * 1.6);
  // 강풍: 연이 하늘에서 크게 휩쓸리고 출렁이며 기운다 (막대 흔들림과 같은 박자로 위아래 출렁)
  const storm = sim.windEvent.kind === 'strong' ? eff.barJitter / WIND.KINDS.strong.barJitter : 0;
  const swayX = storm * STORM_KITE.SWAY_X * (Math.sin(c * 2.3) * 0.7 + Math.sin(c * 5.9 + 0.8) * 0.3);
  const bobY = storm * STORM_KITE.BOB_Y * (Math.sin(c * 4.7) * 0.6 + Math.sin(c * 9.3 + 1.3) * 0.4);
  const tilt = storm * STORM_KITE.TILT * (Math.sin(c * 2.3 + 0.5) * 0.7 + Math.sin(c * 7.1) * 0.3);
  k.x =
    KITE_SKY.x +
    (Math.sin(c * 1.3) * 0.6 + Math.sin(c * 3.7) * 0.4) * amp -
    error * 0.12 +
    swayX +
    Math.sin(c * 23) * shake;
  k.y =
    KITE_SKY.y +
    (Math.cos(c * 1.1) * 0.6 + Math.sin(c * 4.3) * 0.4) * amp * 0.8 +
    error * 0.08 +
    sag -
    bobY +
    Math.cos(c * 19) * shake;
  k.rot = clamp(-error * 1.4, -0.6, 0.6) + tilt + Math.sin(c * 5.3) * (0.03 + instability * 0.5 + eff.visualStrength * 0.08);
}

export function isActivePhase(phase: Phase): boolean {
  return phase === 'countdown' || phase === 'step1' || phase === 'launch' || phase === 'step2' || phase === 'crash' || phase === 'drop';
}
