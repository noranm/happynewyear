import { describe, expect, it } from 'vitest';
import { ALTITUDE, COUNTDOWN_DURATION, REWARDS, STEP1, WIND } from './constants';
import { climbRateFor, createSim, startGame, stepSim, updateBar, zoneCenterNow } from './logic';
import { ghostScreenPos, presenceFor, SkyRoom } from './multiplayer';
import { comboCountAt, createCombo, pouchesForCombo, updateCombo } from './systems/combo';
import { createWindState, pickWindKind, updateWind, windEffect, windWeights } from './systems/wind';
import type { FrameInput, Sim, SimEvent } from './types';

const DT = 1 / 60;

function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const activeWind = (kind: 'tailwind' | 'strong' | 'headwind' | 'gust') => {
  const w = createWindState();
  Object.assign(w, { stage: 'active', kind, total: 4, timer: 2 });
  return windEffect(w);
};

describe('돌발 바람', () => {
  it('초반엔 일반 바람만, 시간이 지나면 종류가 늘어난다', () => {
    expect(windWeights(0).map(([k]) => k)).toEqual(['normal']);
    const late = windWeights(60).map(([k]) => k);
    expect(late).toEqual(['normal', 'tailwind', 'strong', 'headwind', 'gust']);
    expect(windWeights(90)[0][1]).toBeLessThan(windWeights(10)[0][1]);
    const rng = seeded(3);
    for (let i = 0; i < 200; i++) expect(pickWindKind(3, rng)).toBe('normal');
  });

  it('이벤트가 자주 일어난다: 첫 1분 동안 평균 4번 이상', () => {
    let total = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const w = createWindState();
      const rng = seeded(seed);
      for (let t = 0; t < 60; t += DT) if (updateWind(w, t, DT, rng).includes('windStart')) total++;
    }
    expect(total / 20).toBeGreaterThanOrEqual(4);
  });

  it('강풍·역풍은 2초 경고 후 시작되고, 이벤트는 겹치지 않는다', () => {
    const w = createWindState();
    const rng = seeded(7);
    let active = 0;
    let warningStartedAt = -1;
    const starts: Array<[number, string]> = [];
    for (let t = 0; t < 600; t += DT) {
      const evs = updateWind(w, t, DT, rng);
      if (evs.includes('windWarning')) warningStartedAt = t;
      if (evs.includes('windStart')) {
        active++;
        expect(active).toBe(1);
        starts.push([t, w.kind]);
        if (WIND.KINDS[w.kind as 'strong'].warn) expect(t - warningStartedAt).toBeGreaterThanOrEqual(WIND.WARNING_TIME - DT * 2);
      }
      if (evs.includes('windEnd')) active--;
    }
    expect(new Set(starts.map(([, k]) => k))).toEqual(new Set(['tailwind', 'strong', 'headwind', 'gust']));
    expect(starts[0][0]).toBeGreaterThanOrEqual(WIND.FIRST_EVENT_AT);
  });

  it('바람은 막대에 직접 힘을 준다: 강풍 아래위로 흔들림, 역풍 아래로, 순풍은 차분하게', () => {
    const strong = activeWind('strong');
    expect(strong.barPush).toBe(0);
    expect(strong.barJitter).toBeGreaterThan(activeWind('headwind').barJitter);
    expect(activeWind('headwind').barPush).toBeLessThan(0);
    const tail = activeWind('tailwind');
    expect(tail.barDamping).toBeGreaterThan(0);
    expect(tail.barSpeedMult).toBeLessThan(1);

    // 손을 뗀 막대: 역풍이면 더 빨리 떨어진다
    const drop = (eff: ReturnType<typeof windEffect>) => {
      const bar = { pos: 0.5, vel: 0, size: 0.2 };
      for (let i = 0; i < 30; i++) updateBar(bar, DT, { pressed: false, taps: 0 }, eff);
      return 0.5 - bar.pos;
    };
    expect(drop(activeWind('headwind'))).toBeGreaterThan(drop(windEffect(createWindState())));

    // 강풍: 흔들림 방향에 따라 막대가 위로도, 아래로도 밀린다 (눈에 띄는 크기로)
    const shaken = (noise: number) => {
      const bar = { pos: 0.4, vel: 0, size: 0.2 };
      for (let i = 0; i < 15; i++) updateBar(bar, DT, { pressed: false, taps: 0 }, strong, noise);
      return bar.pos;
    };
    expect(shaken(1) - shaken(-1)).toBeGreaterThan(0.05);

    // 순풍: 계속 눌러도 최고 속도가 낮다
    const rise = (eff: ReturnType<typeof windEffect>) => {
      const bar = { pos: 0, vel: 0, size: 0.2 };
      for (let i = 0; i < 40; i++) updateBar(bar, DT, { pressed: true, taps: 0 }, eff);
      return bar.vel;
    };
    expect(rise(tail)).toBeLessThan(rise(windEffect(createWindState())));
  });

  it('역풍: 손을 뗐을 때 평소보다 빨리 떨어지지만 지나치지 않다', () => {
    const drop = (eff: ReturnType<typeof windEffect>) => {
      const bar = { pos: 0.6, vel: 0, size: 0.2 };
      for (let i = 0; i < 30; i++) updateBar(bar, DT, { pressed: false, taps: 0 }, eff);
      return 0.6 - bar.pos;
    };
    const calm = drop(windEffect(createWindState()));
    const head = drop(activeWind('headwind'));
    expect(head).toBeGreaterThan(calm);
    expect(head).toBeLessThan(calm * 1.5);
  });

  it('돌풍은 내 막대가 아니라 초록 구간을 아래위로 흔든다', () => {
    const gust = activeWind('gust');
    expect(gust.zoneShake).toBeGreaterThan(0.05);
    expect(gust.barJitter).toBe(0);
    expect(gust.barPush).toBe(0);
    expect(activeWind('strong').zoneShake).toBe(0);

    const rng = seeded(8);
    const sim = toFlight(rng);
    sim.flightTime = 40;
    const centers: number[] = [];
    for (let t = 0; t < 2; t += DT) {
      Object.assign(sim.windEvent, { stage: 'active', kind: 'gust', total: 10, timer: 5, nextIn: 99 });
      Object.assign(sim.zone, { center: 0.5, goal: 0.5, vel: 0, retargetIn: 99 });
      sim.balance = 1;
      stepSim(sim, DT, { pressed: false, taps: 0 }, rng);
      centers.push(zoneCenterNow(sim.zone));
    }
    expect(Math.max(...centers) - Math.min(...centers)).toBeGreaterThan(0.1);
  });

  it('효과는 서서히 켜지고 꺼진다', () => {
    const w = createWindState();
    Object.assign(w, { stage: 'active', kind: 'strong', total: 4, timer: 4 });
    expect(windEffect(w).barJitter).toBeCloseTo(0);
    w.timer = 2;
    expect(windEffect(w).barJitter).toBeGreaterThan(3);
    w.timer = 0.05;
    expect(windEffect(w).barJitter).toBeLessThan(0.5);
  });
});

