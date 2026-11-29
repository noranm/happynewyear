// 게임 규칙. 화면·입력과 분리된 순수 상태 기계라 테스트로 검증할 수 있다.
//
// 핵심: 의심도 관리 + 전 종류 선택 + 먹는 타이밍
//  - 바구니의 전은 고정 위치의 개별 객체. 손 닿는 범위의 전만 먹을 수 있고, 먹으면 그 자리만 빈다.
//  - 집중 감시가 시작될 때 엄마가 한 종류를 2~4개 다시 채운다. 새로 채운 '갓 나온 전'은 점수·의심도 모두 크다.
//  - 한 종류를 너무 많이 먹어 (남은 개수 / 최대 적재량)이 30% 이하가 되면 엄마가 바로 눈치챈다 (즉시 탈락).
//  - 전을 입에 넣는 순간 그 종류의 의심도가 한 번 오른다. 입을 비우고 기다리면 초당 내려간다.
//  - 엄마는 불규칙한 간격으로 집중 감시를 한다 (의심도와 무관). 판정 중 먹고 있거나 입에 전이 있으면 +30 (1회당 한 번).
//  - 오빠가 (게임의 70%에서) 한 번 지나가며, 그때 먹고 있으면 고자질한다 (+25).
//  - 의심도 100 이상이면 즉시 게임 오버, 60초를 버티면 성공.

import {
  COUNTDOWN_DURATION,
  FOCUS,
  GAME,
  JEON_TYPES,
  KID,
  MAX_FRAME_DT,
  MOM,
  MOM_LINES,
  MOM_POSE,
  BASKET,
  FRESH,
  OPPA,
  OVEREAT,
  REFILL,
  AUDIO,
  SUSPICION,
  WORLD,
  tickInterval,
} from './constants';

export type Phase = 'idle' | 'countdown' | 'play' | 'end' | 'result';

export type MomState =
  | 'cook' // 일반 상태: 전 부치기 (먹을 수 있지만 의심도는 오른다)
  | 'react' // 오빠의 고자질에 놀람 (판정 없음)
  | 'focusStop' // 집중 감시 예고 1: 뒤집개를 멈춤
  | 'focusSuspect' // 예고 2: 수상한 표정
  | 'focusRise' // 예고 3: 상체를 듦
  | 'focusSweep' // 판정: 방을 훑어봄
  | 'focusStare' // 판정: 빤히 봄
  | 'angry'; // 집중 감시에 걸림 / 게임 오버

export type EatState = 'idle' | 'reach' | 'chew' | 'swallow';

/** 집중 감시를 피한 뒤의 시치미 모션 */
export const SMUG_POSES = ['whistle', 'lookUp', 'scratch', 'handsBack', 'toeTap'] as const;
export type SmugPose = (typeof SMUG_POSES)[number];

export type OppaPhase = 'none' | 'wait' | 'walk' | 'point' | 'done';

/** 마지막으로 의심도를 올린 원인 (실패 연출용) */
export type Cause = { kind: 'jeon'; type: number } | { kind: 'focus' } | { kind: 'oppa' } | { kind: 'overeat'; type: number } | null;

export interface FrameInput {
  /** 전 먹기 버튼을 누르고 있는가 (누르는 동안 고개를 숙임) */
  eat: boolean;
  /** -1 왼쪽, 0 정지, +1 오른쪽 (누르고 있는 동안 계속) */
  dir: number;
}

export type SimEvent =
  | 'countdownTick'
  | 'start'
  | 'clockTick'
  | 'heartbeat'
  | 'grab'
  | 'swallow'
  | 'focus'
  | 'refill'
  | 'focusClear'
  | 'whistle'
  | 'caught'
  | 'momLine'
  | 'gaugeHidden'
  | 'oppaEnter'
  | 'step'
  | 'tattle'
  | 'busted'
  | 'overeat'
  | 'cleared'
  | 'end'
  | 'result';

/** 바구니 속 전 하나 (고정 위치) */
export interface Slot {
  /** 전 종류 (JEON_TYPES 순서) */
  type: number;
  x: number;
  /** 소쿠리 중심 기준 세로 위치 (그리기용, 작을수록 뒤) */
  dy: number;
  /** 모양 변주 (뒤집기·기울기 조합, 그리기용) */
  variant: number;
  /** 아직 바구니에 있는가 (먹으면 false, 리필되면 다시 true) */
  has: boolean;
  /** 리필로 갓 나온 전 (김이 남, 점수·의심도 ×) */
  fresh: boolean;
}

