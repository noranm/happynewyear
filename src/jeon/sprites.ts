// 캐릭터 도트 스프라이트. 둥근 도형을 겹쳐 그린 뒤 외곽선·겹침선을 자동으로 넣어
// 손으로 찍은 도트처럼 깔끔한 윤곽을 만든다. (한 번만 만들어 두고 재사용)
//
// 원근: 멀리 앉은 엄마 < 가까운 이모, 가장 가까운 아이는 어린이라 이모의 절반 남짓.

export interface Tone {
  base: string;
  light?: string;
  shade?: string;
}
type Fill = string | Tone;
interface Px {
  c: string;
  z: number;
  /** 앞에 겹친 부위와의 경계에 선을 그을지 */
  line: boolean;
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

export class PixelSprite {
  px: (Px | null)[];
  /** 모든 좌표에 더하는 가로 여백 (튀어나오는 부위를 위해 캔버스를 넓힐 때) */
  ox = 0;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.px = new Array(w * h).fill(null);
  }

  private put(x: number, y: number, c: string, z: number, line: boolean) {
    x = Math.round(x + this.ox);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.px[y * this.w + x] = { c, z, line };
  }

  /** 왼쪽 위가 밝고 오른쪽 아래가 어두운 3톤 음영 */
  private pick(f: Fill, u: number, v: number) {
    if (typeof f === 'string') return f;
    const s = u * 0.55 + v * 0.85;
    if (f.shade && s > 0.5) return f.shade;
    if (f.light && s < -0.6) return f.light;
    return f.base;
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, f: Fill, z: number, line = true) {
    for (let dy = -ry; dy <= ry; dy++) {
      const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy / (ry + 0.5)) ** 2)));
      for (let dx = -hw; dx <= hw; dx++) this.put(cx + dx, cy + dy, this.pick(f, dx / Math.max(1, rx), dy / Math.max(1, ry)), z, line);
    }
    return this;
  }

  rect(x: number, y: number, w: number, h: number, f: Fill, z: number, line = true) {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) this.put(x + i, y + j, this.pick(f, ((i + 0.5) / w) * 2 - 1, ((j + 0.5) / h) * 2 - 1), z, line);
    return this;
  }

  line(x0: number, y0: number, x1: number, y1: number, width: number, f: Fill, z: number, line = true) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const lo = -Math.floor((width - 1) / 2);
    const hi = Math.ceil((width - 1) / 2);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      for (let oy = lo; oy <= hi; oy++) for (let ox = lo; ox <= hi; ox++) this.put(cx + ox, cy + oy, this.pick(f, 0, 0), z, line);
    }
    return this;
  }

  /** 바깥 윤곽선 + 앞에 겹친 부위와의 경계선 */
  outline(outer: string, inner: string) {
    const { w, h } = this;
    const out = this.px.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = this.px[y * w + x];
        if (!p) continue;
        let edge = false;
        let seam = false;
        for (const [dx, dy] of N4) {
          const nx = x + dx;
          const ny = y + dy;
          const q = nx < 0 || ny < 0 || nx >= w || ny >= h ? null : this.px[ny * w + nx];
          if (!q) {
            edge = true;
            break;
          }
          if (q.z > p.z && q.line) seam = true;
        }
        if (edge) out[y * w + x] = { ...p, c: outer };
        else if (seam) out[y * w + x] = { ...p, c: inner };
      }
    }
    this.px = out;
    return this;
  }

  /** 윤곽선 처리 뒤에 찍는 세부 점 */
  dot(x: number, y: number, c: string) {
    this.put(x, y, c, 99, false);
    return this;
  }
  dots(list: ReadonlyArray<readonly [number, number]>, c: string) {
    for (const [x, y] of list) this.dot(x, y, c);
    return this;
  }

  /** 행마다 채워진 가로 범위 (시선 가림 계산용) */
  rowSpans(): Array<[number, number] | null> {
    const spans: Array<[number, number] | null> = [];
    for (let y = 0; y < this.h; y++) {
      let a = -1;
      let b = -1;
      for (let x = 0; x < this.w; x++) {
        if (!this.px[y * this.w + x]) continue;
        if (a < 0) a = x;
        b = x;
      }
      spans.push(a < 0 ? null : [a, b]);
    }
    return spans;
  }

  toCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.w;
    c.height = this.h;
    const g = c.getContext('2d')!;
    this.px.forEach((p, i) => {
      if (!p) return;
      g.fillStyle = p.c;
      g.fillRect(i % this.w, Math.floor(i / this.w), 1, 1);
    });
    return c;
  }
}