describe('PERFECT · 콤보', () => {
  it('3초 GOOD, 5초 PERFECT, 10초 PERFECT COMBO, 이후 5초마다 +1, 콤보마다 복주머니', () => {
    const c = createCombo();
    const events: SimEvent[] = [];
    let pouches = 0;
    for (let t = 0; t < 21; t += DT) {
      const r = updateCombo(c, 1, DT);
      events.push(...r.events);
      pouches += r.pouches;
    }
    expect(events.filter((e) => e === 'good')).toHaveLength(1);
    expect(events.filter((e) => e === 'perfect')).toHaveLength(1);
    expect(events.filter((e) => e === 'combo')).toHaveLength(3);
    expect(pouches).toBe(3 * REWARDS.POUCH_PER_COMBO);
    expect(c.pouches).toBe(pouches);
    expect(comboCountAt(14.9)).toBe(1);
    expect(pouchesForCombo(REWARDS.BIG_COMBO_AT)).toBe(REWARDS.POUCH_PER_BIG_COMBO);
  });

  it('구간을 벗어나면 연속 기록과 콤보가 초기화되고, 최대 콤보·복주머니는 남는다', () => {
    const c = createCombo();
    for (let t = 0; t < 11; t += DT) updateCombo(c, 1, DT);
    const r = updateCombo(c, 0, DT);
    expect(r.events).toContain('comboBreak');
    expect(c.streak).toBe(0);
    expect(c.combo).toBe(0);
    expect(c.maxCombo).toBe(1);
    expect(c.pouches).toBe(1);
  });
});

