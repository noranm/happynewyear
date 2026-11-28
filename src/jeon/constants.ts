// 엄마 몰래 전 집어먹기 — 밸런스 상수. 플레이 테스트 조정은 이 파일에서만 하면 된다.
// 거리 단위는 화면 가로 112칸(도트) 기준, 시간은 초. (가로 칸이 적을수록 캐릭터가 크게 보인다)

export const COUNTDOWN_DURATION = 2.4;

export const WORLD = { WIDTH: 112, MID: 56 } as const;

export const GAME = {
  DURATION: 60,
  /** 끝(시간 종료·게임오버) 연출 시간 */
  END_ANIM: 1.6,
  /** 이만큼 들키면 게임오버 */
  MAX_WARNINGS: 3,
} as const;

export const KID = {
  START_X: 56,
  MIN_X: 13,
  MAX_X: 99,
  /** 좌우 이동 속도 (칸/초) */
  SPEED: 54,
  /** 몸을 숙여 손을 뻗어 전을 입에 넣기까지 */
  REACH_TIME: 0.3,
  /** 볼이 빵빵한 채 오물오물 씹는 시간 (버튼을 떼도 계속됨) */
  CHEW_TIME: 0.8,
  /** 꿀꺽 삼키는 시간 */
  SWALLOW_TIME: 0.18,
  /** 손이 닿는 거리: 가장 가까운 전을 집는다 */
  REACH_RANGE: 19,
  /** 들킨 뒤 놀라서 굳어 있는 시간 */
  STUN: 1.4,
} as const;

/**
 * 완성된 전을 담은 둥근 대나무 소쿠리 하나 (이모 뒤, 아이 바로 앞).
 * 왼쪽엔 동그랑땡, 가운데 명태전, 오른쪽 산적이 종류별로 모여 살짝 포개져 있다.
 * 아이는 손이 닿는 가장 가까운 전을 먹는다.
 */
export const BASKET = {
  CX: 56,
  /** 소쿠리 반폭·반높이 (비스듬히 내려다본 타원) */
  RX: 36,
  RY: 13,
  /** 종류별 무더기 중심 x (JEON_TYPES 순서: 동그랑땡·명태전·산적) */
  GROUP_X: [33, 56, 79],
  /** 무더기 하나의 반폭 */
  GROUP_HALF: 10,
  /** 무더기당 전 개수 */
  PER_GROUP: 8,
  /** 먹은 자리가 다시 채워지는 시간 (화면 연출 없이 내부 로직으로만) */
  REFILL_TIME: 4.0,
} as const;

/** 이모는 원작의 덩치 큰 앞자리 친구처럼 제자리에 앉아 전만 부친다 (숨을 자리는 고정) */
export const IMO = {
  /** 엄마보다 살짝 오른쪽 앞에 비스듬히 앉음 */
  X: 60,
} as const;

/** 엄마 시선 판정. 화면에 그리는 시야(노란 빛)도 같은 값을 쓴다. */
export const VIEW = {
  /** 고개를 끝까지 돌렸을 때 시선이 아이 줄에 닿는 가로 거리 */
  GAZE_REACH: 52,
  /** 시선 중심에서 보이는 반폭 */
  HALF: 44,
  /** 이모 몸이 가려 주는 반폭 (아이 중심 기준) */
  SHIELD_HALF: 21,
  /** 엄마가 몸을 기울이면 이모 그림자가 반대로 밀리는 비율 */
  PARALLAX: 0.7,
  /** 고개를 다 돌린 직후 판정 유예 */
  LOOK_GRACE: 0.12,
  /** 옆을 볼 때 고개 돌리는 정도 범위 (0~1) */
  GAZE_MIN: 0.35,
  GAZE_MAX: 0.95,
} as const;

export const MOM_POSE = {
  LOOK_LEAN: 11,
  GLANCE_LEAN: 3,
  FOCUS_RISE: -6,
  ANGRY_RISE: -5,
  LEAN_RATE: 10,
  GAZE_RATE: 9,
} as const;