// ───────── 색 ─────────

export const OUTLINE = '#4a3a34';
const INNER = '#8a6458';

export const C = {
  skin: { base: '#f3cdb0', light: '#f9dcc4', shade: '#e2b192' },
  blush: '#efa3a0',
  eye: '#2b2220',
  red: '#c8574f',
  // 엄마
  momHair: { base: '#3d2f2b', light: '#55433c', shade: '#2e2320' },
  blouse: { base: '#8ea3cf', light: '#a6b8de', shade: '#7489b8' },
  apron: { base: '#fbf4e6', shade: '#e8dcc6' },
  // 이모 (참고 그림처럼 갈색 똥머리 + 분홍 곱창끈, 분홍 옷, 큰 리본)
  imoHair: { base: '#a0603a', light: '#c98a5c', shade: '#7e4628' },
  scrunchie: { base: '#f08aa8', shade: '#d66d8e' },
  scrunchieDot: '#ffd0dc',
  cardi: { base: '#f5b3c0', light: '#fbd0d8', shade: '#e095a6' },
  sleeve: { base: '#bba8e0', light: '#d2c4ef', shade: '#9f8ac8' },
  apronImo: { base: '#f7b8c6', light: '#fcd3dc', shade: '#e89aad' },
  skirtImo: { base: '#9a82bf', light: '#b19dd2', shade: '#7f69a5' },
  bow: { base: '#fbe3ea', light: '#ffffff', shade: '#f0b7c8' },
  // 아이 (연날리기 아이와 같은 색동저고리·분홍 치마)
  kidHair: { base: '#3a2e2a', light: '#54443e', shade: '#2b221f' },
  jacket: { base: '#86ab90', light: '#9fc2a7', shade: '#6d9278' },
  skirt: { base: '#e195a0', light: '#eeb0b8', shade: '#c97a88' },
  sole: '#5a4640',
  saekdong: ['#c8574f', '#f2d27a', '#5d7bb0'],
} as const;

// ───────── 이모 (뒷모습, 61×64) ─────────
// 동글동글한 뽀글머리, 분홍 카디건, 허리 뒤 앞치마 리본, 양반다리

export const IMO_W = 61;
export const IMO_H = 64;
/** 이모 팔꿈치(어깨 아래) 위치: 접시를 채워 줄 때 팔이 나오는 곳 */
export const IMO_ARMS = { left: { x: 8, y: 42 }, right: { x: 52, y: 42 } };

export function buildImo(elbowUp: boolean): PixelSprite {
  const s = new PixelSprite(IMO_W, IMO_H);
  // 바닥에 퍼진 치맛자락
  s.ellipse(30, 58, 27, 5, C.skirtImo, 0);
  // 통통하고 동그란 몸 (연보라 옷 — 양옆으로 소매가 보인다)
  s.ellipse(30, 43, 24, 16, C.sleeve, 1);
  // 등을 덮는 꽃무늬 분홍 앞치마 (원피스형)
  s.ellipse(30, 45, 18, 14, C.apronImo, 2);
  // 어깨에서 X자로 교차하는 앞치마 끈
  s.line(19, 29, 37, 41, 3, C.apronImo, 3);
  s.line(41, 29, 23, 41, 3, C.apronImo, 3);
  // 전 부치며 어깨가 살짝 들썩 (반대쪽 어깨 1칸)
  if (elbowUp) s.ellipse(48, 30, 4, 3, C.sleeve, 0.5);
  // 귀 (큰 머리 양옆으로 살짝)
  s.ellipse(15, 18, 2, 2, C.skin, 3.5);
  s.ellipse(45, 18, 2, 2, C.skin, 3.5);
  // 큰 동그란 머리 (갈색 단발) + 똥머리
  s.ellipse(30, 17, 14, 12, C.imoHair, 4);
  s.ellipse(30, 4, 6, 4, C.imoHair, 4.4);
  s.ellipse(30, 8, 5, 1, C.scrunchie, 4.6);
  // 커다란 리본
  s.ellipse(22, 49, 7, 4, C.bow, 6);
  s.ellipse(38, 49, 7, 4, C.bow, 6);
  s.line(28, 52, 24, 60, 3, C.bow, 6);
  s.line(32, 52, 36, 60, 3, C.bow, 6);
  s.ellipse(30, 49, 2, 2, C.bow, 7);
  s.outline(OUTLINE, INNER);

  // 리본 주름·고리 안쪽
  s.dots([[19, 49], [20, 49], [21, 48], [40, 49], [41, 49], [39, 48], [30, 49]], C.bow.shade);
  s.dots([[17, 47], [18, 47], [36, 47], [37, 47]], C.bow.light);
  // 머리 윤기: 둥근 머리를 따라 휘어진 하이라이트 (천사링)
  s.dots([[20, 10], [21, 9], [22, 8], [23, 8], [24, 7], [25, 7], [26, 7], [19, 12], [28, 2], [29, 1], [27, 3]], C.imoHair.light);
  // 단발 끝 결
  s.dots([[22, 26], [27, 27], [33, 27], [38, 26]], C.imoHair.shade);
  // 곱창 무늬, 귀 홍조
  s.dots([[26, 8], [29, 8], [32, 8], [35, 8]], C.scrunchieDot);
  s.dots([[14, 18], [46, 18]], C.blush);
  // 앞치마의 작은 꽃
  for (const [fx, fy] of [[18, 40], [42, 40], [24, 55], [36, 56], [15, 50], [45, 50], [30, 38]] as const) {
    s.dots([[fx, fy - 1], [fx - 1, fy], [fx + 1, fy], [fx, fy + 1]], '#fff3f5');
    s.dot(fx, fy, '#f2d27a');
  }
  return s;
}

