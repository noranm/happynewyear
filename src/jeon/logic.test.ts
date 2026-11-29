import { describe, expect, it } from 'vitest';
import { BASKET, COUNTDOWN_DURATION, FOCUS, FRESH, GAME, JEON_TYPES, KID, MOM_LINES, OPPA, OVEREAT, REFILL, SUSPICION, WORLD, tickInterval } from './constants';
import {
  createSim,
  focusGap,
  formatClock,
  isEating,
  isMouthFull,
  isWatching,
  refillOnFocus,
  remainingCount,
  remainingOf,
  startGame,
  stepSim,
  type FrameInput,
  type MomState,
  type Sim,
  type SimEvent,
} from './logic';
import { applyGame, createStats, titleFor } from './stats';

const DT = 1 / 60;
const idle: FrameInput = { eat: false, dir: 0 };
const hold: FrameInput = { eat: true, dir: 0 };

function seededRng(seed: number) {
  let s = seed;
  const next = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 5; i++) next(); // 작은 씨앗의 첫 값이 0 근처로 쏠리는 것을 피함
  return next;
}

function run(sim: Sim, seconds: number, input: (s: Sim) => FrameInput = () => idle, rng: () => number = () => 0.5) {
  const events: SimEvent[] = [];
  for (let t = 0; t < seconds - 1e-9; t += DT) events.push(...stepSim(sim, DT, input(sim), rng));
  return events;
}

/** 놀이 시작 (오빠 이벤트·집중 감시는 각 테스트에서 따로 다룬다) */
function toPlay(): Sim {
  const sim = createSim();
  startGame(sim);
  run(sim, COUNTDOWN_DURATION + DT);
  expect(sim.phase).toBe('play');
  sim.oppa.phase = 'none';
  sim.mom.nextFocusIn = 999;
  return sim;
}

function setMom(sim: Sim, state: MomState, extra: Partial<Sim['mom']> = {}) {
  Object.assign(sim.mom, { state, t: 0, duration: 999 }, extra);
}
/** 특정 종류 전 앞에 세운다 */
function standAt(sim: Sim, type: number) {
  const s = sim.slots.find((q) => q.type === type && q.has)!;
  sim.kid.x = s.x;
}
/** 전 하나를 집어 입에 넣기까지 */
function grabOne(sim: Sim) {
  return run(sim, KID.REACH_TIME + 2 * DT, () => hold);
}
const reachableFrom = (sim: Sim, x: number) => sim.slots.filter((s) => s.has && Math.abs(s.x - x) <= KID.REACH_RANGE).length;

describe('전 · 먹기 판정', () => {
  it('6종류 전이 같은 종류끼리 모여 바구니 전체에 퍼져 있다', () => {
    const sim = createSim();
    expect(new Set(sim.slots.map((s) => s.type)).size).toBe(JEON_TYPES.length);
    const avg = (t: number) => {
      const xs = sim.slots.filter((s) => s.type === t).map((s) => s.x);
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    };
    for (let t = 1; t < JEON_TYPES.length; t++) expect(avg(t)).toBeGreaterThan(avg(t - 1));
  });

  it('한 자리에 머물러 계속 먹으면: 손 닿는 1~2종만 먹다가 들킨다 (과다 섭취 또는 의심도 100)', () => {
    const sim = toPlay();
    sim.kid.x = WORLD.MID;
    const can = reachableFrom(sim, sim.kid.x);
    run(sim, 30, () => hold);
    expect(sim.eaten).toBeLessThan(can);
    expect(sim.byType.filter((n) => n > 0).length).toBeLessThanOrEqual(2);
    expect(sim.gameOver).toBe(true);
    expect(['overeat', 'jeon']).toContain(sim.lastCause?.kind);
  });

  it('바구니에 보이는 전 수 = 실제 남은 수, 감시가 없으면 다시 생기지 않는다', () => {
    const sim = toPlay();
    standAt(sim, 0);
    grabOne(sim);
    expect(remainingCount(sim)).toBe(sim.slots.length - 1);
    run(sim, 10);
    expect(remainingCount(sim)).toBe(sim.slots.length - 1);
  });

  it('입에 전이 있는 동안 버튼을 연타해도 새 전을 집지 않는다', () => {
    const sim = toPlay();
    standAt(sim, 3);
    grabOne(sim);
    expect(isMouthFull(sim)).toBe(true);
    const left = remainingCount(sim);
    let f = 0;
    const ev = run(sim, JEON_TYPES[3].eat * 0.9, () => ({ eat: f++ % 2 === 0, dir: 0 }));
    expect(ev.filter((e) => e === 'grab')).toHaveLength(0);
    expect(remainingCount(sim)).toBe(left);
  });

  it('종류마다 씹는 시간과 점수가 다르다 (애호박전은 빠르고 동그랑땡은 느림)', () => {
    const fast = toPlay();
    standAt(fast, 0);
    grabOne(fast);
    run(fast, JEON_TYPES[0].eat + KID.SWALLOW_TIME + 0.05);
    expect(fast.eaten).toBe(1);
    expect(fast.score).toBe(JEON_TYPES[0].score);

    const slow = toPlay();
    standAt(slow, 2);
    grabOne(slow);
    run(slow, JEON_TYPES[0].eat + KID.SWALLOW_TIME + 0.05);
    expect(slow.eaten).toBe(0); // 아직 씹는 중
    run(slow, JEON_TYPES[2].eat);
    expect(slow.eaten).toBe(1);
    expect(slow.score).toBe(JEON_TYPES[2].score);
  });
});