/** 집중 감시: 뒤집개 멈춤 → 수상한 표정 → 상체 들기 → 왼쪽→오른쪽 훑기 → 빤히 보기 */
export const FOCUS = {
  STOP: 0.45,
  RISE: 0.35,
  SWEEP: 1.4,
  STARE_MIN: 2.0,
  STARE_MAX: 3.0,
  /** 이 시간 동안 집중 감시가 없었으면 반드시 한 번 */
  MAX_GAP: 16,
  /** 시작 후 이 시간 전엔 집중 감시 없음 */
  FIRST_AFTER: 6,
} as const;

/** 페이크: 감시를 끝낸 척하다 다시 휙 돌아봄 */
export const FAKE = {
  COOK_MIN: 0.5,
  COOK_MAX: 0.9,
  GLANCE: 0.28,
  LOOK: 0.9,
} as const;

export interface MomDifficulty {
  t: number;
  cookMin: number;
  cookMax: number;
  /** 고개 돌리기 전 눈동자가 먼저 움직이는 예고 시간 */
  glance: number;
  lookMin: number;
  lookMax: number;
  /** 전 부치기가 끝날 때 집중 감시가 뽑힐 확률 */
  focusChance: number;
  /** 집중 감시의 수상한 표정 시간 */
  focusSuspect: number;
  /** 감시가 끝난 뒤 페이크가 나올 확률 (후반부) */
  fakeChance: number;
}

// 구간 사이는 선형 보간. 시간이 갈수록 자주, 짧은 예고로, 오래 본다.
export const MOM_CURVE: readonly MomDifficulty[] = [
  { t: 0, cookMin: 2.4, cookMax: 3.6, glance: 0.5, lookMin: 1.0, lookMax: 1.5, focusChance: 0.15, focusSuspect: 0.65, fakeChance: 0 },
  { t: 20, cookMin: 1.9, cookMax: 3.0, glance: 0.42, lookMin: 1.1, lookMax: 1.7, focusChance: 0.2, focusSuspect: 0.55, fakeChance: 0 },
  { t: 40, cookMin: 1.4, cookMax: 2.4, glance: 0.34, lookMin: 1.2, lookMax: 1.9, focusChance: 0.26, focusSuspect: 0.45, fakeChance: 0.18 },
  { t: 60, cookMin: 1.0, cookMax: 1.9, glance: 0.28, lookMin: 1.3, lookMax: 2.0, focusChance: 0.32, focusSuspect: 0.38, fakeChance: 0.28 },
];

export const MOM = {
  /** 프라이팬 건너편, 이모보다 살짝 왼쪽에 앉음 (시선의 출발점) */
  BASE_X: 50,
  ANGRY_TIME: 1.6,
  AFTER_ANGRY_COOK_BONUS: 1.2,
  FIRST_COOK: 2.6,
  SCOLDS: ['너 또 전 집어먹니?!', '손님 오시면 먹어!', '이모 뒤에 숨으면 모를 줄 알았어?', '아직 다 안 부쳤어!'],
} as const;

export const JEON_TYPES = [
  { id: 'donggeurang', name: '동그랑땡' },
  { id: 'myeongtae', name: '명태전' },
  { id: 'sanjeok', name: '산적' },
] as const;
/** 결과 화면 표시 순서: 명태전 · 동그랑땡 · 산적 */
export const RESULT_ORDER = [1, 0, 2] as const;

export const VIBRATION = {
  GRAB: [15],
  FOCUS: [30, 40, 30],
  CAUGHT: [220, 60, 120],
  GAME_OVER: [300],
  NEW_BEST: [80, 60, 80, 60, 200],
} as const;

export const MAX_FRAME_DT = 0.05;
export const STATS_KEY = 'hanok.jeon.stats.v1';