// ───────── 엄마 (정면, 머리 19×21 + 상반신 31×36) ─────────
// 이모보다 작고 날씬함. 쪽진 머리, 하늘색 블라우스에 흰 앞치마.

export const MOM_HEAD_W = 19;
export const MOM_TORSO_W = 31;
/** 머리 스프라이트 안의 얼굴 기준점 (고개를 돌리면 turn × 2칸 옮겨 그린다) */
export const MOM_FACE = { eyeY: 12, leftEye: 5, rightEye: 12, mouthX: 9, mouthY: 16, cheekY: 15, turnShift: 2 };

/** turn: -1 화면 왼쪽으로 고개 돌림 · 0 정면 · 1 오른쪽 */
export function buildMomHead(turn: -1 | 0 | 1): PixelSprite {
  const f = turn * MOM_FACE.turnShift;
  const s = new PixelSprite(MOM_HEAD_W, 21);
  s.ellipse(9 - f, 3, 3, 2, C.momHair, 0); // 쪽진 머리는 반대로 살짝
  s.ellipse(9, 11, 8, 8, C.momHair, 0);
  // 돌린 쪽 반대편 귀만 보인다
  if (turn >= 0) s.ellipse(1, 12, 1, 2, C.skin, 1);
  if (turn <= 0) s.ellipse(17, 12, 1, 2, C.skin, 1);
  s.ellipse(9 + f, 12, 6, 7, C.skin, 2);
  s.rect(3 + f, 4, 13, 3, C.momHair, 3, false);
  s.rect(3 + f, 7, 2, 4, C.momHair, 3, false);
  s.rect(14 + f, 7, 2, 4, C.momHair, 3, false);
  s.outline(OUTLINE, INNER);
  s.dots([[8 + f, 6], [7 + f, 6]], C.skin.base);
  s.dots([[12, 3], [13, 4], [5, 4]], C.momHair.light);
  return s;
}

export function buildMomTorso(): PixelSprite {
  const s = new PixelSprite(MOM_TORSO_W, 36);
  s.rect(13, 0, 5, 5, C.skin, 0);
  s.ellipse(15, 9, 13, 5, C.blouse, 1);
  s.rect(4, 9, 23, 27, C.blouse, 1);
  s.rect(9, 10, 13, 26, C.apron, 2);
  s.rect(10, 3, 2, 8, C.apron, 2);
  s.rect(19, 3, 2, 8, C.apron, 2);
  s.outline(OUTLINE, INNER);
  // 앞치마 가슴의 작은 꽃 자수
  s.dots([[15, 15], [14, 16], [16, 16], [15, 17]], C.red);
  s.dot(15, 16, '#f2d27a');
  // 블라우스 깃
  s.dots([[12, 5], [18, 5]], C.blouse.shade);
  return s;
}

