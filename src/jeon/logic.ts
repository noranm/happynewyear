// 게임 규칙. 화면·입력과 분리된 순수 상태 기계라 테스트로 검증할 수 있다.
//
// 핵심 루프: 이모 등 뒤에서 좌우로 움직이며 → 몸을 숙여 전을 집고 → 볼 빵빵하게 씹고 → 삼키면 +1.
// 엄마는 평소 프라이팬을 보다가 왼쪽·오른쪽을 살피고(이모 몸 뒤로 피하면 됨),
// 가끔 상체를 들어 전체를 훑는 집중 감시를 한다(가만히, 고개 들고, 입 비우고 있어야 함).

import {
  COUNTDOWN_DURATION,
  FAKE,
  FOCUS,
  GAME,
  IMO,
  KID,
  MAX_FRAME_DT,
  MOM,
  MOM_CURVE,
  MOM_POSE,
  BASKET,
  VIEW,
  WORLD,
  type MomDifficulty,
} from './constants';

export type Phase = 'idle' | 'countdown' | 'play' | 'end' | 'result';

export type MomState =
  | 'cook' // 프라이팬을 보며 전 부치기
  | 'glance' // 눈동자가 먼저 한쪽으로 (예고)
  | 'look' // 고개·상체를 돌려 한쪽을 봄
  | 'focusStop' // 집중 감시 1: 뒤집개를 멈춤
  | 'focusSuspect' // 2: 수상한 표정
  | 'focusRise' // 3: 상체를 들어 이모 너머로
  | 'focusSweep' // 4: 왼쪽부터 오른쪽까지 훑음
  | 'focusStare' // 5: 빤히 감시
  | 'angry';

export type EatState = 'idle' | 'reach' | 'chew' | 'swallow';

export interface FrameInput {
  /** 전 먹기 버튼을 누르고 있는가 (누르는 동안 고개를 숙임) */
  eat: boolean;
  /** -1 왼쪽, 0 정지, +1 오른쪽 (누르고 있는 동안 계속) */
  dir: number;
}

export type SimEvent =
  | 'countdownTick'
  | 'start'
  | 'grab'
  | 'swallow'
  | 'glance'
  | 'look'
  | 'focus'
  | 'caught'
  | 'end'
  | 'result';

export interface Slot {
  /** 전 종류 (JEON_TYPES 순서) */
  type: number;
  x: number;
  /** 소쿠리 중심 기준 세로 위치 (그리기용, 작을수록 뒤) */
  dy: number;
  /** 모양 변주 (뒤집기·기울기 조합, 그리기용) */
  variant: number;
  has: boolean;
  t: number;
}

export interface Sim {
  phase: Phase;
  paused: boolean;
  clock: number;
  phaseTime: number;
  elapsed: number;

  kid: {
    x: number;
    moving: boolean;
    /** 고개를 숙이고 있음 (= 먹기 버튼을 누르고 있음) */
    headDown: boolean;
    eat: EatState;
    reach: number;
    slot: number;
    /** 씹기·삼키기 경과 */
    chew: number;
    mouthType: number;
    stun: number;
  };
  slots: Slot[];
  imo: { x: number };
  mom: {
    state: MomState;
    t: number;
    duration: number;
    /** 이번에 살피는 쪽 -1 왼쪽 / +1 오른쪽 */
    side: number;
    /** 이번 고개 돌림의 목표 (-1~1) */
    target: number;
    lean: number;
    rise: number;
    /** 현재 시선 (-1 왼쪽 끝 ~ 0 정면 ~ 1 오른쪽 끝) */
    gaze: number;
    fake: boolean;
    sinceFocus: number;
    scold: string;
  };
  /** 엄마가 보는 중이고 아이가 시야에 드러나 있음 (땀방울 연출용) */
  exposed: boolean;
  eaten: number;
  byType: number[];
  caughtCount: number;
  gameOver: boolean;
}

export type Rng = () => number;

