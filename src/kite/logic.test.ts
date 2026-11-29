import { describe, expect, it } from 'vitest';
import { COUNTDOWN_DURATION, STEP1, STEP2 } from './constants';
import { balanceRate, computeOverlap, createSim, difficultyAt, heightMeters, startGame, stepSim, updateBar } from './logic';
import type { FrameInput, Sim, SimEvent } from './types';

const DT = 1 / 60;
const idleInput: FrameInput = { pressed: false, taps: 0 };

/** 시드 고정 난수 */
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function run(sim: Sim, seconds: number, input: (s: Sim) => FrameInput = () => idleInput, rng = seeded()) {
  const events: SimEvent[] = [];
  for (let t = 0; t < seconds; t += DT) events.push(...stepSim(sim, DT, input(sim), rng));
  return events;
}

function toStep1(): Sim {
  const sim = createSim();
  startGame(sim);
  run(sim, COUNTDOWN_DURATION + DT);
  expect(sim.phase).toBe('step1');
  return sim;
}

/** 과녁 칸 안에 있을 때만 누르는 자동 조작 (STEP 1) */
const timingBot = (s: Sim): FrameInput => {
  const t = s.timing;
  const tap = t.cooldown <= 0 && Math.abs(t.cursor - t.zoneCenter) <= t.zoneWidth / 2 - 0.02 ? 1 : 0;
  return { pressed: tap > 0, taps: tap };
};

function toStep2(): Sim {
  const sim = toStep1();
  for (let t = 0; t < STEP1.DURATION && sim.phase === 'step1'; t += DT) stepSim(sim, DT, timingBot(sim));
  run(sim, STEP1.LAUNCH_ANIM + DT);
  expect(sim.phase).toBe('step2');
  return sim;
}

/** 목표 구간 중앙을 따라가는 간단한 자동 조작 */
const follower = (s: Sim): FrameInput => {
  const barCenter = s.bar.pos + s.bar.size / 2;
  const lookahead = s.zone.center + s.zone.vel * 0.25 - s.bar.vel * 0.3;
  return { pressed: barCenter < lookahead, taps: 0 };
};

describe('STEP 1 타이밍 막대', () => {
  it('카운트다운 중의 터치는 세지 않는다', () => {
    const sim = createSim();
    startGame(sim);
    stepSim(sim, DT, { pressed: true, taps: 5 });
    expect(sim.taps).toBe(0);
    expect(sim.timing.hits).toBe(0);
  });

  it(`표시가 칸에 들어왔을 때 ${STEP1.TARGET_HITS}번 맞히면 연이 뜨고 STEP 2로 넘어간다`, () => {
    const sim = toStep1();
    const events = run(sim, STEP1.DURATION, timingBot);
    expect(events.filter((e) => e === 'step1Hit')).toHaveLength(STEP1.TARGET_HITS);
    expect(events).not.toContain('step1Miss');
    expect(events).toContain('step1Success');
    events.push(...run(sim, STEP1.LAUNCH_ANIM + DT));
    expect(events).toContain('step2Start');
    expect(sim.phase).toBe('step2');
  });

  it('칸 밖에서 누르면 빗나가고 성공 횟수가 하나 줄어든다', () => {
    const sim = toStep1();
    sim.timing.hits = 2;
    sim.timing.cursor = sim.timing.zoneCenter > 0.5 ? 0.05 : 0.95;
    const events = stepSim(sim, DT, { pressed: true, taps: 1 });
    expect(events).toContain('step1Miss');
    expect(sim.timing.hits).toBe(1);
  });

  it('맞힐 때마다 표시가 빨라지고 칸이 좁아지며 자리를 옮긴다', () => {
    const sim = toStep1();
    const before = { ...sim.timing };
    sim.timing.cursor = sim.timing.zoneCenter;
    stepSim(sim, DT, { pressed: true, taps: 1 });
    expect(sim.timing.hits).toBe(1);
    expect(sim.timing.speed).toBeGreaterThan(before.speed);
    expect(sim.timing.zoneWidth).toBeLessThan(before.zoneWidth);
    expect(Math.abs(sim.timing.zoneCenter - sim.timing.cursor)).toBeGreaterThanOrEqual(0.2);
  });

  it('마구 누르기만 해서는 연이 뜨지 않는다', () => {
    const sim = toStep1();
    const events = run(sim, STEP1.DURATION + 0.1, () => ({ pressed: true, taps: 1 }));
    expect(events).not.toContain('step1Success');
    expect(events).toContain('step1Fail');
  });

  it('제한 시간 안에 다 못 맞히면 실패한다', () => {
    const sim = toStep1();
    sim.timing.hits = STEP1.TARGET_HITS - 1;
    const events = run(sim, STEP1.DURATION + STEP1.DROP_ANIM + 0.1);
    expect(events).toContain('step1Fail');
    expect(events).toContain('fail');
    expect(sim.phase).toBe('fail');
  });

  it('STEP 1 시간은 기록에 포함되지 않는다 (STEP 2 시작 순간 0초)', () => {
    const sim = toStep2();
    expect(sim.flightTime).toBeLessThan(DT * 2);
    expect(heightMeters(sim.maxAltitude)).toBe(0);
  });

  it('맞힐 때마다 연이 한 칸씩 오른다', () => {
    const sim = toStep1();
    const y0 = sim.kite.y;
    sim.timing.cursor = sim.timing.zoneCenter;
    stepSim(sim, DT, { pressed: true, taps: 1 });
    run(sim, 0.5);
    expect(sim.gauge).toBeCloseTo(1 / STEP1.TARGET_HITS);
    expect(sim.kite.y).toBeLessThan(y0);
  });
});