// ───────── 아이 (뒷모습, 27×32) ─────────
// 머리가 크고 몸이 작은 꼬마. 댕기머리에 색동저고리.
// 볼이 빵빵하면(= 입에 전이 있음) 뒤에서 봐도 머리 양옆으로 볼이 튀어나온다.

export interface KidLook {
  /** 고개 숙임 (먹는 중) */
  down: boolean;
  /** 0 보통 · 1 빵빵 · 2 더 빵빵 (오물오물 번갈아) */
  cheeks: 0 | 1 | 2;
  /** down 내림 · reach 오른팔은 따로 그림 · up 깜짝 놀라 두 팔 번쩍 */
  arms: 'down' | 'reach' | 'up';
}
export const KID_W = 29;
export const KID_H = 32;
/** 오른쪽 어깨 (손 뻗기 시작점) — 고개 숙이면 1칸 아래 */
export const KID_SHOULDER = { x: 21, y: 21 };

export function buildKid(look: KidLook): PixelSprite {
  const s = new PixelSprite(KID_W, KID_H);
  s.ox = 1; // 아래 좌표는 가로 27칸 기준, 양옆 1칸씩 볼이 튀어나올 여백
  const hy = look.down ? 12 : 10; // 머리 중심
  const by = look.down ? 1 : 0;
  // 치마·발바닥 (무릎 꿇고 앉음)
  s.ellipse(13, 28, 10, 3, C.skirt, 0);
  s.ellipse(7, 31, 2, 1, C.sole, 1);
  s.ellipse(19, 31, 2, 1, C.sole, 1);
  // 작은 몸통
  s.ellipse(13, 23 + by, 7, 4, C.jacket, 2);
  // 팔
  if (look.arms === 'up') {
    s.line(8, 21, 4, 13, 3, C.jacket, 3);
    s.line(18, 21, 22, 13, 3, C.jacket, 3);
    s.ellipse(4, 11, 1, 1, C.skin, 3);
    s.ellipse(22, 11, 1, 1, C.skin, 3);
  } else {
    s.rect(5, 20 + by, 3, 6, C.jacket, 3);
    s.rect(5, 26 + by, 3, 2, C.skin, 3);
    if (look.arms === 'down') {
      s.rect(19, 20 + by, 3, 6, C.jacket, 3);
      s.rect(19, 26 + by, 3, 2, C.skin, 3);
    }
  }
  // 빵빵한 볼 (머리 뒤에서 양옆으로 삐져나옴)
  if (look.cheeks) {
    const big = look.cheeks === 2;
    s.ellipse(2, hy + 4, big ? 3 : 2, big ? 3 : 2, C.skin, 3.5);
    s.ellipse(24, hy + 4, big ? 3 : 2, big ? 3 : 2, C.skin, 3.5);
  }
  // 귀
  s.ellipse(3, hy - 1, 1, 2, C.skin, 3.4);
  s.ellipse(23, hy - 1, 1, 2, C.skin, 3.4);
  // 큰 머리
  s.ellipse(13, hy, 10, 9, C.kidHair, 4);
  // 댕기머리
  s.rect(12, hy + 8, 3, 6, C.kidHair, 5);
  s.rect(11, hy + 13, 5, 2, C.red, 6);
  s.line(12, hy + 15, 10, hy + 18, 2, C.red, 6);
  s.line(14, hy + 15, 16, hy + 18, 2, C.red, 6);
  s.outline(OUTLINE, INNER);

  // 색동 소매
  if (look.arms !== 'up') {
    const sleeves = look.arms === 'down' ? [5, 19] : [5];
    for (const x0 of sleeves)
      C.saekdong.forEach((col, i) => {
        s.dot(x0 + 1, 22 + by + i, col);
        s.dot(x0, 22 + by + i, col);
      });
  }
  // 머리 윤기, 땋은 머리 결
  s.dots([[8, hy - 6], [9, hy - 7], [10, hy - 7], [7, hy - 4]], C.kidHair.light);
  s.dots([[13, hy + 9], [12, hy + 11], [14, hy + 11]], C.kidHair.light);
  // 볼 홍조
  if (look.cheeks) {
    const big = look.cheeks === 2;
    s.dots([[big ? 0 : 1, hy + 4], [big ? 0 : 1, hy + 5], [big ? 26 : 25, hy + 4], [big ? 26 : 25, hy + 5]], C.blush);
  }
  return s;
}