describe('의심도', () => {
  it('전을 먹는 순간 종류별 의심도가 한 번만 오른다', () => {
    for (let t = 0; t < JEON_TYPES.length; t++) {
      const sim = toPlay();
      standAt(sim, t);
      grabOne(sim);
      expect(sim.suspicion).toBe(JEON_TYPES[t].suspicion);
      // 씹고 삼키는 동안엔 더 오르지도, 내려가지도 않는다
      run(sim, JEON_TYPES[t].eat * 0.8);
      expect(sim.suspicion).toBe(JEON_TYPES[t].suspicion);
    }
  });

  it('입이 빈 뒤 1초가 지나야 내려가기 시작하고, 그 뒤 초당 3씩, 0 아래로는 안 내려간다', () => {
    const sim = toPlay();
    sim.suspicion = 20;
    run(sim, SUSPICION.DECAY_DELAY * 0.9);
    expect(sim.suspicion).toBe(20);
    run(sim, SUSPICION.DECAY_DELAY * 0.1 + 2);
    expect(sim.suspicion).toBeCloseTo(20 - SUSPICION.DECAY_PER_SEC * 2, 0);
    run(sim, 10);
    expect(sim.suspicion).toBe(0);
  });

  it('먹기 버튼을 누르고 있는 동안에도 내려가지 않는다', () => {
    const sim = toPlay();
    sim.kid.x = KID.MIN_X;
    sim.slots.forEach((s) => (s.has = false)); // 먹을 전이 없어도
    sim.suspicion = 30;
    run(sim, 2, () => hold);
    expect(sim.suspicion).toBe(30);
  });

  it('100 이상이 되면 남은 시간과 관계없이 즉시 게임 오버, 원인이 기록된다', () => {
    const sim = toPlay();
    sim.suspicion = 95;
    standAt(sim, 5); // 감자전 +20
    const ev = grabOne(sim);
    expect(ev).toContain('busted');
    expect(sim.gameOver).toBe(true);
    expect(sim.phase).toBe('end');
    expect(sim.lastCause).toEqual({ kind: 'jeon', type: 5 });
    expect(sim.mom.line).toBe(MOM_LINES.BUSTED_LINE);
    run(sim, GAME.END_ANIM + 0.1);
    expect(sim.phase).toBe('result');
  });

  it('30초부터 게이지를 숨기지만 값은 그대로 유지된다', () => {
    const sim = toPlay();
    sim.elapsed = SUSPICION.HIDE_AT - 0.05;
    sim.suspicion = 42;
    sim.kid.x = WORLD.MID;
    const ev = run(sim, 0.1, () => hold);
    expect(ev).toContain('gaugeHidden');
    expect(sim.gaugeHidden).toBe(true);
    expect(sim.suspicion).toBeGreaterThanOrEqual(42);
  });

  it('의심도가 오르면 엄마가 혼잣말로 힌트를 주되 너무 자주 말하지 않는다', () => {
    const sim = toPlay();
    sim.suspicion = MOM_LINES.MID + 1;
    sim.kid.x = KID.MIN_X;
    sim.slots.forEach((s) => (s.has = false));
    const ev = run(sim, MOM_LINES.COOLDOWN * 0.9, () => hold); // 먹기 버튼을 눌러 의심도 유지
    expect(ev.filter((e) => e === 'momLine')).toHaveLength(1);
    expect(sim.mom.line === MOM_LINES.MID_LINE || sim.mom.line === '').toBe(true);
    sim.suspicion = MOM_LINES.HIGH + 1;
    const ev2 = run(sim, 0.2, () => hold);
    expect(ev2.filter((e) => e === 'momLine').length).toBeLessThanOrEqual(1);
  });
});

