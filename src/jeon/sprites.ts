// 캐릭터·음식 도트 스프라이트. 둥근 도형을 겹쳐 그린 뒤 윤곽선을 자동으로 넣어
// 손으로 찍은 도트처럼 깔끔한 윤곽을 만든다. (한 번만 만들어 두고 재사용)
//
// 캐릭터는 모두 머리가 크고 몸이 작은 2~2.5등신 SD 비율, 같은 픽셀 크기.
// 윤곽선은 검정이 아니라 각 부위 색을 어둡게 한 색(셀아웃)이라 부드럽다.
// 원근: 멀리 앉은 엄마 < 가까운 이모. 가장 가까운 아이는 어린이라 이모의 절반 남짓.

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

/** 윤곽선을 만들 때 섞는 따뜻한 짙은 갈색 */
const INK = '#3b2620';

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** 두 색을 t 비율로 섞는다 (#rrggbb) */
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const c = x.map((v, i) => Math.round(v + (y[i] - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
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

  /** 부드러운 윤곽선: 바깥은 그 부위 색을 진하게, 겹친 경계는 살짝만 어둡게 */
  softOutline() {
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
        if (edge) out[y * w + x] = { ...p, c: mix(p.c, INK, 0.62) };
        else if (seam) out[y * w + x] = { ...p, c: mix(p.c, INK, 0.38) };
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

export const C = {
  skin: { base: '#f7d5bc', light: '#fde6d3', shade: '#ecbc9e' },
  blush: '#f3a6a2',
  eye: '#4a3430',
  mouth: '#c9726a',
  red: '#d9645a',
  // 엄마: 단정한 갈색 묶음머리, 하늘색 블라우스, 따뜻한 살구색 앞치마
  momHair: { base: '#5a3f35', light: '#7a5a4c', shade: '#45302a' },
  blouse: { base: '#a8bde0', light: '#c3d3ee', shade: '#8ea4cc' },
  momApron: { base: '#f4a98f', light: '#f9c5b3', shade: '#e08f76' },
  // 이모: 동글동글 단발 파마, 연보라 옷, 분홍 꽃무늬 앞치마 끈
  perm: { base: '#946146', light: '#b47e60', shade: '#784b35' },
  permCurl: '#b98564',
  sleeve: { base: '#c7b4e4', light: '#dccff1', shade: '#ac98cf' },
  imoSkirt: { base: '#9583b8', light: '#ab9bcb', shade: '#7c6aa0' },
  tie: { base: '#f8c4cf', light: '#fde2e8', shade: '#eaa5b6' },
  // 아이: 연날리기 아이와 같은 색동저고리·분홍 치마, 양쪽 똥머리에 빨간 댕기
  kidHair: { base: '#3e302c', light: '#5c4943', shade: '#2e2320' },
  jacket: { base: '#8fb59a', light: '#a9caaf', shade: '#769c82' },
  skirt: { base: '#e7a0aa', light: '#f2bcc3', shade: '#d18592' },
  sole: '#6a5650',
  saekdong: ['#d9645a', '#f2d27a', '#6d8cc0'],
} as const;

// ───────── 엄마 (정면, 앉아서 전 부침) ─────────
// 머리 26×24 + 상반신 26×18. 하반신은 프라이팬 뒤에 가려진다.

export const MOM_HEAD_W = 26;
export const MOM_HEAD_H = 24;
export const MOM_TORSO_W = 26;
/** 머리와 상반신이 겹치는 위치 (머리 위쪽 기준) */
export const MOM_TORSO_Y = 19;
/** 머리 스프라이트 안 얼굴 기준점 (고개를 돌리면 turn × 2칸 옮겨 그린다) */
export const MOM_FACE = { eyeY: 15, leftEye: 9, rightEye: 16, mouthX: 13, mouthY: 19, cheekY: 18, turnShift: 2 };
/** 상반신 안 어깨 위치 (팔 시작점) */
export const MOM_SHOULDER = { left: { x: 5, y: 7 }, right: { x: 20, y: 7 } };

/** turn: -1 화면 왼쪽으로 고개 · 0 정면 · 1 오른쪽 */
export function buildMomHead(turn: -1 | 0 | 1): PixelSprite {
  const f = turn * MOM_FACE.turnShift;
  const s = new PixelSprite(MOM_HEAD_W, MOM_HEAD_H);
  s.ellipse(13 - f, 3, 4, 3, C.momHair, 0); // 뒤로 묶은 머리
  s.ellipse(13, 12, 12, 11, C.momHair, 0);
  if (turn >= 0) s.ellipse(1, 14, 1, 2, C.skin, 1);
  if (turn <= 0) s.ellipse(25, 14, 1, 2, C.skin, 1);
  s.ellipse(13 + f, 14, 9, 8, C.skin, 2);
  // 단정한 앞머리 (가르마)
  s.ellipse(9 + f, 7, 6, 2, C.momHair, 3, false);
  s.ellipse(18 + f, 7, 5, 2, C.momHair, 3, false);
  s.rect(4 + f, 8, 2, 4, C.momHair, 3, false);
  s.rect(21 + f, 8, 2, 4, C.momHair, 3, false);
  s.softOutline();
  s.dots([[8, 3], [9, 2], [10, 2], [6, 5]], C.momHair.light);
  return s;
}

export function buildMomTorso(): PixelSprite {
  const s = new PixelSprite(MOM_TORSO_W, 18);
  s.ellipse(13, 10, 10, 7, C.blouse, 0);
  s.ellipse(13, 12, 7, 6, C.momApron, 1);
  s.rect(8, 3, 2, 5, C.momApron, 1);
  s.rect(16, 3, 2, 5, C.momApron, 1);
  s.softOutline();
  // 앞치마의 작은 꽃
  s.dots([[11, 11], [10, 12], [12, 12], [11, 13], [15, 14], [14, 15], [16, 15], [15, 16]], '#fff1ea');
  s.dots([[11, 12], [15, 15]], '#f2d27a');
  return s;
}

// ───────── 이모 (뒷모습, 바닥에 앉음, 58×52) ─────────
// 엄마보다 확실히 크고 통통한 인형 같은 실루엣. 큰 동그란 파마머리, 넓고 둥근 등,
// 옆으로 퍼진 하체. 앞치마 끈과 리본은 허리에 작게.

export const IMO_W = 58;
export const IMO_H = 52;
/** 오른쪽(화면 기준) 어깨: 뒤집개를 쥔 팔이 시작되는 곳 */
export const IMO_RIGHT_SHOULDER = { x: 46, y: 27 };

/** shrug: 전 부치며 어깨가 살짝 들썩 (오른쪽 어깨 1칸 위) */
export function buildImo(shrug: boolean): PixelSprite {
  const s = new PixelSprite(IMO_W, IMO_H);
  // 옆으로 퍼진 하체 (치마)
  s.ellipse(29, 46, 27, 5, C.imoSkirt, 0);
  // 둥글고 넓은 등
  s.ellipse(29, 34, 23, 13, C.sleeve, 1);
  s.ellipse(29, 26, 18, 7, { base: C.sleeve.base, light: C.sleeve.light }, 1);
  if (shrug) s.ellipse(43, 24, 6, 4, { base: C.sleeve.base, light: C.sleeve.light }, 1);
  // 왼쪽 봉긋한 소매 + 몸 가까이 둔 손
  s.ellipse(8, 33, 5, 5, C.sleeve, 2);
  s.ellipse(11, 38, 2, 2, C.skin, 2.5);
  // 허리끈 + 작은 리본
  s.rect(9, 38, 41, 2, C.tie, 1.5, false);
  s.ellipse(25, 39, 4, 2, C.tie, 5);
  s.ellipse(33, 39, 4, 2, C.tie, 5);
  s.line(28, 41, 26, 45, 2, C.tie, 5);
  s.line(30, 41, 32, 45, 2, C.tie, 5);
  s.ellipse(29, 39, 1, 1, C.tie, 6);
  // 동그랗고 풍성한 단발 파마 (아래로 살짝 퍼짐)
  s.ellipse(29, 13, 14, 12, C.perm, 4);
  s.ellipse(29, 18, 16, 7, C.perm, 4);
  // 파마 곱슬 돌기 (둥근 실루엣이 유지되도록 작게)
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * (0.05 + i * 0.09);
    s.ellipse(Math.round(29 + Math.cos(a) * 16), Math.round(19 + Math.sin(a) * 6), 2, 2, C.perm, 4);
  }
  for (let i = 0; i <= 6; i++) {
    const a = Math.PI * (1.15 + i * 0.117);
    s.ellipse(Math.round(29 + Math.cos(a) * 13), Math.round(13 + Math.sin(a) * 11), 2, 2, C.perm, 4);
  }
  s.softOutline();

  // 곱슬 결: 작은 ‘ㄷ’ 모양 하이라이트를 성글게
  for (const [cx, cy] of [[21, 7], [28, 5], [35, 8], [18, 14], [25, 12], [32, 13], [39, 15], [22, 20], [30, 20], [37, 21]] as const) {
    s.dots([[cx, cy], [cx + 1, cy - 1], [cx + 2, cy]], C.permCurl);
  }
  s.dots([[20, 5], [21, 4], [22, 4]], C.perm.light);
  // 리본 주름
  s.dots([[24, 39], [34, 39]], C.tie.shade);
  // 끈에 작은 꽃무늬
  s.dots([[14, 38], [20, 39], [38, 38], [44, 39]], '#ffffff');
  return s;
}

// ───────── 아이 (뒷모습, 24×28 + 볼이 튀어나올 여백) ─────────
// 머리가 크고 몸이 작은 꼬마. 양쪽 똥머리에 빨간 댕기, 색동저고리.
// 먹을 때는 고개를 살짝 숙이고 돌려 옆얼굴과 빵빵한 볼이 보인다.

export interface KidLook {
  /** 고개 숙임 */
  down: boolean;
  /** back 뒷모습 · side 고개를 돌려 옆얼굴 */
  face: 'back' | 'side';
  /** 0 보통 · 1 빵빵 · 2 더 빵빵 (오물오물) */
  cheek: 0 | 1 | 2;
  /** 깜짝 놀라 두 팔 번쩍 */
  startled: boolean;
}
export const KID_W = 28;
export const KID_H = 28;

export function buildKid(look: KidLook): PixelSprite {
  const s = new PixelSprite(KID_W, KID_H);
  s.ox = 2; // 아래 좌표는 가로 24칸 기준
  const hy = look.down ? 11 : 9; // 머리 중심
  const by = look.down ? 1 : 0;
  // 무릎 꿇고 앉은 치마 + 발바닥
  s.ellipse(12, 25, 10, 3, C.skirt, 0);
  s.ellipse(6, 27, 2, 1, C.sole, 1);
  s.ellipse(18, 27, 2, 1, C.sole, 1);
  // 작은 몸통
  s.ellipse(12, 21 + by, 7, 4, C.jacket, 2);
  // 짧고 통통한 팔
  if (look.startled) {
    s.ellipse(3, 15, 2, 3, C.jacket, 3);
    s.ellipse(21, 15, 2, 3, C.jacket, 3);
    s.ellipse(3, 12, 1, 1, C.skin, 3);
    s.ellipse(21, 12, 1, 1, C.skin, 3);
  } else {
    s.ellipse(5, 22 + by, 2, 3, C.jacket, 3);
    s.ellipse(19, 22 + by, 2, 3, C.jacket, 3);
    s.ellipse(6, 25 + by, 1, 1, C.skin, 3);
    s.ellipse(18, 25 + by, 1, 1, C.skin, 3);
  }
  // 큰 머리 + 양쪽 똥머리
  s.ellipse(3, hy - 6, 3, 3, C.kidHair, 3.8);
  s.ellipse(21, hy - 6, 3, 3, C.kidHair, 3.8);
  s.ellipse(12, hy, 10, 9, C.kidHair, 4);
  if (look.face === 'side') {
    // 고개를 오른쪽으로 돌려 옆얼굴이 보임
    s.ellipse(17, hy + 2, 5, 5, C.skin, 4.5, false);
    if (look.cheek) s.ellipse(21, hy + 4, look.cheek === 2 ? 3 : 2, look.cheek === 2 ? 3 : 2, C.skin, 4.6, false);
  }
  s.softOutline();

  // 빨간 댕기 (똥머리 아래)
  s.dots([[4, hy - 3], [5, hy - 3], [19, hy - 3], [20, hy - 3], [5, hy - 2], [19, hy - 2]], C.red);
  // 머리 윤기
  s.dots([[8, hy - 6], [9, hy - 7], [10, hy - 7], [7, hy - 4], [2, hy - 8]], C.kidHair.light);
  // 색동 소매
  if (!look.startled) {
    C.saekdong.forEach((col, i) => {
      s.dot(5, 21 + by + i, col);
      s.dot(19, 21 + by + i, col);
    });
  }
  if (look.face === 'side') {
    // 작은 눈, 볼터치, 오물오물 입
    s.dot(17, hy + 1, C.eye);
    s.dot(17, hy, C.eye);
    const cx = look.cheek ? (look.cheek === 2 ? 22 : 21) : 19;
    s.dots([[cx, hy + 4], [cx - 1, hy + 4]], C.blush);
    s.dot(look.cheek ? 23 : 21, hy + 5, C.mouth);
  }
  return s;
}

// ───────── 전 (종류마다 따로 그린 스프라이트) ─────────
// 동그랑땡: 둥글고 도톰한 고기전, 당근·파 조각 / 명태전: 길쭉하고 불규칙한 노란 생선전
// 산적: 햄·맛살·쪽파가 줄지어 꽂힌 길쭉한 꼬치전 + 나무 꼬치

const JEON_ART: Record<number, { rows: string[]; colors: Record<string, string> }> = {
  0: {
    rows: [
      '..eeee..',
      '.ebbYbe.',
      'ebYbgbbe',
      'ebbcbbbe',
      'ebbbbcbe',
      '.dbbbbd.',
      '..dddd..',
    ],
    colors: { e: '#8a5226', b: '#c98a3c', Y: '#e8b464', g: '#6f9e5a', c: '#e0703a', d: '#734320' },
  },
  1: {
    rows: [
      '...eeeeee..',
      '.eeyYYyyyee',
      'eyyYyywyyye',
      'eyyyyyyyye.',
      '.eeyyyyee..',
      '...eeee....',
    ],
    colors: { e: '#c48d36', y: '#f2cf6e', Y: '#fbe6a2', w: '#fff3d4' },
  },
  2: {
    rows: [
      '..eeeeeeee..',
      'seRRHHGGEEes',
      '.eRRHHGGEEe.',
      '..eeeeeeee..',
    ],
    colors: { e: '#c48d36', s: '#b98b55', R: '#dd6a5c', H: '#efb0ac', G: '#6f9e5a', E: '#f2cd62' },
  },
};

/**
 * 전 스프라이트. variant 0~5 = 뒤집기(×2) × 기울기(-,0,+) 조합으로
 * 하나하나 놓인 방향이 조금씩 달라 보이게 한다. pale = 아직 덜 익은 색.
 */
export function buildJeon(type: number, variant: number, pale = false): HTMLCanvasElement {
  const art = JEON_ART[type];
  const flip = variant % 2 === 1;
  const shear = [0, -0.5, 0.5][Math.floor(variant / 2) % 3];
  const h = art.rows.length;
  const w = art.rows[0].length;
  const extra = Math.ceil(Math.abs(shear) * h);
  const c = document.createElement('canvas');
  c.width = w + extra;
  c.height = h;
  const g = c.getContext('2d')!;
  art.rows.forEach((row, y) => {
    const off = Math.round((y - (h - 1) / 2) * shear + extra / 2);
    for (let x = 0; x < w; x++) {
      const ch = row[flip ? w - 1 - x : x];
      const col = art.colors[ch];
      if (!col) continue;
      g.fillStyle = pale ? mix(col, '#fff6dc', 0.35) : col;
      g.fillRect(x + off, y, 1, 1);
    }
  });
  return c;
}
