import { describe, expect, it } from 'vitest';
import { COUNTDOWN_DURATION, FOCUS, GAME, KID, MOM, VIEW, WORLD } from './constants';
import {
  createSim,
  formatClock,
  isKidInView,
  isMouthFull,
  momDifficultyAt,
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

function run(sim: Sim, seconds: number, input: (s: Sim) => FrameInput = () => idle, rng: () => number = () => 0.5) {
  const events: SimEvent[] = [];
  for (let t = 0; t < seconds - 1e-9; t += DT) events.push(...stepSim(sim, DT, input(sim), rng));
  return events;
}

function toPlay(): Sim {
  const sim = createSim();
  startGame(sim);
  run(sim, COUNTDOWN_DURATION + DT);
  expect(sim.phase).toBe('play');
  return sim;
}

/** 엄마를 원하는 상태로 고정 */
function setMom(sim: Sim, state: MomState, extra: Partial<Sim['mom']> = {}) {
  Object.assign(sim.mom, { state, t: 0.5, duration: 999 }, extra);
}

describe('이동', () => {
  it('버튼을 누르는 동안 계속 움직이고, 떼면 그 자리에 멈춘다 (칸 이동 아님)', () => {
    const sim = toPlay();
    setMom(sim, 'cook');
    run(sim, 0.25, () => ({ eat: false, dir: 1 }));
    const x = sim.kid.x;
    expect(x).toBeGreaterThan(KID.START_X + 10);
    expect(x).toBeLessThan(KID.START_X + 20); // 연속 이동: 중간 어디든 멈출 수 있음
    run(sim, 0.5);
    expect(sim.kid.x).toBe(x);
  });

  it('이동 범위를 넘지 않는다', () => {
    const sim = toPlay();
    setMom(sim, 'cook');
    run(sim, 5, () => ({ eat: false, dir: -1 }));
    expect(sim.kid.x).toBe(KID.MIN_X);
  });
});

describe('먹기: 집기 → 씹기 → 삼키기', () => {
  it('집으면 볼이 빵빵해지고, 버튼을 떼도 끝까지 씹고 삼켜야 +1', () => {
    const sim = toPlay();
    setMom(sim, 'cook');
    const ev = run(sim, KID.REACH_TIME + 2 * DT, () => hold);
    expect(ev).toContain('grab');
    expect(isMouthFull(sim)).toBe(true);
    expect(sim.eaten).toBe(0);
    // 손을 떼도 입안의 전은 사라지지 않는다
    run(sim, KID.CHEW_TIME * 0.5);
    expect(isMouthFull(sim)).toBe(true);
    const ev2 = run(sim, KID.CHEW_TIME + KID.SWALLOW_TIME);
    expect(ev2).toContain('swallow');
    expect(isMouthFull(sim)).toBe(false);
    expect(sim.eaten).toBe(1);
  });

  it('누르고 있으면 계속해서 먹는다', () => {
    const sim = toPlay();
    setMom(sim, 'cook');
    run(sim, 5, () => hold);
    expect(sim.eaten).toBeGreaterThanOrEqual(3);
  });

  it('집는 도중에 떼면 전은 그대로 남는다', () => {
    const sim = toPlay();
    setMom(sim, 'cook');
    run(sim, KID.REACH_TIME * 0.5, () => hold);
    run(sim, DT);
    expect(sim.kid.eat).toBe('idle');
    expect(sim.slots.every((s) => s.has)).toBe(true);
  });

  it('먹은 자리는 소쿠리에서 전이 사라지고, 먹은 종류가 기록된다', () => {
    const sim = toPlay();
    setMom(sim, 'cook');
    sim.kid.x = 30;
    run(sim, KID.REACH_TIME + KID.CHEW_TIME + KID.SWALLOW_TIME + 0.1, (s) => ((s.kid.eat === 'idle' || s.kid.eat === 'reach') && s.eaten === 0 ? hold : idle));
    const taken = sim.slots.filter((s) => !s.has);
    expect(taken).toHaveLength(1);
    expect(Math.abs(taken[0].x - 30)).toBeLessThanOrEqual(KID.REACH_RANGE);
    const expected = [0, 0, 0];
    expected[taken[0].type] = 1;
    expect(sim.byType).toEqual(expected);
  });

  it('소쿠리에는 세 가지 전이 섞여 있고, 어디서든 손이 닿는다', () => {
    const sim = createSim();
    expect(new Set(sim.slots.map((s) => s.type)).size).toBe(3);
    for (let x = KID.MIN_X; x <= KID.MAX_X; x += 1) {
      const sim2 = createSim();
      sim2.kid.x = x;
      expect(sim2.slots.some((s) => Math.abs(s.x - x) <= KID.REACH_RANGE)).toBe(true);
    }
  });
});

describe('일반 감시 (왼쪽·오른쪽)', () => {
  function lookLeft(sim: Sim) {
    setMom(sim, 'look', { side: -1, target: -0.6, gaze: -0.6, lean: -13 });
  }

  it('시야에 드러난 채 먹으면 들킨다', () => {
    const sim = toPlay();
    lookLeft(sim);
    sim.kid.x = 20;
    expect(isKidInView(sim)).toBe(true);
    const ev = run(sim, DT, () => hold);
    expect(ev).toContain('caught');
    expect(sim.caughtCount).toBe(1);
  });

  it('이모 몸 뒤에 숨으면 먹어도 들키지 않는다', () => {
    const sim = toPlay();
    lookLeft(sim);
    // 엄마가 왼쪽으로 기울면 이모가 가려 주는 자리는 오른쪽으로 밀린다
    sim.kid.x = WORLD.MID + 8;
    expect(isKidInView(sim)).toBe(false);
    const ev = run(sim, 0.3, () => hold);
    expect(ev).not.toContain('caught');
  });

  it('보이는 곳이어도 고개 들고 입이 비어 있으면 괜찮다 (움직여도 됨)', () => {
    const sim = toPlay();
    lookLeft(sim);
    sim.kid.x = 20;
    const ev = run(sim, 0.3, () => ({ eat: false, dir: 1 }));
    expect(ev).not.toContain('caught');
  });

  it('보고 있을 때 입안에 전이 남아 있으면 고개를 들어도 들킨다', () => {
    const sim = toPlay();
    lookLeft(sim);
    sim.kid.x = 20;
    sim.kid.eat = 'chew';
    sim.kid.mouthType = 0;
    const ev = run(sim, DT);
    expect(ev).toContain('caught');
  });

  it('이모는 제자리에 있다 (한 판 내내 위치가 그대로)', () => {
    let s = 5;
    const rng = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    const sim = toPlay();
    const x0 = sim.imo.x;
    run(sim, 20, () => idle, rng);
    expect(sim.imo.x).toBe(x0);
  });

  it('엄마가 한쪽으로 기울면 이모가 가려 주는 자리는 반대쪽으로 밀린다', () => {
    const sim = toPlay();
    lookLeft(sim);
    // 왼쪽을 볼 때: 이모 오른쪽 뒤는 안전, 이모 왼쪽 가장자리는 위험
    sim.kid.x = WORLD.MID + 20;
    expect(isKidInView(sim)).toBe(false);
    sim.kid.x = WORLD.MID - 16;
    expect(isKidInView(sim)).toBe(true);
  });
});

describe('집중 감시', () => {
  it('뒤집개 멈춤 → 수상한 표정 → 상체 들기 → 훑기 → 빤히 보기 순서로 진행', () => {
    const sim = toPlay();
    sim.elapsed = 10;
    sim.mom.sinceFocus = FOCUS.MAX_GAP;
    setMom(sim, 'cook', { t: 0, duration: 0.01 });
    const seen: MomState[] = [];
    for (let i = 0; i < 60 * 8; i++) {
      stepSim(sim, DT, idle, () => 0.5);
      if (seen[seen.length - 1] !== sim.mom.state) seen.push(sim.mom.state);
    }
    expect(seen.slice(0, 6)).toEqual(['focusStop', 'focusSuspect', 'focusRise', 'focusSweep', 'focusStare', 'cook']);
  });

  it('이모 뒤에 숨어 있어도 움직이면 들킨다', () => {
    const sim = toPlay();
    setMom(sim, 'focusStare');
    sim.kid.x = WORLD.MID;
    const ev = run(sim, DT, () => ({ eat: false, dir: 1 }));
    expect(ev).toContain('caught');
  });

  it('이모 뒤에 숨어 있어도 고개를 숙이면 들킨다', () => {
    const sim = toPlay();
    setMom(sim, 'focusStare');
    sim.kid.x = WORLD.MID;
    expect(run(sim, DT, () => hold)).toContain('caught');
  });

  it('훑는 동안엔 시선이 지나가는 곳만 보인다 (이모는 못 가려 줌)', () => {
    const sim = toPlay();
    // 훑기 초반: 시선이 왼쪽 끝 → 오른쪽 끝에 있는 아이는 아직 안 보임
    setMom(sim, 'focusSweep', { t: 0, duration: FOCUS.SWEEP, gaze: -1, lean: -5, rise: -9 });
    sim.kid.x = KID.MAX_X;
    expect(run(sim, DT, () => hold)).not.toContain('caught');
    // 시선이 이모 뒤(가운데)를 지나갈 땐 숨어 있어도 보인다
    const sim2 = toPlay();
    setMom(sim2, 'focusSweep', { t: FOCUS.SWEEP / 2, duration: FOCUS.SWEEP, gaze: 0, lean: 0, rise: -9 });
    sim2.kid.x = WORLD.MID;
    expect(run(sim2, DT, () => hold)).toContain('caught');
  });

  it('고개 들고 가만히, 입이 비어 있으면 무사하다', () => {
    const sim = toPlay();
    setMom(sim, 'focusStare');
    expect(run(sim, 1)).not.toContain('caught');
  });

  it('예고(멈춤·수상한 표정) 동안은 판정하지 않아 삼킬 시간이 있다', () => {
    const sim = toPlay();
    setMom(sim, 'focusSuspect');
    sim.kid.eat = 'chew';
    sim.kid.mouthType = 1;
    expect(run(sim, 0.3)).not.toContain('caught');
  });
});

describe('경고·종료', () => {
  it('3번 들키면 게임오버 → 결과', () => {
    const sim = toPlay();
    for (let i = 0; i < GAME.MAX_WARNINGS; i++) {
      setMom(sim, 'focusStare');
      sim.kid.stun = 0;
      run(sim, DT, () => hold);
    }
    expect(sim.caughtCount).toBe(3);
    expect(sim.gameOver).toBe(true);
    expect(sim.phase).toBe('end');
    run(sim, GAME.END_ANIM + 0.1);
    expect(sim.phase).toBe('result');
  });

  it('들킨 뒤 화내는 동안엔 중복으로 들키지 않는다', () => {
    const sim = toPlay();
    setMom(sim, 'focusStare');
    run(sim, MOM.ANGRY_TIME * 0.8, () => hold);
    expect(sim.caughtCount).toBe(1);
  });

  it('60초가 지나면 끝난다', () => {
    const sim = toPlay();
    const ev = run(sim, GAME.DURATION + GAME.END_ANIM + 0.1);
    expect(ev).toContain('end');
    expect(sim.phase).toBe('result');
  });

  it('재시작하면 모든 상태가 초기화된다', () => {
    const sim = toPlay();
    sim.eaten = 9;
    sim.caughtCount = 2;
    sim.kid.x = 20;
    startGame(sim);
    expect(sim.eaten).toBe(0);
    expect(sim.caughtCount).toBe(0);
    expect(sim.kid.x).toBe(KID.START_X);
  });

  it('멈춤 중엔 시간이 흐르지 않는다', () => {
    const sim = toPlay();
    sim.paused = true;
    run(sim, 5);
    expect(sim.elapsed).toBe(0);
  });

  it('후반으로 갈수록 엄마가 자주 보고, 페이크가 생긴다', () => {
    expect(momDifficultyAt(60).cookMax).toBeLessThan(momDifficultyAt(0).cookMax);
    expect(momDifficultyAt(0).fakeChance).toBe(0);
    expect(momDifficultyAt(55).fakeChance).toBeGreaterThan(0);
  });

  it('남은 시간 표기와 칭호', () => {
    expect(formatClock(60)).toBe('00:60');
    expect(formatClock(0)).toBe('00:00');
    const r = applyGame({ ...createStats(), best: 12 }, { eaten: 21, byType: [7, 7, 7], caughtCount: 2, gameOver: false });
    expect(r.isNewBest).toBe(true);
    expect(r.title).toEqual(titleFor(21));
  });
});

describe('한 판 시뮬레이션', () => {
  it('아무 생각 없이 계속 먹기만 하면 결국 3번 들킨다', () => {
    let s = 3;
    const rng = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    const sim = toPlay();
    run(sim, GAME.DURATION, () => hold, rng);
    expect(sim.gameOver).toBe(true);
  });

  it('엄마를 보고 피하는 간단한 자동 조작은 끝까지 버틴다', () => {
    let s = 11;
    const rng = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    const sim = toPlay();
    const smart = (x: Sim): FrameInput => {
      const st = x.mom.state;
      if (st === 'cook' || st === 'angry') return { eat: true, dir: 0 };
      if (st === 'glance' || st === 'look') {
        // 이모 그림자(엄마 반대쪽)로 이동, 먹지 않음
        const eyeX = MOM.BASE_X + x.mom.lean;
        const shield = x.imo.x + (x.imo.x - eyeX) * VIEW.PARALLAX;
        const d = shield - x.kid.x;
        return { eat: false, dir: Math.abs(d) > 4 ? Math.sign(d) : 0 };
      }
      return { eat: false, dir: 0 }; // 집중 감시: 가만히
    };
    run(sim, GAME.DURATION, smart, rng);
    expect(sim.caughtCount).toBeLessThan(GAME.MAX_WARNINGS);
    expect(sim.eaten).toBeGreaterThan(8);
  });
});