describe('집중 감시', () => {
  function watching(sim: Sim) {
    setMom(sim, 'focusStare', { duration: 1.2, focusCaught: false });
  }

  it('예고(멈춤 → 수상한 표정 → 상체 들기) 뒤에 판정이 시작된다', () => {
    const sim = toPlay();
    sim.mom.nextFocusIn = 0.01;
    const seen: MomState[] = [];
    for (let i = 0; i < 60 * 6; i++) {
      stepSim(sim, DT, idle, () => 0.5);
      if (seen[seen.length - 1] !== sim.mom.state) seen.push(sim.mom.state);
    }
    expect(seen.slice(0, 6)).toEqual(['focusStop', 'focusSuspect', 'focusRise', 'focusSweep', 'focusStare', 'cook']);
  });

  it('판정 중 입에 전이 있으면 +30, 집중 감시 1회당 한 번만', () => {
    const sim = toPlay();
    standAt(sim, 2);
    grabOne(sim);
    const base = sim.suspicion;
    watching(sim);
    const ev = run(sim, 1.0, () => hold);
    expect(ev.filter((e) => e === 'caught')).toHaveLength(1);
    expect(sim.suspicion).toBe(base + SUSPICION.FOCUS_CAUGHT);
    expect(sim.phase).toBe('play'); // 걸렸다고 바로 끝나지 않음
  });

  it('판정 중 먹기 버튼을 누르면(먹는 중) 걸린다', () => {
    const sim = toPlay();
    watching(sim);
    expect(run(sim, DT, () => hold)).toContain('caught');
  });

  it('먹지 않고 입도 비어 있으면 성공 → 시치미 모션 + 성공 연출 (1회당 한 번), 의심도는 그대로', () => {
    const sim = toPlay();
    sim.suspicion = 50;
    watching(sim);
    const ev = run(sim, 1.5, () => idle, () => 0.1);
    expect(ev.filter((e) => e === 'focusClear')).toHaveLength(1);
    expect(sim.kid.smug).not.toBeNull();
    expect(sim.suspicion).toBeGreaterThan(40); // 초기화하지 않음 (기다린 만큼 자연 감소만)
  });

  it('시치미 중 조작하면 즉시 풀리고, 이동이 늦어지지 않는다', () => {
    const sim = toPlay();
    sim.kid.smug = 'whistle';
    const x0 = sim.kid.x;
    stepSim(sim, DT, { eat: false, dir: 1 });
    expect(sim.kid.smug).toBeNull();
    expect(sim.kid.x).toBeGreaterThan(x0);
  });

  it('집중 감시는 의심도와 상관없이 불규칙한 간격으로 일어난다', () => {
    const gaps = new Set<number>();
    for (let i = 0; i < 20; i++) gaps.add(Math.round(focusGap(10, seededRng(i + 3)) * 10));
    expect(gaps.size).toBeGreaterThan(8);
    for (const susp of [0, 90]) {
      const sim = toPlay();
      sim.mom.nextFocusIn = 2;
      sim.suspicion = susp;
      sim.kid.x = KID.MIN_X;
      const ev = run(sim, 2.2, () => idle);
      expect(ev).toContain('focus');
    }
  });

  it('한 판 동안 감시는 대응할 수 있을 만큼만 (약 5~11회) 일어난다', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const sim = createSim();
      startGame(sim);
      run(sim, COUNTDOWN_DURATION + DT);
      sim.oppa.phase = 'none';
      const ev = run(sim, GAME.DURATION, () => idle, seededRng(seed));
      const n = ev.filter((e) => e === 'focus').length;
      expect(n).toBeGreaterThanOrEqual(5);
      expect(n).toBeLessThanOrEqual(13);
    }
  });
});