export interface Sim {
  phase: Phase;
  paused: boolean;
  clock: number;
  phaseTime: number;
  elapsed: number;
  /** 초시계 째깍 / 심장 박동 타이머 */
  tickT: number;
  beatT: number;
  /** 입이 비고 먹지 않은 채 지난 시간 (의심도 감소 시작 지연용) */
  calmT: number;
  /** 마지막 리필 (연출용): 종류, 개수, 경과 */
  lastRefill: { type: number; count: number; t: number } | null;

  /** 엄마의 의심도 0~100 */
  suspicion: number;
  /** 후반부: 게이지를 숨겼는가 (내부 값은 그대로) */
  gaugeHidden: boolean;
  lastCause: Cause;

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
    /** 입에 든 전이 갓 나온 전인가 */
    mouthFresh: boolean;
    stun: number;
    /** 시치미 모션 (조작하면 즉시 해제) */
    smug: SmugPose | null;
    smugT: number;
  };
  slots: Slot[];
  mom: {
    state: MomState;
    t: number;
    duration: number;
    /** 다음 집중 감시까지 남은 시간 (엄마가 전을 부칠 때만 줄어듦) */
    nextFocusIn: number;
    /** 이번 집중 감시에서 이미 적발했는가 (+30은 1회당 한 번) */
    focusCaught: boolean;
    lean: number;
    rise: number;
    /** 현재 시선 (-1 왼쪽 끝 ~ 0 정면 ~ 1 오른쪽 끝) */
    gaze: number;
    /** 혼잣말 말풍선 */
    line: string;
    lineT: number;
    /** 마지막으로 말한 의심 단계 (0 낮음 · 1 중간 · 2 높음) 와 그 뒤 경과 */
    lineLevel: number;
    lineCooldown: number;
  };
  oppa: {
    phase: OppaPhase;
    /** 등장 예정 시각 (경과 초). 첫 놀이 프레임에 정한다 */
    at: number;
    x: number;
    /** 걷는 방향 +1 오른쪽 / -1 왼쪽 */
    dir: number;
    t: number;
    stepT: number;
    tattled: boolean;
  };
  eaten: number;
  byType: number[];
  score: number;
  /** 의심도 100으로 끝남 */
  gameOver: boolean;
  /** 60초를 버텨 성공 */
  cleared: boolean;
}

export type Rng = () => number;