function toFlight(rng: () => number): Sim {
  const sim = createSim();
  startGame(sim);
  for (let t = 0; t < COUNTDOWN_DURATION + DT; t += DT) stepSim(sim, DT, { pressed: false, taps: 0 }, rng);
  // STEP 1을 바로 통과: 마지막 한 번을 칸 안에서 맞힌다
  sim.timing.hits = STEP1.TARGET_HITS - 1;
  sim.timing.cursor = sim.timing.zoneCenter;
  stepSim(sim, DT, { pressed: true, taps: 1 }, rng);
  for (let t = 0; t < STEP1.LAUNCH_ANIM + DT; t += DT) stepSim(sim, DT, { pressed: false, taps: 0 }, rng);
  expect(sim.phase).toBe('step2');
  return sim;
}

const follower = (s: Sim): FrameInput => {
  const barCenter = s.bar.pos + s.bar.size / 2;
  const lookahead = zoneCenterNow(s.zone) + s.zone.vel * 0.25 - s.bar.vel * 0.3;
  return { pressed: barCenter < lookahead, taps: 0 };
};

describe('고도: 잘하면 오르고 못하면 떨어진다', () => {
  it('구간에 맞추면 오르고, 놓치면 오를 때보다 빨리 떨어진다', () => {
    expect(climbRateFor(1)).toBeGreaterThan(0);
    expect(climbRateFor(0)).toBeLessThan(0);
    expect(-climbRateFor(0)).toBeGreaterThan(climbRateFor(1) * 2);
  });

  it('잘 따라가면 하늘 높이 올라가고, 손을 놓으면 다시 내려온다', () => {
    const rng = seeded(5);
    const sim = toFlight(rng);
    for (let t = 0; t < 60; t += DT) stepSim(sim, DT, follower(sim), rng);
    const high = sim.altitude;
    expect(high).toBeGreaterThan(0.8);
    // 3초 동안 바닥에 막대를 두면 (구간을 놓침) 고도가 떨어진다
    sim.balance = 1;
    for (let t = 0; t < 3; t += DT) stepSim(sim, DT, { pressed: false, taps: 0 }, rng);
    expect(sim.altitude).toBeLessThan(high);
  });

  it('추락하면 고도가 0으로 떨어진다', () => {
    const rng = seeded(9);
    const sim = toFlight(rng);
    sim.altitude = 2;
    sim.balance = 0.0001;
    sim.flightTime = 30;
    // 막대를 구간에서 멀리 떨어뜨려 바로 추락하게
    sim.bar.pos = 0;
    Object.assign(sim.zone, { center: 0.85, goal: 0.85, vel: 0, retargetIn: 99 });
    for (let t = 0; t < 3; t += DT) stepSim(sim, DT, { pressed: false, taps: 0 }, rng);
    expect(sim.phase).toBe('result');
    expect(sim.altitude).toBe(0);
    expect(ALTITUDE.CRASH_FALL_PER_SEC).toBeGreaterThan(0);
  });
});

describe('강풍 때 연 움직임', () => {
  it('강풍이 불면 연이 잔잔할 때보다 훨씬 크게 휩쓸리고 기운다', () => {
    const range = (kind: 'normal' | 'strong') => {
      const rng = seeded(4);
      const sim = toFlight(rng);
      sim.flightTime = 30;
      const xs: number[] = [];
      const rots: number[] = [];
      for (let t = 0; t < 3; t += DT) {
        // 바람 상태 고정 (자동 전환 없이 비교)
        Object.assign(sim.windEvent, kind === 'strong' ? { stage: 'active', kind, total: 10, timer: 5, nextIn: 99 } : { stage: 'calm', kind, nextIn: 99 });
        sim.balance = 1;
        stepSim(sim, DT, follower(sim), rng);
        xs.push(sim.kite.x);
        rots.push(sim.kite.rot);
      }
      const span = (a: number[]) => Math.max(...a) - Math.min(...a);
      return { x: span(xs), rot: span(rots) };
    };
    const calm = range('normal');
    const storm = range('strong');
    expect(storm.x).toBeGreaterThan(calm.x * 3);
    expect(storm.x).toBeGreaterThan(0.12);
    expect(storm.rot).toBeGreaterThan(calm.rot * 2);
  });
});

