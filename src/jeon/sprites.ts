import type { SmugPose } from './logic';

// 캐릭터·음식 도트 스프라이트. 둥근 도형을 겹쳐 그린 뒤 윤곽선을 자동으로 넣어
// 손으로 찍은 도트처럼 깔끔한 윤곽을 만든다. (한 번만 만들어 두고 재사용)
//
// 캐릭터는 모두 머리가 크고 몸이 작은 2~2.5등신 SD 비율, 같은 픽셀 크기.
// 윤곽선은 검정이 아니라 각 부위 색을 어둡게 한 색(셀아웃)이라 부드럽다.
// 원근: 멀리 앉은 엄마 < 가장 가까운 아이 (어린이라 엄마보다 작음).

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
  /** 도형 좌표·크기 배율: 같은 그림을 비율을 유지한 채 작게 그릴 때 (윤곽선 두께는 그대로 1칸) */
  scale = 1;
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
  private S(v: number) {
    return v * this.scale;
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
    cx = this.S(cx);
    cy = this.S(cy);
    rx = Math.max(1, Math.round(this.S(rx)));
    ry = Math.max(1, Math.round(this.S(ry)));
    for (let dy = -ry; dy <= ry; dy++) {
      const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy / (ry + 0.5)) ** 2)));
      for (let dx = -hw; dx <= hw; dx++) this.put(cx + dx, cy + dy, this.pick(f, dx / Math.max(1, rx), dy / Math.max(1, ry)), z, line);
    }
    return this;
  }

  rect(x: number, y: number, w: number, h: number, f: Fill, z: number, line = true) {
    x = this.S(x);
    y = this.S(y);
    w = Math.max(1, Math.round(this.S(w)));
    h = Math.max(1, Math.round(this.S(h)));
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) this.put(x + i, y + j, this.pick(f, ((i + 0.5) / w) * 2 - 1, ((j + 0.5) / h) * 2 - 1), z, line);
    return this;
  }

  line(x0: number, y0: number, x1: number, y1: number, width: number, f: Fill, z: number, line = true) {
    [x0, y0, x1, y1] = [this.S(x0), this.S(y0), this.S(x1), this.S(y1)];
    width = Math.max(1, Math.round(this.S(width)));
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
    this.put(this.S(x), this.S(y), c, 99, false);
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
  // 아이: 연날리기 아이와 같은 색동저고리·분홍 치마, 양쪽 똥머리에 빨간 댕기
  kidHair: { base: '#3e302c', light: '#5c4943', shade: '#2e2320' },
  jacket: { base: '#8fb59a', light: '#a9caaf', shade: '#769c82' },
  skirt: { base: '#e7a0aa', light: '#f2bcc3', shade: '#d18592' },
  sole: '#6a5650',
  saekdong: ['#d9645a', '#f2d27a', '#6d8cc0'],
} as const;

// ───────── 엄마 (정면, 앉아서 전 부침) ─────────
// 머리 26×24 + 상반신 26×18. 하반신은 프라이팬 뒤에 가려진다.

/** 이모가 빠진 자리를 채우도록 엄마를 25% 크게 그린다 (같은 그림, 같은 도트 크기) */
export const MOM_SCALE = 1.25;
const ms = (v: number) => Math.round(v * MOM_SCALE);
/** 그림 좌표 (배율 적용 전) */
const MOM_RAW = { headW: 26, headH: 24, torsoW: 26, torsoH: 18, turnShift: 2 };
export const MOM_HEAD_W = ms(MOM_RAW.headW);
export const MOM_HEAD_H = ms(MOM_RAW.headH);
export const MOM_TORSO_W = ms(MOM_RAW.torsoW);
/** 머리와 상반신이 겹치는 위치 (머리 위쪽 기준) */
export const MOM_TORSO_Y = ms(19);
/** 머리 스프라이트 안 얼굴 기준점 (배율 적용). 고개를 돌리면 turn × turnShift칸 옮겨 그린다 */
export const MOM_FACE = { eyeY: ms(15), leftEye: ms(9), rightEye: ms(16) - 1, mouthX: ms(13), mouthY: ms(19), cheekY: ms(18), turnShift: ms(2) };
/** 상반신 안 어깨 위치 (팔 시작점) */
export const MOM_SHOULDER = { left: { x: ms(5), y: ms(7) }, right: { x: ms(20), y: ms(7) } };

/** turn: -1 화면 왼쪽으로 고개 · 0 정면 · 1 오른쪽 */
export function buildMomHead(turn: -1 | 0 | 1): PixelSprite {
  const f = turn * MOM_RAW.turnShift;
  const s = new PixelSprite(MOM_HEAD_W, MOM_HEAD_H);
  s.scale = MOM_SCALE;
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
  const s = new PixelSprite(MOM_TORSO_W, ms(MOM_RAW.torsoH));
  s.scale = MOM_SCALE;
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
  /** 집중 감시를 피한 뒤 시치미 떼는 모션 */
  smug: SmugPose | null;
  /** 시치미 모션의 2프레임 애니메이션 */
  frame: 0 | 1;
}
export const KID_W = 28;
export const KID_H = 28;