/** 고정 씨앗 난수 (매 판 같은 모양으로 담기도록) */
const seeded = (n: number) => {
  const s = Math.sin(n * 91.7 + 13.3) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * 소쿠리에 같은 종류끼리 모아 담는다 (왼쪽 → 오른쪽으로 종류별 무더기).
 * 사람이 하나씩 올려놓은 것처럼 위치·모양이 조금씩 다르고 살짝 포개진다.
 */
function createSlots(): Slot[] {
  const slots: Slot[] = [];
  let seed = 1;
  BASKET.GROUP_X.forEach((gx, type) => {
    let placed = 0;
    let tries = 0;
    // 종류마다 최대 적재량만큼 자리를 만들고, 시작 개수만 채워 둔다
    while (placed < BASKET.MAX_PER_TYPE && tries++ < 800) {
      const x = gx + (seeded(seed++) * 2 - 1) * BASKET.GROUP_HALF;
      const dy = (seeded(seed++) * 2 - 1) * (BASKET.RY - 5);
      const inside = ((x - BASKET.CX) / (BASKET.RX - 6)) ** 2 + (dy / (BASKET.RY - 4)) ** 2 <= 1;
      if (!inside) continue;
      slots.push({ type, x: Math.round(x), dy: Math.round(dy), variant: Math.floor(seeded(seed++) * 6), has: placed < BASKET.START_PER_TYPE, fresh: false });
      placed++;
    }
  });
  return slots.sort((a, b) => a.dy - b.dy);
}

export function createSim(): Sim {
  return {
    phase: 'idle',
    paused: false,
    clock: 0,
    phaseTime: 0,
    elapsed: 0,
    tickT: 0,
    beatT: 0,
    calmT: 0,
    lastRefill: null,
    suspicion: 0,
    gaugeHidden: false,
    lastCause: null,
    kid: { x: KID.START_X, moving: false, headDown: false, eat: 'idle', reach: 0, slot: -1, chew: 0, mouthType: -1, mouthFresh: false, stun: 0, smug: null, smugT: 0 },
    slots: createSlots(),
    mom: { state: 'cook', t: 0, duration: 999, nextFocusIn: -1, focusCaught: false, lean: 0, rise: 0, gaze: 0, line: '', lineT: 0, lineLevel: 0, lineCooldown: 0 },
    oppa: { phase: 'wait', at: -1, x: -20, dir: 1, t: 0, stepT: 0, tattled: false },
    eaten: 0,
    byType: JEON_TYPES.map(() => 0),
    score: 0,
    gameOver: false,
    cleared: false,
  };
}

/** 새 판 시작: 의심도·감시·입 안·점수·타이머·돌발 이벤트 등 모든 상태를 초기화 */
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
/** 먹고 있는 중 (고개 숙여 집는 중이거나 입에 전이 있음) */
export const isEating = (sim: Sim) => sim.kid.headDown || isMouthFull(sim);
export const remainingCount = (sim: Sim) => sim.slots.filter((s) => s.has).length;
/** 한 종류의 남은 개수 */
export const remainingOf = (sim: Sim, type: number) => sim.slots.filter((s) => s.type === type && s.has).length;
/** 한 종류의 잔여 비율 (남은 개수 / 최대 적재량) */
export const remainRatio = (sim: Sim, type: number) => remainingOf(sim, type) / BASKET.MAX_PER_TYPE;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const approach = (v: number, target: number, rate: number, dt: number) => v + (target - v) * Math.min(1, rate * dt);

/** 엄마가 지금 집중 감시 판정을 하는 중인가 (예고 단계는 제외) */
export function isWatching(sim: Sim): boolean {
  return sim.mom.state === 'focusSweep' || sim.mom.state === 'focusStare';
}

/** 다음 집중 감시까지의 간격: 시간이 갈수록 완만하게 짧아진다 */
export function focusGap(elapsed: number, rng: Rng): number {
  const k = clamp(elapsed / GAME.DURATION, 0, 1);
  const lo = lerp(FOCUS.GAP_EARLY[0], FOCUS.GAP_LATE[0], k);
  const hi = lerp(FOCUS.GAP_EARLY[1], FOCUS.GAP_LATE[1], k);
  return lerp(lo, hi, rng());
}

/** 의심도 단계: 0 낮음 · 1 중간 · 2 높음 */
export const suspicionLevel = (v: number) => (v >= MOM_LINES.HIGH ? 2 : v >= MOM_LINES.MID ? 1 : 0);

/** 즉시 게임 오버: 엄마가 화내며 원인에 맞는 대사 */
function bust(sim: Sim, cause: Cause, line: string, events: SimEvent[]) {
  if (sim.gameOver) return;
  sim.gameOver = true;
  sim.lastCause = cause;
  sim.mom.line = line;
  sim.mom.lineT = 99;
  setMom(sim, 'angry', 99);
  events.push('busted');
}

/** 의심도를 올린다. 100 이상이면 그 자리에서 게임 오버 */
function addSuspicion(sim: Sim, amount: number, cause: Cause, events: SimEvent[]) {
  sim.suspicion = clamp(sim.suspicion + amount, 0, SUSPICION.MAX);
  sim.lastCause = cause;
  if (sim.suspicion >= SUSPICION.MAX) bust(sim, cause, MOM_LINES.BUSTED_LINE, events);
}

/**
 * 집중 감시와 함께 일어나는 리필: 가득 차지 않은 종류 중 하나를 골라 2~4개 (최대 적재량까지).
 * 모두 가득이면 리필 없이 감시만 한다. 새로 채운 전은 '갓 나온 전'.
 */
export function refillOnFocus(sim: Sim, rng: Rng, events: SimEvent[]) {
  const types = BASKET.GROUP_X.map((_, t) => t).filter((t) => remainingOf(sim, t) < BASKET.MAX_PER_TYPE);
  if (types.length === 0) return;
  const type = types[Math.min(types.length - 1, Math.floor(rng() * types.length))];
  const want = REFILL.MIN + Math.min(REFILL.MAX - REFILL.MIN, Math.floor(rng() * (REFILL.MAX - REFILL.MIN + 1)));
  const empty = sim.slots.filter((s) => s.type === type && !s.has);
  // 빈 자리를 무작위 순서로 채운다
  for (let i = empty.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [empty[i], empty[j]] = [empty[j], empty[i]];
  }
  const n = Math.min(want, empty.length);
  for (let i = 0; i < n; i++) {
    empty[i].has = true;
    empty[i].fresh = true;
  }
  sim.lastRefill = { type, count: n, t: 0 };
  events.push('refill');
}

function setMom(sim: Sim, state: MomState, duration: number) {
  sim.mom.state = state;
  sim.mom.t = 0;
  sim.mom.duration = duration;
}

function startFocus(sim: Sim, rng: Rng, events: SimEvent[]) {
  sim.mom.focusCaught = false;
  sim.beatT = AUDIO.HEARTBEAT_EVERY;
  setMom(sim, 'focusStop', FOCUS.STOP);
  events.push('focus');
  refillOnFocus(sim, rng, events);
}

/** 집중 감시가 적발 없이 끝남 → 성공 연출 (1회당 한 번). 의심도는 초기화하지 않는다 */
function endFocus(sim: Sim, rng: Rng, events: SimEvent[]) {
  const k = sim.kid;
  if (!sim.mom.focusCaught && k.stun === 0 && !isEating(sim)) {
    k.smug = SMUG_POSES[Math.min(SMUG_POSES.length - 1, Math.floor(rng() * SMUG_POSES.length))];
    k.smugT = 0;
    events.push('focusClear');
    if (k.smug === 'whistle') events.push('whistle');
  }
  setMom(sim, 'cook', 999);
  sim.mom.nextFocusIn = focusGap(sim.elapsed, rng);
}

function stepMom(sim: Sim, dt: number, rng: Rng, events: SimEvent[]) {
  const m = sim.mom;
  m.t += dt;
  if (m.nextFocusIn < 0) m.nextFocusIn = lerp(FOCUS.FIRST[0], FOCUS.FIRST[1], rng());

  if (m.state === 'cook') {
    // 다음 집중 감시까지 카운트다운 (오빠가 지나가는 동안은 멈춤 → 겹치지 않음)
    if (sim.oppa.phase !== 'walk' && sim.oppa.phase !== 'point') m.nextFocusIn -= dt;
    if (m.nextFocusIn <= 0) startFocus(sim, rng, events);
  } else if (m.t >= m.duration) {
    switch (m.state) {
      case 'react':
      case 'angry':
        setMom(sim, 'cook', 999);
        if (m.nextFocusIn < 1.5) m.nextFocusIn = 1.5;
        break;
      case 'focusStop':
        setMom(sim, 'focusSuspect', FOCUS.SUSPECT);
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
      case 'focusStare':
        endFocus(sim, rng, events);
        break;
    }
  }
  stepMomLine(sim, dt, events);
  stepMomPose(sim, dt);
}

/**
 * 의심도에 따른 혼잣말 힌트: 단계가 올라가는 순간, 또는 같은 단계에 오래 머물 때 쿨다운마다 한 번.
 * 집중 감시 중에는 말하지 않는다.
 */
function stepMomLine(sim: Sim, dt: number, events: SimEvent[]) {
  const m = sim.mom;
  if (m.lineT > 0) {
    m.lineT -= dt;
    if (m.lineT <= 0) m.line = '';
  }
  m.lineCooldown = Math.max(0, m.lineCooldown - dt);
  const level = suspicionLevel(sim.suspicion);
  if (m.state !== 'cook' || sim.gameOver) {
    m.lineLevel = Math.min(m.lineLevel, level);
    return;
  }
  const rising = level > m.lineLevel;
  if (level > 0 && (rising || m.lineCooldown === 0) && m.lineT <= 0) {
    m.line = level === 2 ? MOM_LINES.HIGH_LINE : MOM_LINES.MID_LINE;
    m.lineT = MOM_LINES.SHOW_TIME;
    m.lineCooldown = MOM_LINES.COOLDOWN;
    events.push('momLine');
  }
  m.lineLevel = level;
}

/** 자세(상체·시선)를 상태 목표로 부드럽게 옮긴다 */
function stepMomPose(sim: Sim, dt: number) {
  const m = sim.mom;
  let lean = 0;
  let rise = 0;
  let gaze = 0;
  const toKid = clamp((sim.kid.x - MOM.BASE_X) / 52, -1, 1);
  switch (m.state) {
    case 'react':
      rise = MOM_POSE.REACT_RISE;
      gaze = toKid * 0.6;
      lean = toKid * 4;
      break;
    case 'focusRise':
      rise = MOM_POSE.FOCUS_RISE;
      gaze = -0.4 * Math.min(1, m.t / FOCUS.RISE);
      break;
    case 'focusSweep':
      rise = MOM_POSE.FOCUS_RISE;
      gaze = lerp(-1, 1, clamp(m.t / m.duration, 0, 1));
      lean = gaze * 4;
      break;
    case 'focusStare':
      rise = MOM_POSE.FOCUS_RISE;
      gaze = toKid * 0.6;
      break;
    case 'angry':
      rise = MOM_POSE.ANGRY_RISE;
      lean = toKid * 6;
      gaze = toKid;
      break;
  }
  m.lean = approach(m.lean, lean, MOM_POSE.LEAN_RATE, dt);
  m.rise = approach(m.rise, rise, MOM_POSE.LEAN_RATE, dt);
  m.gaze = m.state === 'focusSweep' ? gaze : approach(m.gaze, gaze, MOM_POSE.GAZE_RATE, dt);
}

// ───────── 오빠의 고자질 (게임당 최대 1회, 70%) ─────────

function stepOppa(sim: Sim, dt: number, rng: Rng, events: SimEvent[]) {
  const o = sim.oppa;
  const m = sim.mom;
  if (o.phase === 'wait' && o.at < 0) {
    if (rng() < OPPA.CHANCE) o.at = lerp(OPPA.AT_MIN, OPPA.AT_MAX, rng()) * GAME.DURATION;
    else o.phase = 'none';
  }
  if (o.phase === 'none' || o.phase === 'done') return;
  if (o.phase === 'wait') {
    // 엄마가 전만 부치고 있고, 다음 집중 감시까지 충분히 남았을 때만 (감시와 겹치지 않게)
    if (sim.elapsed >= o.at && m.state === 'cook' && m.nextFocusIn >= OPPA.CLEAR_OF_FOCUS) {
      o.dir = rng() < 0.5 ? 1 : -1;
      o.x = o.dir > 0 ? -14 : WORLD.WIDTH + 14;
      o.t = 0;
      o.stepT = 0;
      o.phase = 'walk';
      events.push('oppaEnter');
    }
    return;
  }
  o.t += dt;
  if (o.phase === 'walk') {
    o.x += o.dir * ((WORLD.WIDTH + 28) / OPPA.WALK_TIME) * dt;
    o.stepT += dt;
    if (o.stepT >= OPPA.STEP_EVERY) {
      o.stepT -= OPPA.STEP_EVERY;
      events.push('step');
    }
    const onScreen = o.x > 4 && o.x < WORLD.WIDTH - 4;
    // 지나가는 동안 먹고 있거나 입에 전이 있으면 한 번 고자질
    if (onScreen && !o.tattled && isEating(sim) && sim.kid.stun === 0) {
      o.tattled = true;
      o.phase = 'point';
      o.t = 0;
      events.push('tattle');
      if (m.state === 'cook') setMom(sim, 'react', OPPA.MOM_REACT);
      addSuspicion(sim, SUSPICION.OPPA_TATTLE, { kind: 'oppa' }, events);
    }
    if ((o.dir > 0 && o.x > WORLD.WIDTH + 16) || (o.dir < 0 && o.x < -16)) o.phase = 'done';
  } else if (o.phase === 'point' && o.t >= OPPA.POINT_TIME) {
    o.phase = 'walk';
  }
}

// ───────── 아이 ─────────

/** 손이 닿는 범위(REACH_RANGE) 안에서 가장 가까운, 아직 남아 있는 전 */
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

  // 시치미 모션: 조작하면 즉시 풀리고, 조작을 막지 않는다
  if (k.smug) {
    k.smugT += dt;
    if (input.eat || input.dir !== 0 || k.smugT >= KID.SMUG_TIME) {
      k.smug = null;
      k.smugT = 0;
    }
  }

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
        if (s && s.has && Math.abs(s.x - k.x) <= KID.REACH_RANGE) {
          // 그 자리의 전만 사라지고, 그 종류의 의심도가 한 번 오른다 (갓 나온 전은 더 크게)
          s.has = false;
          k.mouthType = s.type;
          k.mouthFresh = s.fresh;
          s.fresh = false;
          k.eat = 'chew';
          k.chew = 0;
          k.reach = 0;
          events.push('grab');
          const t = JEON_TYPES[s.type];
          addSuspicion(sim, Math.round(t.suspicion * (k.mouthFresh ? FRESH.SUSPICION_MULT : 1)), { kind: 'jeon', type: s.type }, events);
          // 과다 섭취: 먹은 직후 그 종류가 너무 줄었으면 의심도와 관계없이 즉시 탈락
          if (!sim.gameOver && remainRatio(sim, s.type) <= OVEREAT.RATIO + 1e-9) {
            events.push('overeat');
            bust(sim, { kind: 'overeat', type: s.type }, t.overeatLine, events);
          }
        } else {
          // 손 닿는 곳에 전이 없다 → 다른 곳으로 옮겨야 함
          k.reach = 0;
          k.slot = nearestSlot(sim, k.x);
        }
      }
      break;
    case 'chew':
      // 입에 들어간 전은 버튼을 떼도 다 씹어야 한다 (종류마다 씹는 시간이 다름). 그동안 새 전은 못 집는다
      k.chew += dt;
      if (k.chew >= JEON_TYPES[k.mouthType].eat) {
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
        sim.score += Math.round(JEON_TYPES[k.mouthType].score * (k.mouthFresh ? FRESH.SCORE_MULT : 1));
        k.mouthType = -1;
        k.mouthFresh = false;
        events.push('swallow');
      }
      break;
  }
}