/** 고정 씨앗 난수 (매 판 같은 모양으로 담기도록) */
const seeded = (n: number) => {
  const s = Math.sin(n * 91.7 + 13.3) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * 소쿠리에 같은 종류끼리 모아 담는다: 왼쪽 동그랑땡 · 가운데 명태전 · 오른쪽 산적.
 * 사람이 하나씩 올려놓은 것처럼 위치·모양이 조금씩 다르고 살짝 포개진다.
 */
function createSlots(): Slot[] {
  const slots: Slot[] = [];
  let seed = 1;
  BASKET.GROUP_X.forEach((gx, type) => {
    let placed = 0;
    while (placed < BASKET.PER_GROUP) {
      const x = gx + (seeded(seed++) * 2 - 1) * BASKET.GROUP_HALF;
      const dy = (seeded(seed++) * 2 - 1) * (BASKET.RY - 5);
      // 소쿠리 안쪽(키친타월 위)에만
      const inside = ((x - BASKET.CX) / (BASKET.RX - 7)) ** 2 + (dy / (BASKET.RY - 4)) ** 2 <= 1;
      if (!inside) continue;
      slots.push({ type, x: Math.round(x), dy: Math.round(dy), variant: Math.floor(seeded(seed++) * 6), has: true, t: 0 });
      placed++;
    }
  });
  // 뒤쪽부터 그리도록 정렬
  return slots.sort((a, b) => a.dy - b.dy);
}

export function createSim(): Sim {
  return {
    phase: 'idle',
    paused: false,
    clock: 0,
    phaseTime: 0,
    elapsed: 0,
    kid: { x: KID.START_X, moving: false, headDown: false, eat: 'idle', reach: 0, slot: -1, chew: 0, mouthType: -1, stun: 0 },
    slots: createSlots(),
    imo: { x: IMO.X },
    mom: { state: 'cook', t: 0, duration: MOM.FIRST_COOK, side: -1, target: 0, lean: 0, rise: 0, gaze: 0, fake: false, sinceFocus: 0, scold: '' },
    exposed: false,
    eaten: 0,
    byType: [0, 0, 0],
    caughtCount: 0,
    gameOver: false,
  };
}

export function startGame(sim: Sim) {
  const clock = sim.clock;
  Object.assign(sim, createSim(), { phase: 'countdown', clock });
}

export function resetToIdle(sim: Sim) {
  const clock = sim.clock;
  Object.assign(sim, createSim(), { clock });
}

export const isActivePhase = (p: Phase) => p === 'countdown' || p === 'play';
export const isFocus = (s: MomState) => s === 'focusStop' || s === 'focusSuspect' || s === 'focusRise' || s === 'focusSweep' || s === 'focusStare';
export const isMouthFull = (sim: Sim) => sim.kid.eat === 'chew' || sim.kid.eat === 'swallow';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const approach = (v: number, target: number, rate: number, dt: number) => v + (target - v) * Math.min(1, rate * dt);

export function momDifficultyAt(t: number): MomDifficulty {
  const c = MOM_CURVE;
  if (t <= c[0].t) return c[0];
  for (let i = 0; i < c.length - 1; i++) {
    const a = c[i];
    const b = c[i + 1];
    if (t <= b.t) {
      const k = (t - a.t) / (b.t - a.t);
      const out = { t } as MomDifficulty;
      for (const key of Object.keys(a) as (keyof MomDifficulty)[]) if (key !== 't') out[key] = lerp(a[key], b[key], k);
      return out;
    }
  }
  return c[c.length - 1];
}

/** 지금 엄마가 들킴 판정을 하는 중인가 */
export function isWatching(sim: Sim): boolean {
  const m = sim.mom;
  return (m.state === 'look' && m.t >= VIEW.LOOK_GRACE) || m.state === 'focusSweep' || m.state === 'focusStare';
}

/**
 * 일반 감시: 시선 방향 근처이고, 이모 몸이 가리지 않으면 보인다.
 * 엄마가 몸을 한쪽으로 기울이면 이모가 가려 주는 자리는 반대쪽으로 밀린다.
 */
export function isKidInView(sim: Sim): boolean {
  const v = viewGeometry(sim);
  if (Math.abs(sim.kid.x - v.gazeX) > VIEW.HALF) return false;
  return Math.abs(sim.kid.x - v.shieldC) > VIEW.SHIELD_HALF;
}

/** 엄마 시야 도형 (아이 줄 기준 가로 좌표). 판정과 화면 표시가 같은 값을 쓴다. */
export function viewGeometry(sim: Sim) {
  const m = sim.mom;
  const eyeX = MOM.BASE_X + m.lean;
  const gazeX = eyeX + m.gaze * VIEW.GAZE_REACH;
  const shieldC = sim.imo.x + (sim.imo.x - eyeX) * VIEW.PARALLAX;
  return { eyeX, gazeX, shieldC };
}

/** 집중 감시 중 보이는가: 훑는 동안은 시선이 지나가는 곳, 빤히 볼 땐 전부 (이모가 못 가려 줌) */
export function isKidInFocusView(sim: Sim): boolean {
  if (sim.mom.state === 'focusStare') return true;
  return Math.abs(sim.kid.x - viewGeometry(sim).gazeX) <= VIEW.HALF;
}

function setMom(sim: Sim, state: MomState, duration: number) {
  sim.mom.state = state;
  sim.mom.t = 0;
  sim.mom.duration = duration;
}

function endWatch(sim: Sim, d: MomDifficulty, rng: Rng) {
  const m = sim.mom;
  const wasFake = m.fake;
  m.fake = false;
  if (!wasFake && rng() < d.fakeChance) {
    // 다 본 척 프라이팬으로 돌아갔다가 곧 다시 돌아봄
    m.fake = true;
    setMom(sim, 'cook', lerp(FAKE.COOK_MIN, FAKE.COOK_MAX, rng()));
  } else {
    setMom(sim, 'cook', lerp(d.cookMin, d.cookMax, rng()));
  }
}

function stepMom(sim: Sim, dt: number, rng: Rng, events: SimEvent[]) {
  const m = sim.mom;
  const d = momDifficultyAt(sim.elapsed);
  m.t += dt;
  m.sinceFocus += dt;

  if (m.t >= m.duration) {
    switch (m.state) {
      case 'cook': {
        const canFocus = sim.elapsed >= FOCUS.FIRST_AFTER && !m.fake;
        if (canFocus && (m.sinceFocus >= FOCUS.MAX_GAP || rng() < d.focusChance)) {
          m.sinceFocus = 0;
          setMom(sim, 'focusStop', FOCUS.STOP);
          events.push('focus');
        } else {
          m.side = rng() < 0.5 ? -1 : 1;
          m.target = m.side * lerp(VIEW.GAZE_MIN, VIEW.GAZE_MAX, rng());
          setMom(sim, 'glance', m.fake ? FAKE.GLANCE : d.glance);
          events.push('glance');
        }
        break;
      }
      case 'glance':
        setMom(sim, 'look', m.fake ? FAKE.LOOK : lerp(d.lookMin, d.lookMax, rng()));
        events.push('look');
        break;
      case 'look':
      case 'focusStare':
        endWatch(sim, d, rng);
        break;
      case 'focusStop':
        setMom(sim, 'focusSuspect', d.focusSuspect);
        break;
      case 'focusSuspect':
        setMom(sim, 'focusRise', FOCUS.RISE);
        break;
      case 'focusRise':
        setMom(sim, 'focusSweep', FOCUS.SWEEP);
        break;
      case 'focusSweep':
        setMom(sim, 'focusStare', lerp(FOCUS.STARE_MIN, FOCUS.STARE_MAX, rng()));
        break;
      case 'angry':
        setMom(sim, 'cook', lerp(d.cookMin, d.cookMax, rng()) + MOM.AFTER_ANGRY_COOK_BONUS);
        break;
    }
  }
  stepMomPose(sim, dt);
}

/** 자세(기울기·상체·시선)를 상태 목표로 부드럽게 옮긴다. 판정도 이 값을 쓴다. */
function stepMomPose(sim: Sim, dt: number) {
  const m = sim.mom;
  let lean = 0;
  let rise = 0;
  let gaze = 0;
  switch (m.state) {
    case 'glance':
      lean = m.side * MOM_POSE.GLANCE_LEAN;
      gaze = m.target * 0.35;
      break;
    case 'look':
      lean = m.side * MOM_POSE.LOOK_LEAN;
      gaze = m.target;
      break;
    case 'focusRise':
      rise = MOM_POSE.FOCUS_RISE;
      gaze = -0.3 * Math.min(1, m.t / FOCUS.RISE);
      break;
    case 'focusSweep':
      rise = MOM_POSE.FOCUS_RISE;
      gaze = lerp(-1, 1, clamp(m.t / m.duration, 0, 1));
      lean = gaze * 5;
      break;
    case 'focusStare':
      rise = MOM_POSE.FOCUS_RISE;
      gaze = clamp((sim.kid.x - MOM.BASE_X) / VIEW.GAZE_REACH, -1, 1) * 0.6;
      break;
    case 'angry':
      rise = MOM_POSE.ANGRY_RISE;
      lean = clamp((sim.kid.x - MOM.BASE_X) / WORLD.MID, -1, 1) * 9;
      gaze = clamp((sim.kid.x - MOM.BASE_X) / VIEW.GAZE_REACH, -1, 1);
      break;
  }
  m.lean = approach(m.lean, lean, MOM_POSE.LEAN_RATE, dt);
  m.rise = approach(m.rise, rise, MOM_POSE.LEAN_RATE, dt);
  m.gaze = m.state === 'focusSweep' ? gaze : approach(m.gaze, gaze, MOM_POSE.GAZE_RATE, dt);
}

/** 먹은 자리는 일정 시간 뒤 조용히 다시 채워진다 (캐릭터 동작 없이 내부 로직으로만) */
function stepBasket(sim: Sim, dt: number) {
  sim.slots.forEach((s) => {
    if (s.has) return;
    s.t += dt;
    if (s.t >= BASKET.REFILL_TIME) {
      s.has = true;
      s.t = 0;
    }
  });
}

/** 손이 닿는 가장 가까운 전 */
export function nearestSlot(sim: Sim, x: number): number {
  let best = -1;
  let bestD = KID.REACH_RANGE + 1e-6;
  sim.slots.forEach((s, i) => {
    const d = Math.abs(s.x - x);
    if (s.has && d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

function stepKid(sim: Sim, dt: number, input: FrameInput, events: SimEvent[]) {
  const k = sim.kid;
  if (k.stun > 0) k.stun = Math.max(0, k.stun - dt);
  const canAct = k.stun === 0;

  const prevX = k.x;
  const dir = canAct ? Math.sign(input.dir) : 0;
  k.x = clamp(k.x + dir * KID.SPEED * dt, KID.MIN_X, KID.MAX_X);
  k.moving = Math.abs(k.x - prevX) > 1e-6;
  k.headDown = canAct && input.eat;

  switch (k.eat) {
    case 'idle':
      if (k.headDown) {
        k.eat = 'reach';
        k.reach = 0;
        k.slot = nearestSlot(sim, k.x);
      }
      break;
    case 'reach':
      if (!k.headDown) {
        // 버튼을 떼면 집으려던 손을 거둔다 (전은 그대로)
        k.eat = 'idle';
        k.reach = 0;
        k.slot = -1;
        break;
      }
      if (k.moving) {
        k.reach = 0;
        k.slot = nearestSlot(sim, k.x);
        break;
      }
      k.reach += dt / KID.REACH_TIME;
      if (k.reach >= 1) {
        const s = sim.slots[k.slot];
        if (s && s.has) {
          s.has = false;
          s.t = 0;
          k.mouthType = s.type;
          k.eat = 'chew';
          k.chew = 0;
          k.reach = 0;
          events.push('grab');
        } else {
          k.reach = 0;
          k.slot = nearestSlot(sim, k.x);
        }
      }
      break;
    case 'chew':
      // 입에 들어간 전은 버튼을 떼도 다 씹어야 한다
      k.chew += dt;
      if (k.chew >= KID.CHEW_TIME) {
        k.eat = 'swallow';
        k.chew = 0;
      }
      break;
    case 'swallow':
      k.chew += dt;
      if (k.chew >= KID.SWALLOW_TIME) {
        k.eat = 'idle';
        k.chew = 0;
        sim.eaten += 1;
        sim.byType[k.mouthType] += 1;
        k.mouthType = -1;
        events.push('swallow');
      }
      break;
  }
}

/** 들킴 판정. 한 번 들키면 엄마가 화난 상태가 되어 중복 판정되지 않는다. */
function checkCaught(sim: Sim, events: SimEvent[]) {
  const k = sim.kid;
  sim.exposed = false;
  if (!isWatching(sim) || k.stun > 0) return;
  const focus = sim.mom.state !== 'look';
  const seen = focus ? isKidInFocusView(sim) : isKidInView(sim);
  if (!seen) return;
  sim.exposed = true;
  const bad = k.headDown || isMouthFull(sim) || (focus && k.moving);
  if (!bad) return;

  sim.caughtCount += 1;
  k.stun = KID.STUN;
  k.eat = 'idle';
  k.reach = 0;
  k.slot = -1;
  k.chew = 0;
  k.mouthType = -1;
  k.headDown = false;
  sim.exposed = false;
  sim.mom.scold = MOM.SCOLDS[(sim.caughtCount - 1) % MOM.SCOLDS.length];
  sim.mom.fake = false;
  setMom(sim, 'angry', MOM.ANGRY_TIME);
  events.push('caught');
  if (sim.caughtCount >= GAME.MAX_WARNINGS) sim.gameOver = true;
}

export function stepSim(sim: Sim, rawDt: number, input: FrameInput, rng: Rng = Math.random): SimEvent[] {
  const events: SimEvent[] = [];
  if (sim.paused) return events;
  const dt = Math.max(0, Math.min(MAX_FRAME_DT, rawDt));
  sim.clock += dt;
  sim.phaseTime += dt;

  switch (sim.phase) {
    case 'idle':
    case 'result':
      sim.mom.t = 0;
      break;
    case 'countdown': {
      const tick = COUNTDOWN_DURATION / 3;
      if (Math.floor((sim.phaseTime - dt) / tick) !== Math.floor(sim.phaseTime / tick) && sim.phaseTime < COUNTDOWN_DURATION) events.push('countdownTick');
      if (sim.phaseTime >= COUNTDOWN_DURATION) {
        sim.phase = 'play';
        sim.phaseTime = 0;
        events.push('start');
      }
      break;
    }
    case 'play': {
      sim.elapsed = Math.min(GAME.DURATION, sim.elapsed + dt);
      stepMom(sim, dt, rng, events);
      stepBasket(sim, dt);
      stepKid(sim, dt, input, events);
      checkCaught(sim, events);
      if (sim.gameOver || sim.elapsed >= GAME.DURATION) {
        sim.phase = 'end';
        sim.phaseTime = 0;
        sim.exposed = false;
        sim.kid.headDown = false;
        sim.kid.moving = false;
        if (sim.kid.eat === 'reach') sim.kid.eat = 'idle';
        if (!sim.gameOver) setMom(sim, 'cook', 99);
        events.push('end');
      }
      break;
    }
    case 'end':
      sim.mom.t += dt;
      stepMomPose(sim, dt);
      if (sim.phaseTime >= GAME.END_ANIM) {
        sim.phase = 'result';
        sim.phaseTime = 0;
        events.push('result');
      }
      break;
  }
  return events;
}

/** HUD용 남은 시간. 60초 판은 00:60부터 센다. */
export function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec - 1e-6));
  return `00:${String(s).padStart(2, '0')}`;
}