export function buildKid(look: KidLook): PixelSprite {
  const s = new PixelSprite(KID_W, KID_H);
  s.ox = 2; // 아래 좌표는 가로 24칸 기준
  const smug = look.smug;
  // 천장 보기: 고개를 젖혀 머리가 한 칸 위로
  const hy = look.down ? 11 : smug === 'lookUp' ? 8 : 9; // 머리 중심
  const by = look.down ? 1 : 0;
  const face = smug === 'whistle' || smug === 'lookUp' ? 'side' : look.face;
  // 무릎 꿇고 앉은 치마 + 발바닥 (발끝 톡톡: 오른발이 들썩)
  s.ellipse(12, 25, 10, 3, C.skirt, 0);
  s.ellipse(6, 27, 2, 1, C.sole, 1);
  s.ellipse(18, smug === 'toeTap' && look.frame ? 25 : 27, 2, 1, C.sole, 1);
  // 작은 몸통
  s.ellipse(12, 21 + by, 7, 4, C.jacket, 2);
  // 짧고 통통한 팔
  if (look.startled) {
    s.ellipse(3, 15, 2, 3, C.jacket, 3);
    s.ellipse(21, 15, 2, 3, C.jacket, 3);
    s.ellipse(3, 12, 1, 1, C.skin, 3);
    s.ellipse(21, 12, 1, 1, C.skin, 3);
  } else if (smug === 'handsBack') {
    // 손을 등 뒤로 모으고 딴청
    s.ellipse(8, 22, 2, 2, C.jacket, 3);
    s.ellipse(16, 22, 2, 2, C.jacket, 3);
    s.ellipse(11, 23, 1, 1, C.skin, 3.2);
    s.ellipse(13, 23, 1, 1, C.skin, 3.2);
  } else if (smug === 'scratch') {
    // 왼팔은 그대로, 오른손으로 머리 긁적
    s.ellipse(5, 22, 2, 3, C.jacket, 3);
    s.ellipse(6, 25, 1, 1, C.skin, 3);
    s.ellipse(20, hy + 1, 2, 3, C.jacket, 4.8);
    s.ellipse(19, hy - 3 + look.frame, 1, 1, C.skin, 4.9);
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
  if (face === 'side') {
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
  if (!look.startled && !smug) {
    C.saekdong.forEach((col, i) => {
      s.dot(5, 21 + by + i, col);
      s.dot(19, 21 + by + i, col);
    });
  }
  if (face === 'side') {
    if (smug === 'whistle') {
      // 눈 감고 입술 쭉 (휘파람)
      s.dots([[16, hy + 1], [17, hy + 1]], C.eye);
      s.dots([[19, hy + 3], [20, hy + 3]], C.blush);
      s.dots([[22, hy + 4], [22, hy + 5]], C.mouth);
    } else if (smug === 'lookUp') {
      // 천장을 올려다보는 눈 + 시치미 입
      s.dots([[18, hy - 1], [18, hy]], C.eye);
      s.dots([[19, hy + 3], [20, hy + 3]], C.blush);
      s.dot(20, hy + 5, C.mouth);
      s.dot(21, hy + 5, C.mouth);
    } else {
      // 작은 눈, 볼터치, 오물오물 입
      s.dot(17, hy + 1, C.eye);
      s.dot(17, hy, C.eye);
      const cx = look.cheek ? (look.cheek === 2 ? 22 : 21) : 19;
      s.dots([[cx, hy + 4], [cx - 1, hy + 4]], C.blush);
      s.dot(look.cheek ? 23 : 21, hy + 5, C.mouth);
    }
  }
  return s;
}

// ───────── 오빠 (서서 걸어 다님, 오른쪽을 향함, 22×34) ─────────
// 아이보다 조금 큰 장난꾸러기. 삐죽삐죽 짧은 머리, 파란 저고리, 얄미운 웃음.

export type OppaPose = 'walkA' | 'walkB' | 'point';
export const OPPA_W = 24;
export const OPPA_H = 34;

export function buildOppa(pose: OppaPose): PixelSprite {
  const s = new PixelSprite(OPPA_W, OPPA_H);
  const jacket = { base: '#7a98cc', light: '#97b2de', shade: '#6380b6' };
  const pants = { base: '#7b6a62', light: '#93827a', shade: '#655650' };
  const hair = { base: '#3a2c28', light: '#57443d', shade: '#2a1f1c' };
  // 다리 (걷기 2프레임)
  const stride = pose === 'walkA' ? 2 : pose === 'walkB' ? -2 : 0;
  s.rect(8 + stride, 27, 3, 5, pants, 0);
  s.rect(13 - stride, 27, 3, 5, pants, 0);
  s.rect(7 + stride, 32, 4, 2, '#5a4640', 0.5);
  s.rect(13 - stride, 32, 4, 2, '#5a4640', 0.5);
  // 몸
  s.ellipse(12, 23, 6, 5, jacket, 1);
  // 팔: 걷기 땐 흔들고, 고자질할 땐 아이 쪽(앞)을 손가락으로 가리킴
  if (pose === 'point') {
    s.line(15, 21, 21, 20, 3, jacket, 2);
    s.ellipse(22, 20, 1, 1, C.skin, 2.5);
    s.rect(23, 19, 1, 1, C.skin, 2.6);
    s.ellipse(8, 23, 2, 3, jacket, 0.8);
  } else {
    s.ellipse(8 - stride / 2, 23, 2, 3, jacket, 0.8);
    s.ellipse(16 + stride / 2, 23, 2, 3, jacket, 2);
  }
  // 큰 머리 (옆을 향한 3/4 얼굴)
  s.ellipse(12, 10, 10, 9, C.skin, 3);
  s.ellipse(10, 6, 10, 6, hair, 4);
  // 삐죽삐죽 앞머리
  for (const [hx, hy] of [[4, 4], [8, 1], [13, 1], [18, 3], [3, 9]] as const) s.ellipse(hx, hy, 2, 2, hair, 4);
  s.ellipse(5, 11, 2, 2, C.skin, 3.5); // 귀
  s.softOutline();
  // 얄미운 표정: 실눈 웃음, 씩 웃는 입, 볼터치
  s.dots([[14, 10], [15, 9], [16, 10]], C.eye);
  s.dots([[19, 10], [20, 9], [21, 10]], C.eye);
  s.dots([[15, 14], [16, 15], [17, 15], [18, 15], [19, 14]], '#8a3a34');
  s.dot(17, 14, '#ffffff');
  s.dots([[13, 13], [21, 13]], C.blush);
  s.dots([[8, 3], [9, 2], [12, 2]], hair.light);
  return s;
}

// ───────── 전 (종류마다 따로 그린 스프라이트, JEON_TYPES 순서) ─────────
// 같은 도형에 색만 바꾸지 않고, 종류마다 실제 음식의 모양을 살렸다.

const EGG = { e: '#c48d36', y: '#f2cf6e', Y: '#fbe6a2' };
const JEON_ART: Record<number, { rows: string[]; colors: Record<string, string> }> = {
  // 애호박전: 초록 껍질 테두리 + 노란 속, 씨 자국
  0: {
    rows: ['..gggg..', '.gyYyyg.', 'gyywyyyg', 'gyyyywyg', '.gyyyyg.', '..gggg..'],
    colors: { g: '#5f9447', y: '#eed784', Y: '#faeebd', w: '#fff8dc' },
  },
  // 동태전: 불규칙한 사각형의 노릇한 생선전, 하얀 살결
  1: {
    rows: ['.eeeeee.', 'eyYYyyye', 'eyywyyye', 'eyyyywe.', '.eeeeee.'],
    colors: { ...EGG, w: '#fff3d4' },
  },
  // 동그랑땡: 작고 둥근 황금빛 고기전, 당근·파 조각
  2: {
    rows: ['.eeee.', 'ebYbbe', 'ebgbce', 'ebbcbe', '.dddd.'],
    colors: { e: '#8a5226', b: '#c98a3c', Y: '#e8b464', g: '#6f9e5a', c: '#e0703a', d: '#734320' },
  },
  // 꼬치전: 맛살·햄·쪽파·계란·버섯이 나란히, 양끝 나무 꼬치
  3: {
    rows: ['.eeeeeeeeee.', 'seRRHHGGEEMs', '.eRRHHGGEEe.', '..eeeeeeee..'],
    colors: { e: '#c48d36', s: '#b98b55', R: '#dd6a5c', H: '#efb0ac', G: '#6f9e5a', E: '#f2cd62', M: '#9a7a5c' },
  },
  // 김치전: 붉은 주황빛의 넓적하고 울퉁불퉁한 전, 김치 조각과 바삭한 가장자리
  4: {
    rows: ['..ccrcc...', '.cOoKoorc.', 'cOoooKoOrc', 'cookOooKoc', '.cOooooOc.', '..cccrcc..'],
    colors: { c: '#b4512e', r: '#d9784a', O: '#f09a5a', o: '#e57e45', K: '#c23b2c' },
  },
  // 감자전: 노릇노릇 둥글고 바삭한 감자전, 레이스처럼 얇은 가장자리
  5: {
    rows: ['.l.llll.l.', 'llbbYbbbll', 'lbYybyybbl', 'lbbyyYybbl', 'llbbybbbll', '.l.llll.l.'],
    colors: { l: '#d9a04a', b: '#e6b85e', Y: '#fbe7a8', y: '#f3d282' },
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