/** 입을 비우고 기다리면 (1초 뒤부터) 의심도가 내려간다. 먹는 중·입에 전이 있으면 안 내려감 */
function stepSuspicion(sim: Sim, dt: number) {
  if (!isEating(sim) && sim.kid.eat === 'idle') sim.calmT += dt;
  else sim.calmT = 0;
  if (sim.calmT > SUSPICION.DECAY_DELAY) sim.suspicion = Math.max(0, sim.suspicion - SUSPICION.DECAY_PER_SEC * dt);
}

/** 집중 감시 판정: 판정 중 먹고 있거나 입에 전이 있으면 +30 (집중 감시 1회당 최대 한 번) */
function checkFocus(sim: Sim, events: SimEvent[]) {
  const m = sim.mom;
  if (!isWatching(sim) || m.focusCaught) return;
  if (!isEating(sim)) return;
  m.focusCaught = true;
  const k = sim.kid;
  k.stun = KID.STUN;
  k.smug = null;
  events.push('caught');
  addSuspicion(sim, SUSPICION.FOCUS_CAUGHT, { kind: 'focus' }, events);
  if (!sim.gameOver) setMom(sim, 'angry', FOCUS.CAUGHT_REACT);
  // 집으려던 손은 멈추고, 이미 입에 든 전은 그대로 마저 씹는다
  if (k.eat === 'reach') {
    k.eat = 'idle';
    k.reach = 0;
    k.slot = -1;
  }
  k.headDown = false;
}