describe('오빠의 고자질', () => {
  function playOppa(seed: number, input: (s: Sim) => FrameInput) {
    const sim = createSim();
    startGame(sim);
    run(sim, COUNTDOWN_DURATION + DT);
    const rng = seededRng(seed);
    const log: { e: SimEvent; mom: MomState; t: number }[] = [];
    for (let t = 0; t < GAME.DURATION + 1 && sim.phase === 'play'; t += DT) {
      const watchingBefore = sim.mom.state;
      for (const e of stepSim(sim, DT, input(sim), rng)) log.push({ e, mom: watchingBefore, t: sim.elapsed });
    }
    return { sim, log };
  }

  it('약 70%의 게임에서 최대 1회만 일어난다', () => {
    let happened = 0;
    const N = 200;
    for (let seed = 1; seed <= N; seed++) {
      const { log } = playOppa(seed * 13, () => idle);
      const n = log.filter((l) => l.e === 'oppaEnter').length;
      expect(n).toBeLessThanOrEqual(1);
      happened += n;
    }
    expect(happened / N).toBeGreaterThan(0.6);
    expect(happened / N).toBeLessThan(0.8);
  });

  it('집중 감시와 겹치지 않는다', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { sim, log } = playOppa(seed * 7, () => idle);
      const enter = log.find((l) => l.e === 'oppaEnter');
      if (!enter) continue;
      expect(enter.mom).toBe('cook');
      // 오빠가 걷는 동안 집중 감시가 시작되지 않음
      const start = enter.t;
      const focusDuring = log.filter((l) => l.e === 'focus' && l.t > start && l.t < start + OPPA.WALK_TIME + OPPA.POINT_TIME);
      expect(focusDuring).toHaveLength(0);
      expect(sim.oppa.phase === 'done' || sim.oppa.phase === 'walk' || sim.oppa.phase === 'point').toBe(true);
    }
  });

  it('먹고 있지 않으면 그냥 지나가고, 먹고 있으면 고자질해 +25 (그것만으로 탈락하지 않음)', () => {
    const quiet = toPlay();
    quiet.oppa = { phase: 'wait', at: 0, x: -20, dir: 1, t: 0, stepT: 0, tattled: false };
    quiet.mom.nextFocusIn = 99;
    const ev1 = run(quiet, OPPA.WALK_TIME + 1, () => idle);
    expect(ev1).toContain('oppaEnter');
    expect(ev1).not.toContain('tattle');
    expect(quiet.oppa.phase).toBe('done');

    const greedy = toPlay();
    greedy.oppa = { phase: 'wait', at: 0, x: -20, dir: 1, t: 0, stepT: 0, tattled: false };
    greedy.mom.nextFocusIn = 99;
    greedy.kid.x = KID.MIN_X;
    greedy.slots.forEach((s) => (s.has = false));
    const ev2 = run(greedy, OPPA.WALK_TIME + OPPA.POINT_TIME + 1, () => hold);
    expect(ev2.filter((e) => e === 'tattle')).toHaveLength(1);
    expect(greedy.suspicion).toBe(SUSPICION.OPPA_TATTLE);
    expect(greedy.gameOver).toBe(false);
    expect(greedy.lastCause).toEqual({ kind: 'oppa' });
  });
});

