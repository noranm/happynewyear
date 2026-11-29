import { describe, expect, it } from 'vitest';
import { OLD_STATS_KEY_V1, REWARDS, SETTINGS_KEY, STATS_KEY } from './constants';
import { applyGame, createStats, type GameSummary } from './stats';
import { formatMeters, loadSettings, LocalStorageStatsRepository, saveSettings } from './storage';
import { nextTitle, titleFor } from './titles';

function fakeStorage(init: Record<string, string> = {}) {
  const data = { ...init };
  return {
    data,
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

const game = (height: number, extra: Partial<GameSummary> = {}): GameSummary => ({
  launched: true,
  height,
  flightTime: 30,
  maxCombo: 0,
  bestStreak: 0,
  comboPouches: 0,
  ...extra,
});

describe('칭호 (최고 높이 기준)', () => {
  it.each([
    [0, '연과 아직 어색한 사이'],
    [9, '연과 아직 어색한 사이'],
    [10, '연날리기 새싹'],
    [29, '연날리기 새싹'],
    [30, '동네 연날리기 어린이'],
    [60, '한옥마을 연날리기 고수'],
    [120, '바람을 다스리는 자'],
    [240, '하늘의 지배자'],
    [360, '전설의 연날리기 장인'],
    [999, '전설의 연날리기 장인'],
  ])('%sm → %s', (m, name) => {
    expect(titleFor(m).name).toBe(name);
  });

  it('다음 칭호까지 남은 높이', () => {
    expect(nextTitle(95)).toEqual({ title: expect.objectContaining({ name: '바람을 다스리는 자' }), remaining: 25 });
    expect(nextTitle(400)).toBeNull();
    expect(formatMeters(132.9)).toBe('132m');
  });
});

describe('누적 기록', () => {
  it('최고 높이를 기록하고 칭호·복주머니(콤보 + 신기록 보너스)를 계산한다', () => {
    const a = applyGame(createStats(), game(72, { maxCombo: 2, bestStreak: 16, comboPouches: 3, flightTime: 40.2 }));
    expect(a.isNewBest).toBe(true);
    expect(a.height).toBe(72);
    expect(a.title.name).toBe('한옥마을 연날리기 고수');
    expect(a.isNewTitle).toBe(true);
    expect(a.pouchesEarned).toBe(3 + REWARDS.POUCH_NEW_BEST);
    expect(a.stats).toMatchObject({ bestHeight: 72, totalFlightTime: 40.2, playCount: 1, bestCombo: 2, pouches: 3 + REWARDS.POUCH_NEW_BEST });
    expect(a.stats.unlockedTitles).toEqual(['awkward', 'sprout', 'kid', 'master']);

    const b = applyGame(a.stats, game(40, { flightTime: 20 }));
    expect(b.isNewBest).toBe(false);
    expect(b.isNewTitle).toBe(false);
    expect(b.pouchesEarned).toBe(0);
    expect(b.stats.bestHeight).toBe(72);
    expect(b.stats.totalFlightTime).toBe(60.2);
    expect(b.stats.playCount).toBe(2);
  });

  it('STEP 1 실패는 플레이 횟수만 늘린다', () => {
    const r = applyGame(createStats(), { ...game(0), launched: false });
    expect(r.stats.playCount).toBe(1);
    expect(r.stats.unlockedTitles).toEqual([]);
    expect(r.pouchesEarned).toBe(0);
    expect(r.isNewBest).toBe(false);
    expect(r.stats.totalFlightTime).toBe(0);
  });
});

describe('저장소', () => {
  it('저장한 기록을 다시 불러온다 (재시작 후 유지)', () => {
    const storage = fakeStorage();
    const repo = new LocalStorageStatsRepository(storage);
    repo.save(applyGame(repo.load(), game(55)).stats);
    const again = new LocalStorageStatsRepository(storage).load();
    expect(again.bestHeight).toBe(55);
    expect(again.playCount).toBe(1);
    expect(JSON.parse(storage.data[STATS_KEY]).bestHeight).toBe(55);
  });

  it('탭 두 개가 번갈아 저장해도 기록이 누적된다', () => {
    const storage = fakeStorage();
    const tabA = new LocalStorageStatsRepository(storage);
    const tabB = new LocalStorageStatsRepository(storage);
    tabA.load();
    tabB.load();
    tabA.save(applyGame(tabA.load(), game(10)).stats);
    tabB.save(applyGame(tabB.load(), game(10)).stats);
    expect(new LocalStorageStatsRepository(storage).load().playCount).toBe(2);
  });

  it('예전(비행 시간 기준) 기록: 복주머니·플레이 횟수는 이어 가고, 최고 기록·칭호는 새로 시작한다', () => {
    const v1 = { version: 1, bestRecord: 217.3, totalFlightTime: 300, playCount: 12, bestCombo: 4, bestStreak: 22, unlockedTitles: ['legend'], pouches: 9 };
    const s = new LocalStorageStatsRepository(fakeStorage({ [OLD_STATS_KEY_V1]: JSON.stringify(v1) })).load();
    expect(s).toMatchObject({ bestHeight: 0, unlockedTitles: [], pouches: 9, playCount: 12, totalFlightTime: 300, bestCombo: 4 });
  });

  it('깨진 값이나 저장소가 막힌 경우에도 오류 없이 동작한다', () => {
    expect(new LocalStorageStatsRepository(fakeStorage({ [STATS_KEY]: '{oops' })).load().bestHeight).toBe(0);
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const repo = new LocalStorageStatsRepository(blocked);
    expect(repo.load().playCount).toBe(0);
    expect(() => repo.save(createStats())).not.toThrow();
  });

  it('소리·진동 설정 저장', () => {
    const storage = fakeStorage();
    expect(loadSettings(storage)).toEqual({ sound: true, vibration: true });
    saveSettings({ sound: false, vibration: true }, storage);
    expect(JSON.parse(storage.data[SETTINGS_KEY]).sound).toBe(false);
    expect(loadSettings(storage)).toEqual({ sound: false, vibration: true });
  });
});