/** 초시계 째깍 (남은 시간이 줄면 빨라짐) + 집중 감시 중 심장 박동 */
function stepSounds(sim: Sim, dt: number, events: SimEvent[]) {
  sim.tickT += dt;
  const interval = tickInterval(GAME.DURATION - sim.elapsed);
  if (sim.tickT >= interval) {
    sim.tickT = Math.min(sim.tickT - interval, interval);
    events.push('clockTick');
  }
  if (isFocus(sim.mom.state)) {
    sim.beatT += dt;
    if (sim.beatT >= AUDIO.HEARTBEAT_EVERY) {
      sim.beatT -= AUDIO.HEARTBEAT_EVERY;
      events.push('heartbeat');
    }
  }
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
        sim.tickT = AUDIO.TICK.NORMAL;
        events.push('start');
      }
      break;
    }
    case 'play': {
      sim.elapsed = Math.min(GAME.DURATION, sim.elapsed + dt);
      if (sim.lastRefill) sim.lastRefill.t += dt;
      if (!sim.gaugeHidden && sim.elapsed >= SUSPICION.HIDE_AT) {
        sim.gaugeHidden = true;
        events.push('gaugeHidden');
      }
      stepSounds(sim, dt, events);
      stepOppa(sim, dt, rng, events);
      if (!sim.gameOver) stepMom(sim, dt, rng, events);
      if (!sim.gameOver) stepKid(sim, dt, input, events);
      if (!sim.gameOver) checkFocus(sim, events);
      if (!sim.gameOver) stepSuspicion(sim, dt);
      if (sim.gameOver || sim.elapsed >= GAME.DURATION) {
        // 끝나면 모든 이벤트·타이머 정지
        sim.phase = 'end';
        sim.phaseTime = 0;
        sim.cleared = !sim.gameOver;
        sim.kid.headDown = false;
        sim.kid.moving = false;
        sim.kid.smug = null;
        if (sim.kid.eat === 'reach') sim.kid.eat = 'idle';
        if (sim.cleared) {
          setMom(sim, 'cook', 99);
          events.push('cleared');
        }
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
