// 도트 스프라이트. 한 글자 = 한 픽셀, '.' = 투명.

export const PALETTE = {
  skyLowTop: [159, 178, 207],
  skyLowBottom: [223, 228, 236],
  skyHighTop: [104, 120, 165],
  skyHighBottom: [178, 192, 216],
  snow: '#f5f7fb',
  snowShade: '#cfd8e6',
  snowDeep: '#b3bfd3',
  mountainFar: '#b9c3d6',
  mountainNear: '#a3afc6',
  tile: '#56627c',
  tileDark: '#434d64',
  tileEdge: '#2f3647',
  wall: '#ede5d6',
  wallShade: '#d8cdb8',
  wood: '#8a5a44',
  woodDark: '#5e3d30',
  lattice: '#c9b99c',
  stone: '#9e978f',
  stoneDark: '#7f7973',
  pine: '#5f7d6c',
  pineDark: '#4a6457',
  string: '#5a4e48',
  red: '#c8574f',
  blue: '#5d7bb0',
  yellow: '#e3c16f',
  cloud: '#f4f6fa',
  cloudShade: '#dde3ee',
  gaugeFrame: '#7a5240',
  gaugeFrameLight: '#a87a5c',
  gaugeTrack: '#34405a',
  gaugeTrackLine: '#3d4a66',
  zone: '#9fd0a3',
  zoneHot: '#c4e8c0',
  bar: '#f2d27a',
  barEdge: '#8a6a2c',
  peak: '#a7b2ca',
  peakShade: '#919dba',
  valleyHill: '#c5cddc',
  sunCore: '#fff4dc',
  sunRim: '#f3d9a4',
  sunLight: 'rgba(255,240,205,0.10)',
  cloudWarm: '#fff1d8',
  sparkle: '#fff1b8',
  barHot: '#ffe59a',
  // 바람별 게이지 색
  zoneGust: '#d9776c',
  zoneGustHot: '#ef9a8f',
  barStrong: '#e0675d',
  barStrongEdge: '#8a2f2a',
  barTail: '#b9e38c',
  barTailEdge: '#5f8a3a',
  barHead: '#2e2a33',
  barHeadEdge: '#121015',
  weight: '#8e939e',
  weightRing: '#c9ccd4',
  good: '#9fd0a3',
  warn: '#e8c36f',
  bad: '#d9776c',
} as const;

const KITE_COLORS: Record<string, string> = {
  k: '#5e4a3a',
  w: '#f4efe4',
  r: PALETTE.red,
  b: PALETTE.blue,
  y: PALETTE.yellow,
};

// 방패연: 위쪽 붉은 꼭지, 가운데 방구멍, 아래 양 귀퉁이 색 치마
export const KITE_SPRITE = [
  'kkkkkkkkkkkkk',
  'kwwwwrrrwwwwk',
  'kkwwrrrrrwwkk',
  'kwkwwrrrwwkwk',
  'kwwkwwkwwkwwk',
  'kwwwkwkwkwwwk',
  'kwwww...wwwwk',
  'kkkkk...kkkkk',
  'kwwww...wwwwk',
  'kwwwkwkwkwwwk',
  'kwwkwwkwwkwwk',
  'kbkwwwkwwwkyk',
  'kbbwwwkwwwyyk',
  'kbbbwwkwwyyyk',
  'kkkkkkkkkkkkk',
];

const KID_COLORS: Record<string, string> = {
  h: '#3a2e2a',
  s: '#f0c8a8',
  e: '#2b2220',
  c: '#e9a3a0',
  g: '#7fa38a',
  G: '#668a72',
  w: '#f4efe4',
  R: PALETTE.red,
  Y: PALETTE.yellow,
  B: PALETTE.blue,
  p: '#d98f9a',
  P: '#c27884',
  d: '#4a3a34',
  o: '#a8733f',
};

// 색동저고리를 입고 얼레를 든 아이 (오른쪽을 바라봄)
export const KID_SPRITE = [
  '...hhh....',
  '..hhhhh...',
  '..hhssss..',
  '..hseses..',
  '...sccs...',
  '..gwwgg...',
  '.gRgggYgs.',
  '.gYgGgRgso',
  '.s.gGg.ooo',
  '...pPp..o.',
  '..ppPpp...',
  '..ppPpp...',
  '.pppPppp..',
  '.pppPppp..',
  '..dd.dd...',
];
/** 스프라이트 안에서 연줄이 시작되는 얼레 위치 */
export const KID_HAND = { x: 8, y: 7 };

// 복주머니: 붉은 비단, 노란 끈과 복(福) 무늬 자리
export const POUCH_SPRITE = [
  '..yyy..',
  '...y...',
  '.rrrrr.',
  'rrryrrr',
  'rryyyrr',
  'rrryrrr',
  '.rrrrr.',
];
const POUCH_COLORS: Record<string, string> = { r: '#c8574f', y: '#f2d27a' };

/** 다른 사람 연 색 (자리 0~3). 꼭지와 치마 색만 바꾼다. */
export const GHOST_COLORS = ['#5d7bb0', '#6f9a7a', '#9a78a8', '#d29a52'] as const;

export function buildSprite(rows: readonly string[], colors: Record<string, string>): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = rows[0].length;
  c.height = rows.length;
  const ctx = c.getContext('2d')!;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const col = colors[row[x]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }
  });
  return c;
}

export const buildKiteSprite = () => buildSprite(KITE_SPRITE, KITE_COLORS);
export const buildKidSprite = () => buildSprite(KID_SPRITE, KID_COLORS);
export const buildPouchSprite = () => buildSprite(POUCH_SPRITE, POUCH_COLORS);
export const buildGhostKiteSprites = () =>
  GHOST_COLORS.map((c) => buildSprite(KITE_SPRITE, { ...KITE_COLORS, r: c, b: c, y: c }));
