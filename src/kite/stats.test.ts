import { describe, expect, it } from 'vitest';
import { LEGACY_BEST_RECORD_KEY, REWARDS, SETTINGS_KEY, STATS_KEY } from './constants';
import { applyGame, createStats, sanitizeStats } from './stats';
import { loadSettings, LocalStorageStatsRepository, saveSettings } from './storage';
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

describe('칭호', () => {
  it.each([
    [0, '연과 아직 어색한 사이'],
    [4.9, '연과 아직 어색한 사이'],
    [5, '연날리기 새싹'],
    [14.9, '연날리기 새싹'],
    [15, '동네 연날리기 어린이'],
    [30, '한옥마을 연날리기 고수'],
    [60, '바람을 다스리는 자'],
    [120, '하늘의 지배자'],
    [180, '전설의 연날리기 장인'],
    [999, '전설의 연날리기 장인'],
  ])('%s초 → %s', (sec, name) => {
    expect(titleFor(sec).name).toBe(name);
  });

  it('다음 칭호까지 남은 시간', () => {
    expect(nextTitle(42.8)).toEqual({ title: expect.objectContaining({ name: '바람을 다스리는 자' }), remaining: 17.2 });
    expect(nextTitle(200)).toBeNull();
  });
});

describe('누적 기록', () => {
  it('비행 결과를 누적하고 최고 기록·칭호·복주머니(콤보 + 신기록 보너스)를 계산한다', () => {
    const a = applyGame(createStats(), { launched: true, record: 32.4, maxCombo: 2, bestStreak: 16, comboPouches: 3 });
    expect(a.isNewBest).toBe(true);
    expect(a.title.name).toBe('한옥마을 연날리기 고수');
    expect(a.isNewTitle).toBe(true);
    expect(a.pouchesEarned).toBe(3 + REWARDS.POUCH_NEW_BEST);
    expect(a.stats).toMatchObject({ bestRecord: 32.4, totalFlightTime: 32.4, playCount: 1, bestCombo: 2, pouches: 3 + REWARDS.POUCH_NEW_BEST });
    expect(a.stats.unlockedTitles).toEqual(['awkward', 'sprout', 'kid', 'master']);

    const b = applyGame(a.stats, { launched: true, record: 10, maxCombo: 0, bestStreak: 3, comboPouches: 0 });
    expect(b.isNewBest).toBe(false);
    expect(b.isNewTitle).toBe(false);
    expect(b.pouchesEarned).toBe(0);
    expect(b.stats.bestRecord).toBe(32.4);
    expect(b.stats.totalFlightTime).toBe(42.4);
    expect(b.stats.playCount).toBe(2);
    expect(b.stats.bestCombo).toBe(2);
  });

  it('STEP 1 실패는 플레이 횟수만 늘린다', () => {
    const r = applyGame(createStats(), { launched: false, record: 0, maxCombo: 0, bestStreak: 0, comboPouches: 0 });
    expect(r.stats.playCount).toBe(1);
    expect(r.stats.unlockedTitles).toEqual([]);
    expect(r.pouchesEarned).toBe(0);
    expect(r.isNewBest).toBe(false);
  });

  it('예전 형식(까치 횟수 포함)의 기록도 읽고, 없어진 필드는 버린다', () => {
    const s = sanitizeStats({ bestRecord: 12, pouches: 5, magpieCount: 3 });
    expect(s.bestRecord).toBe(12);
    expect(s.pouches).toBe(5);
    expect('magpieCount' in s).toBe(false);
  });
});

describe('저장소', () => {
  it('저장한 기록을 다시 불러온다 (재시작 후 유지)', () => {
    const storage = fakeStorage();
    const repo = new LocalStorageStatsRepository(storage);
    const { stats } = applyGame(repo.load(), { launched: true, record: 20, maxCombo: 1, bestStreak: 11, comboPouches: 1 });
    repo.save(stats);
    const again = new LocalStorageStatsRepository(storage).load();
    expect(again.bestRecord).toBe(20);
    expect(again.playCount).toBe(1);
    expect(JSON.parse(storage.data[STATS_KEY]).bestRecord).toBe(20);
  });

  it('탭 두 개가 번갈아 저장해도 기록이 누적된다', () => {
    const storage = fakeStorage();
    const tabA = new LocalStorageStatsRepository(storage);
    const tabB = new LocalStorageStatsRepository(storage);
    tabA.load();
    tabB.load();
    const game = { launched: true, record: 10, maxCombo: 0, bestStreak: 0, comboPouches: 0 };
    tabA.save(applyGame(tabA.load(), game).stats);
    tabB.save(applyGame(tabB.load(), game).stats);
    expect(new LocalStorageStatsRepository(storage).load().playCount).toBe(2);
  });

  it('예전 버전의 최고 기록을 옮겨 온다', () => {
    const repo = new LocalStorageStatsRepository(fakeStorage({ [LEGACY_BEST_RECORD_KEY]: '42.8' }));
    expect(repo.load().bestRecord).toBe(42.8);
  });

  it('깨진 값이나 저장소가 막힌 경우에도 오류 없이 동작한다', () => {
    expect(new LocalStorageStatsRepository(fakeStorage({ [STATS_KEY]: '{oops' })).load().bestRecord).toBe(0);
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