describe('리필 · 갓 나온 전 · 과다 섭취', () => {
  it('바구니는 종류별 최대 적재량만큼 자리가 있고, 처음엔 가득 차 있다', () => {
    const sim = createSim();
    for (let t = 0; t < JEON_TYPES.length; t++) {
      expect(sim.slots.filter((s) => s.type === t)).toHaveLength(BASKET.MAX_PER_TYPE);
      expect(remainingOf(sim, t)).toBe(BASKET.START_PER_TYPE);
    }
  });

  it('모두 가득 차 있으면 리필 없이 감시만', () => {
    const sim = toPlay();
    const ev: SimEvent[] = [];
    refillOnFocus(sim, () => 0.5, ev);
    expect(ev).not.toContain('refill');
    expect(remainingCount(sim)).toBe(sim.slots.length);
  });

  it('집중 감시가 시작되면 가득 차지 않은 한 종류를 2~4개 채운다 (최대 적재량 초과 없음)', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const sim = toPlay();
      // 동태전 5개, 꼬치전 1개를 비움
      sim.slots.filter((s) => s.type === 1).slice(0, 5).forEach((s) => (s.has = false));
      sim.slots.filter((s) => s.type === 3).slice(0, 1).forEach((s) => (s.has = false));
      sim.mom.nextFocusIn = 0.01;
      const ev = run(sim, 0.1, () => idle, seededRng(seed));
      expect(ev.filter((e) => e === 'focus')).toHaveLength(1);
      expect(ev.filter((e) => e === 'refill')).toHaveLength(1);
      const r = sim.lastRefill!;
      expect([1, 3]).toContain(r.type);
      expect(r.count).toBeGreaterThanOrEqual(1);
      expect(r.count).toBeLessThanOrEqual(REFILL.MAX);
      if (r.type === 1) expect(r.count).toBeGreaterThanOrEqual(REFILL.MIN);
      for (let t = 0; t < JEON_TYPES.length; t++) expect(remainingOf(sim, t)).toBeLessThanOrEqual(BASKET.MAX_PER_TYPE);
      expect(sim.slots.filter((s) => s.fresh)).toHaveLength(r.count);
    }
  });

  it('갓 나온 전은 점수 ×1.5, 의심도 ×1.3', () => {
    const sim = toPlay();
    sim.slots.filter((s) => s.type === 5).forEach((s) => (s.fresh = true));
    standAt(sim, 5);
    grabOne(sim);
    expect(sim.kid.mouthFresh).toBe(true);
    expect(sim.suspicion).toBe(Math.round(JEON_TYPES[5].suspicion * FRESH.SUSPICION_MULT));
    run(sim, 1);
    expect(sim.score).toBe(Math.round(JEON_TYPES[5].score * FRESH.SCORE_MULT));
  });

  it('과다 섭취: 최대 8개 중 3개 남기면 괜찮고, 2개가 되면 의심도와 관계없이 즉시 탈락 + 종류별 대사', () => {
    const sim = toPlay();
    const t = 1;
    sim.slots.filter((s) => s.type === t).slice(0, 4).forEach((s) => (s.has = false)); // 4개 남음
    standAt(sim, t);
    grabOne(sim); // 3개 남음 (37.5%) → 괜찮음
    expect(sim.gameOver).toBe(false);
    run(sim, 1.2);
    standAt(sim, t);
    const ev = grabOne(sim); // 2개 남음 (25%) → 탈락
    expect(ev).toContain('overeat');
    expect(sim.gameOver).toBe(true);
    expect(sim.suspicion).toBeLessThan(SUSPICION.MAX);
    expect(sim.lastCause).toEqual({ kind: 'overeat', type: t });
    expect(sim.mom.line).toBe(JEON_TYPES[t].overeatLine);
  });

  it('리필되면 잔여 비율이 회복되어 다시 먹을 수 있고, 최대 적재량은 늘지 않는다', () => {
    const sim = toPlay();
    const t = 2;
    sim.slots.filter((s) => s.type === t).slice(0, 5).forEach((s) => (s.has = false)); // 3개 남음
    // 이 종류만 비어 있으니 리필 대상은 반드시 이 종류
    const ev: SimEvent[] = [];
    refillOnFocus(sim, () => 0.99, ev);
    expect(remainingOf(sim, t)).toBe(3 + REFILL.MAX);
    refillOnFocus(sim, () => 0.99, ev);
    expect(remainingOf(sim, t)).toBe(BASKET.MAX_PER_TYPE);
    expect(sim.slots.filter((s) => s.type === t)).toHaveLength(BASKET.MAX_PER_TYPE);
  });
});