describe('STEP 2 균형 판정', () => {
  it('겹침 비율 계산', () => {
    const zone = { center: 0.5, vel: 0, size: 0.3, goal: 0.5, retargetIn: 1 };
    expect(computeOverlap({ pos: 0.4, vel: 0, size: 0.2 }, zone)).toBeCloseTo(1);
    expect(computeOverlap({ pos: 0.55, vel: 0, size: 0.2 }, zone)).toBeCloseTo(0.5);
    expect(computeOverlap({ pos: 0.0, vel: 0, size: 0.2 }, zone)).toBe(0);
  });

  it('겹치면 균형이 오르고, 벗어나면 줄어든다', () => {
    expect(balanceRate(1, 0)).toBeGreaterThan(0);
    expect(balanceRate(0.5, 0)).toBeGreaterThan(0);
    expect(balanceRate(0.05, 0)).toBeLessThan(0);
    expect(balanceRate(0, 0)).toBeLessThan(balanceRate(0.05, 0));
    expect(balanceRate(0, 0.1)).toBeLessThan(balanceRate(0, 0));
  });

  it('아무 조작도 안 하면 연이 떨어지고 기록이 확정된다', () => {
    const sim = toStep2();
    const events = run(sim, 30);
    expect(events).toContain('crash');
    expect(events).toContain('result');
    expect(sim.phase).toBe('result');
    // 기록 = 이번 판 최고 높이 (m, 정수)
    expect(Number.isInteger(sim.record)).toBe(true);
    expect(sim.record).toBe(heightMeters(sim.maxAltitude));
  });

  it('목표 구간을 잘 따라가면 60초 이상 버틸 수 있다 (불가능한 난이도가 아님)', () => {
    const sim = toStep2();
    run(sim, 75, follower, seeded(42));
    expect(sim.phase).toBe('step2');
    expect(sim.flightTime).toBeGreaterThan(74);
  });

  it('일시정지 중에는 시간이 흐르지 않는다', () => {
    const sim = toStep2();
    run(sim, 1, follower);
    const t = sim.flightTime;
    sim.paused = true;
    run(sim, 5);
    expect(sim.flightTime).toBe(t);
  });

  it('긴 프레임(탭 전환 후 복귀)도 한 번에 최대 0.05초만 진행한다', () => {
    const sim = toStep2();
    const t = sim.flightTime;
    stepSim(sim, 3, idleInput);
    expect(sim.flightTime - t).toBeLessThanOrEqual(0.05 + 1e-9);
  });
});