describe('PERFECT 부스트', () => {
  it('PERFECT가 뜨면 연이 약 5m 위로 쑥 오르고, 최고 높이에도 반영된다', () => {
    const rng = seeded(6);
    const sim = toFlight(rng);
    // 구간 한가운데 고정 → 오르는 속도는 일정, 5초째 PERFECT
    const hold = () => {
      Object.assign(sim.zone, { center: 0.5, goal: 0.5, vel: 0, retargetIn: 99 });
      sim.bar.pos = 0.5 - sim.bar.size / 2;
      sim.bar.vel = 0;
      sim.windEvent.nextIn = 99;
    };
    const altAt: number[] = [];
    let perfectAt = -1;
    for (let i = 0; i < 7 * 60; i++) {
      hold();
      const evs = stepSim(sim, DT, { pressed: false, taps: 0 }, rng);
      if (evs.includes('perfect')) perfectAt = i;
      altAt.push(sim.altitude);
    }
    expect(perfectAt).toBeGreaterThan(0);
    // PERFECT 전 0.5초와 후 0.5초의 상승량 차이 ≈ 부스트
    const before = altAt[perfectAt] - altAt[perfectAt - 30];
    const after = altAt[perfectAt + 30] - altAt[perfectAt];
    expect((after - before) * 100).toBeGreaterThan(4.5);
    expect((after - before) * 100).toBeLessThan(5.5);
    expect(sim.boost).toBeCloseTo(0);
  });
});

describe('통합', () => {
  it('바람·콤보가 있어도 잘 따라가면 오래 버틸 수 있고, 재시작하면 모두 초기화된다', () => {
    const rng = seeded(5);
    const sim = toFlight(rng);
    const seen = new Set<SimEvent>();
    for (let t = 0; t < 90; t += DT) stepSim(sim, DT, follower(sim), rng).forEach((e) => seen.add(e));
    expect(sim.phase).toBe('step2');
    expect(seen.has('windStart')).toBe(true);
    expect(seen.has('perfect')).toBe(true);
    expect(sim.combo.pouches).toBeGreaterThan(0);

    startGame(sim);
    expect(sim.combo.maxCombo).toBe(0);
    expect(sim.combo.pouches).toBe(0);
    expect(sim.altitude).toBe(0);
    expect(sim.windEvent.stage).toBe('calm');
  });
});

describe('함께 날리기', () => {
  it('날고 있을 때만 내 연 상태를 보낸다', () => {
    const k = { x: 0.42, y: 0.3, rot: 0.1 };
    expect(presenceFor('idle', k, 0, 0)).toBeNull();
    expect(presenceFor('step1', k, 0, 0)).toBeNull();
    expect(presenceFor('step2', k, 1.23456, 42.37)).toEqual({ ph: 'f', x: 0.42, y: 0.3, r: 0.1, a: 1.235, t: 42.3 });
    expect(presenceFor('crash', k, 0, 10)?.ph).toBe('c');
  });

  it('room이 없으면 혼자 모드 (오류 없음, 다른 연 없음)', async () => {
    const room = new SkyRoom();
    await room.connect();
    expect(room.others()).toEqual([]);
    expect(() => room.publish(null)).not.toThrow();
    room.dispose();
  });

  it('더 높이 나는 사람은 위에, 고도 차가 크면 화면 끝에 붙는다', () => {
    const g = (a: number) => ({ peer: 'p', slot: 0, name: '친구', kite: { ph: 'f' as const, x: 0.42, y: 0.3, r: 0, a, t: 10 } });
    expect(ghostScreenPos(g(1), 1).y).toBeCloseTo(0.3);
    expect(ghostScreenPos(g(1.5), 1).y).toBeLessThan(0.3);
    expect(ghostScreenPos(g(5), 1).edge).toBe('top');
    expect(ghostScreenPos(g(0), 3).edge).toBe('bottom');
  });
});