describe('종료 · 재시작 · 밸런스', () => {
  /** 의심도를 보며 먹는 플레이어 흉내: 감시 예고가 보이면 멈추고, 의심도가 높으면 쉰다 */
  function careful(limit: number) {
    return (s: Sim): FrameInput => {
      const m = s.mom.state;
      if (m !== 'cook') return idle;
      if (isEating(s) && s.kid.eat !== 'reach') return idle;
      if (s.suspicion > limit) return idle;
      let best = -1;
      let bestD = Infinity;
      s.slots.forEach((q, i) => {
        const d = Math.abs(q.x - s.kid.x);
        // 과다 섭취를 피해, 먹어도 30% 위로 남는 종류만
        const safe = (remainingOf(s, q.type) - 1) / BASKET.MAX_PER_TYPE > OVEREAT.RATIO;
        if (q.has && safe && d < bestD) {
          best = i;
          bestD = d;
        }
      });
      if (best < 0) return idle;
      const d = s.slots[best].x - s.kid.x;
      return Math.abs(d) > KID.REACH_RANGE - 2 ? { eat: false, dir: Math.sign(d) } : hold;
    };
  }
  function playFull(seed: number, input: (s: Sim) => FrameInput) {
    const sim = createSim();
    startGame(sim);
    run(sim, COUNTDOWN_DURATION + DT);
    run(sim, GAME.DURATION + 0.5, input, seededRng(seed));
    return sim;
  }

  it('60초를 버티면 성공, 결과에 개수·종류별·점수가 남는다', () => {
    const sim = playFull(5, careful(55));
    expect(sim.cleared).toBe(true);
    expect(sim.eaten).toBe(sim.byType.reduce((a, b) => a + b, 0));
    // 갓 나온 전을 먹으면 기본 점수보다 더 받는다
    expect(sim.score).toBeGreaterThanOrEqual(sim.byType.reduce((a, n, i) => a + n * JEON_TYPES[i].score, 0));
  });

  it('쉬지 않고 계속 먹기만 하면 의심도 100으로 실패한다', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const sim = playFull(seed, careful(999));
      expect(sim.gameOver).toBe(true);
    }
  });

  it('의심도를 관리하며 먹으면 대체로 성공하고 점수도 난다 (그래도 쉽지는 않음)', () => {
    let ok = 0;
    let score = 0;
    const N = 20;
    for (let seed = 1; seed <= N; seed++) {
      const sim = playFull(seed * 17, careful(50));
      if (sim.cleared) ok++;
      score += sim.score;
    }
    expect(ok / N).toBeGreaterThanOrEqual(0.55);
    expect(score / N).toBeGreaterThanOrEqual(250);
  });

  it('끝난 뒤에는 모든 이벤트·타이머가 멈춘다', () => {
    const sim = playFull(3, careful(55));
    run(sim, GAME.END_ANIM + 0.2);
    expect(sim.phase).toBe('result');
    const e0 = sim.elapsed;
    const ev = run(sim, 5, () => hold);
    expect(ev).toHaveLength(0);
    expect(sim.elapsed).toBe(e0);
  });

  it('재시작하면 의심도·감시·입 안·점수·타이머·돌발 이벤트가 모두 초기화된다', () => {
    const sim = toPlay();
    standAt(sim, 2);
    grabOne(sim);
    sim.suspicion = 77;
    sim.score = 120;
    sim.gaugeHidden = true;
    sim.oppa.phase = 'done';
    setMom(sim, 'focusStare', { focusCaught: true });
    startGame(sim);
    expect(sim.suspicion).toBe(0);
    expect(sim.score).toBe(0);
    expect(isMouthFull(sim)).toBe(false);
    expect(sim.gaugeHidden).toBe(false);
    expect(sim.oppa.phase).toBe('wait');
    expect(sim.oppa.at).toBe(-1);
    expect(sim.mom.state).toBe('cook');
    expect(isWatching(sim)).toBe(false);
    expect(sim.elapsed).toBe(0);
  });

  it('멈춤 중엔 시간·의심도·감시가 모두 멈춘다', () => {
    const sim = toPlay();
    sim.suspicion = 40;
    sim.paused = true;
    expect(run(sim, 5)).toHaveLength(0);
    expect(sim.suspicion).toBe(40);
    expect(sim.elapsed).toBe(0);
  });

  it('째깍 간격: 평소 1초, 마지막 10초 0.5초, 마지막 5초 0.25초', () => {
    expect(tickInterval(40)).toBe(1);
    expect(tickInterval(8)).toBe(0.5);
    expect(tickInterval(3)).toBe(0.25);
  });

  it('남은 시간 표기와 점수 칭호', () => {
    expect(formatClock(60)).toBe('00:60');
    const r = applyGame({ ...createStats(), best: 100 }, { score: 450, eaten: 14, byType: [3, 3, 2, 2, 2, 2], cleared: true, lastCause: null, suspicion: 20 });
    expect(r.next?.remaining).toBe(50);
    expect(r.isNewBest).toBe(true);
    expect(r.title).toEqual(titleFor(450));
  });
});

// 기준 시점 상수가 실제로 쓰이는지 확인용
void FOCUS;