describe('조작 바 물리', () => {
  it('누르면 상승, 떼면 하강, 속도는 제한된다', () => {
    const bar = { pos: 0.3, vel: 0, size: 0.2 };
    for (let i = 0; i < 30; i++) updateBar(bar, DT, { pressed: true, taps: 0 });
    expect(bar.vel).toBeGreaterThan(0);
    expect(bar.pos).toBeGreaterThan(0.3);
    for (let i = 0; i < 600; i++) updateBar(bar, DT, { pressed: true, taps: 3 });
    expect(bar.vel).toBeLessThanOrEqual(STEP2.MAX_RISE_SPEED);
    expect(bar.pos).toBeLessThanOrEqual(1 - bar.size);
    for (let i = 0; i < 600; i++) updateBar(bar, DT, idleInput);
    expect(bar.pos).toBe(0);
  });

  it('프레임 속도가 달라도 결과가 거의 같다', () => {
    const a = { pos: 0.2, vel: 0, size: 0.2 };
    const b = { pos: 0.2, vel: 0, size: 0.2 };
    for (let i = 0; i < 30; i++) updateBar(a, 1 / 30, { pressed: true, taps: 0 });
    for (let i = 0; i < 144; i++) updateBar(b, 1 / 144, { pressed: true, taps: 0 });
    expect(Math.abs(a.pos - b.pos)).toBeLessThan(0.03);
  });
});

describe('난이도 증가', () => {
  it('시간이 지날수록 빨라지고 좁아진다', () => {
    const d0 = difficultyAt(0);
    const d20 = difficultyAt(20);
    const d45 = difficultyAt(45);
    const d90 = difficultyAt(90);
    expect(d20.maxSpeed).toBeGreaterThan(d0.maxSpeed);
    expect(d45.zoneSize).toBeLessThan(d20.zoneSize);
    expect(d45.retargetMax).toBeLessThan(d20.retargetMax);
    expect(d90.maxSpeed).toBeGreaterThan(d45.maxSpeed);
    expect(difficultyAt(300).maxSpeed).toBeGreaterThan(difficultyAt(150).maxSpeed);
  });

  it('구간을 놓쳤을 때 균형이 줄어드는 속도도 시간이 갈수록 빨라진다', () => {
    const drainAt = (t: number) => -balanceRate(0, difficultyAt(t).drainBonus);
    const partialAt = (t: number) => balanceRate(0.1, difficultyAt(t).drainBonus);
    expect(drainAt(30)).toBeGreaterThan(drainAt(0) * 1.4);
    expect(drainAt(90)).toBeGreaterThan(drainAt(30));
    expect(drainAt(150)).toBeGreaterThan(drainAt(0) * 2.5);
    expect(drainAt(400)).toBeGreaterThan(drainAt(150));
    expect(partialAt(90)).toBeLessThan(partialAt(0));
    // 완전히 맞춘 상태에선 여전히 회복된다
    expect(balanceRate(1, difficultyAt(150).drainBonus)).toBeGreaterThan(0);
  });

  it('구간 경계에서 값이 연속적이다', () => {
    for (const t of [15, 30, 60, 90]) {
      const before = difficultyAt(t - 0.01);
      const after = difficultyAt(t + 0.01);
      expect(Math.abs(before.maxSpeed - after.maxSpeed)).toBeLessThan(0.01);
      expect(Math.abs(before.zoneSize - after.zoneSize)).toBeLessThan(0.01);
    }
  });
});

describe('재시작', () => {
  it('재도전하면 타이머·게이지·입력 상태가 모두 초기화된다', () => {
    const sim = toStep2();
    run(sim, 30);
    expect(sim.phase).toBe('result');
    startGame(sim);
    expect(sim.phase).toBe('countdown');
    expect(sim.taps).toBe(0);
    expect(sim.gauge).toBe(0);
    expect(sim.flightTime).toBe(0);
    expect(sim.record).toBe(0);
    expect(sim.balance).toBe(STEP2.BALANCE_START);
    expect(sim.paused).toBe(false);
  });
});
