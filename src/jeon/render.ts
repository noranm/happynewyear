// 한옥 안방의 명절 풍경을 저해상도 캔버스(가로 112칸)에 도트로 그린 뒤 CSS로 확대한다.
// 비스듬히 위에서 내려다본 3/4 시점: 병풍 앞에 앉은 엄마 → 기름 두른 넓은 튀김팬
// → 바로 앞 전 소쿠리 → 소쿠리 앞에 쪼그려 앉은 아이. (가림막이 되는 사람은 없다)
// 엄마 자세·시선, 소쿠리의 전은 모두 logic.ts 값을 그대로 그린다.

import { BASKET, MOM, WORLD, JEON_TYPES } from './constants';
import { isEating, isFocus, isMouthFull, nearestSlot, type Sim } from './logic';
import {
  buildJeon,
  buildKid,
  buildMomHead,
  buildMomTorso,
  buildOppa,
  C,
  KID_H,
  KID_W,
  mix,
  MOM_FACE,
  MOM_HEAD_W,
  MOM_SHOULDER,
  MOM_TORSO_W,
  MOM_TORSO_Y,
  OPPA_H,
  OPPA_W,
  type KidLook,
  type OppaPose,
} from './sprites';

export const LOGICAL_WIDTH = WORLD.WIDTH;

const P = {
  wall: '#efe4cf',
  wallShade: '#e2d4ba',
  beam: '#7a5240',
  beamDark: '#5e3d30',
  hanji: '#fbf3dc',
  hanjiWarm: '#f7e3b4',
  lattice: '#a87a5c',
  floor: '#c48d5a',
  floorLight: '#d09c69',
  floorLine: '#a06d45',
  paper: '#efebe0',
  paperShadow: 'rgba(90,60,40,0.18)',
  newsText: '#c3bcae',
  newsHead: '#8f877b',
  newsPhoto: '#a9a296',
  ink: '#3b3149',
  outline: '#5a4038',
  skin: C.skin.base,
  panRim: '#3d3b45',
  panRimLight: '#55535e',
  panFront: '#2c2b32',
  steel: '#cfd2d9',
  wood: '#b98b55',
  bowl: '#f6f1e7',
  bowlShade: '#ddd3c2',
  egg: '#f2c84a',
  eggLight: '#f8dc7c',
  flour: '#fbf8f0',
  basket: '#d2aa6c',
  basketLight: '#e4c48c',
  basketDark: '#a67c45',
  towel: '#fbf8f2',
  towelFold: '#e6dfd2',
  red: '#d9645a',
  yellow: '#f2d27a',
  white: '#ffffff',
  sky: '#cdd8e6',
  skyLow: '#e0e7f0',
  snow: '#f7f9fc',
  roof: '#5d6680',
  screen: '#f4ead2',
  screenFrame: '#8a5a3a',
} as const;

const GLYPH_EX = ['#', '#', '#', '#', '.', '#'];
const GLYPH_NOTE = ['..##', '..#.', '..#.', '###.', '##..'];
const GLYPH_NOTE2 = ['.###', '.#.#', '.#.#', '##.#', '##..'];

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string }
interface Steam { x: number; y: number; life: number; phase: number }

/** 기름을 넉넉히 두른 넓고 얕은 튀김팬 (비스듬히 놓임: 가까운 줄일수록 왼쪽으로 밀림) */
const PAN = { W: 78, H: 24, FAR_X: 22, SKEW: -0.3 };

/** 팬 위에서 지져지는 전: u = 가로 비율, r = 줄. 같은 종류끼리 가까이. cook = 익기 시작한 시점 */
const PAN_JEON = [
  { t: 0, u: 0.1, r: 7, v: 0, cook: 0 },
  { t: 0, u: 0.2, r: 8, v: 3, cook: 2.2 },
  { t: 1, u: 0.12, r: 16, v: 1, cook: 1.1 },
  { t: 1, u: 0.25, r: 17, v: 2, cook: 3.4 },
  { t: 2, u: 0.38, r: 7, v: 0, cook: 0.6 },
  { t: 2, u: 0.48, r: 8, v: 3, cook: 2.9 },
  { t: 3, u: 0.44, r: 16, v: 4, cook: 1.7 },
  { t: 4, u: 0.66, r: 7, v: 0, cook: 3.9 },
  { t: 4, u: 0.75, r: 12, v: 1, cook: 0.3 },
  { t: 5, u: 0.67, r: 17, v: 2, cook: 2.5 },
  { t: 5, u: 0.86, r: 9, v: 5, cook: 1.4 },
  { t: 3, u: 0.86, r: 16, v: 3, cook: 3.1 },
] as const;
/** 엄마가 뒤집는 전 순서 (팔이 늘어나지 않도록 엄마 앞쪽 전만) */
const MOM_FLIPS = [4, 6, 5, 7, 4, 3, 6, 5];
/** 덜 익은 색 → 노릇한 색으로 바뀌는 주기 */
const FRY_CYCLE = 4.5;

/** 아래(가장 가까운 아이)부터 쌓아 올려 원근 순서를 고정한다. 남는 높이는 벽으로 간다. */
export function sceneLayout(H: number) {
  const extra = Math.max(0, H - 172);
  // 아이가 화면 맨 앞 (가장 가까움): 소쿠리를 향해 무릎 꿇고 앉은 비스듬한 뒷모습
  const kidFeet = H - 5 - Math.round(extra * 0.05);
  const kidTop = kidFeet - KID_H;
  // 아이 바로 앞에 소쿠리: 아이 머리가 소쿠리 앞쪽 테두리에 살짝 겹친다
  const basketY = kidTop + 12 - BASKET.RY - Math.round(extra * 0.04);
  // 소쿠리 너머로 팬, 그 너머에 엄마
  const panTop = basketY - BASKET.RY - (PAN.H + 3) + 7 - Math.round(extra * 0.04);
  const panY = panTop + PAN.H / 2;
  const momTop = panTop - 44;
  return { kidFeet, kidTop, basketY, panY, panTop, momTop, wallBottom: momTop + 22 };
}
type Layout = ReturnType<typeof sceneLayout>;

/** 신문지 한 장: 원점 o에서 u·v 두 변으로 펼친 평행사변형 (각자 다른 각도) */
interface Sheet { ox: number; oy: number; ux: number; uy: number; vx: number; vy: number; seed: number }

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  W = LOGICAL_WIDTH;
  H = 180;
  private bg: HTMLCanvasElement | null = null;
  private momHeads = { [-1]: buildMomHead(-1).toCanvas(), 0: buildMomHead(0).toCanvas(), 1: buildMomHead(1).toCanvas() } as Record<-1 | 0 | 1, HTMLCanvasElement>;
  private momTorso = buildMomTorso().toCanvas();
  private kidCache = new Map<string, HTMLCanvasElement>();
  private jeonCache = new Map<string, HTMLCanvasElement>();
  private oppaSprites = { walkA: buildOppa('walkA').toCanvas(), walkB: buildOppa('walkB').toCanvas(), point: buildOppa('point').toCanvas() } as Record<OppaPose, HTMLCanvasElement>;
  private particles: Particle[] = [];
  private steam: Steam[] = [];
  private bubbles: { x: number; y: number; life: number; size: number }[] = [];
  private lastClock = 0;
  private flash = 0;
  private win = { x: 6, y: 4, w: 30, h: 30 };

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  private kidSprite(look: KidLook) {
    const key = `${look.pose}|${look.frame}`;
    let c = this.kidCache.get(key);
    if (!c) this.kidCache.set(key, (c = buildKid(look).toCanvas()));
    return c;
  }
  private jeonSprite(type: number, variant: number, pale = false) {
    const key = `${type}|${variant}|${pale}`;
    let c = this.jeonCache.get(key);
    if (!c) this.jeonCache.set(key, (c = buildJeon(type, variant, pale)));
    return c;
  }
  /** 전 한 개를 (x, y) 중심에 */
  private jeon(type: number, x: number, y: number, variant = 0, pale = false) {
    const s = this.jeonSprite(type, variant, pale);
    this.ctx.drawImage(s, Math.round(x - s.width / 2), Math.round(y - s.height / 2));
  }

  resize(cssW: number, cssH: number) {
    const H = Math.max(168, Math.min(300, Math.round((LOGICAL_WIDTH * cssH) / Math.max(1, cssW))));
    if (H === this.H && this.bg) return;
    this.H = H;
    this.canvas.width = this.W;
    this.canvas.height = H;
    this.ctx.imageSmoothingEnabled = false;
    this.bg = this.buildBackground();
  }

  // ───────── DOM 오버레이용 좌표 (화면 비율) ─────────
  kidFrac(sim: Sim) {
    return { x: sim.kid.x / this.W, y: (sceneLayout(this.H).kidFeet - KID_H - 4) / this.H };
  }
  momHeadFrac(sim: Sim) {
    return { x: (MOM.BASE_X + sim.mom.lean) / this.W, y: (sceneLayout(this.H).momTop + sim.mom.rise - 2) / this.H };
  }
  /** 오빠 머리 위 (말풍선 자리) */
  oppaFrac(sim: Sim) {
    return { x: sim.oppa.x / this.W, y: (sceneLayout(this.H).kidFeet - OPPA_H - 6) / this.H };
  }

  burst(kind: 'grab' | 'swallow' | 'caught' | 'crunch', x: number) {
    const L = sceneLayout(this.H);
    if (kind === 'grab' || kind === 'crunch') {
      const n = kind === 'crunch' ? 9 : 5;
      for (let i = 0; i < n; i++)
        this.particles.push({ x, y: L.basketY - 2, vx: (Math.random() - 0.5) * (kind === 'crunch' ? 30 : 16), vy: -6 - Math.random() * 10, life: 0.45, color: i % 2 ? '#e8b464' : '#fbe6a2' });
    } else if (kind === 'swallow') {
      const y = L.kidFeet - KID_H + 2;
      for (let i = 0; i < 5; i++)
        this.particles.push({ x: x + (Math.random() - 0.5) * 12, y, vx: (Math.random() - 0.5) * 10, vy: -14 - Math.random() * 6, life: 0.5, color: '#fff1b8' });
    } else {
      this.flash = 0.22;
    }
  }

  // ───────── 도형 도우미 ─────────

  private ellipseOn(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, col: string) {
    g.fillStyle = col;
    for (let dy = -ry; dy <= ry; dy++) {
      const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy / (ry + 0.5)) ** 2)));
      g.fillRect(Math.round(cx - hw), Math.round(cy + dy), hw * 2 + 1, 1);
    }
  }
  private ell(cx: number, cy: number, rx: number, ry: number, col: string) {
    this.ellipseOn(this.ctx, cx, cy, rx, ry, col);
  }
  private R(x: number, y: number, w: number, h: number, col: string) {
    this.ctx.fillStyle = col;
    this.ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }
  private lineOn(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, w: number, col: string) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    g.fillStyle = col;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      g.fillRect(Math.round(x0 + (x1 - x0) * t - w / 2), Math.round(y0 + (y1 - y0) * t - w / 2), w, w);
    }
  }
  private line(x0: number, y0: number, x1: number, y1: number, w: number, col: string) {
    this.lineOn(this.ctx, x0, y0, x1, y1, w, col);
  }
  /** 짧고 통통한 팔: 어깨 → 손 */
  private arm(x0: number, y0: number, x1: number, y1: number, w: number, col: string) {
    this.line(x0, y0, x1, y1, w + 2, mix(col, '#3b2620', 0.6));
    this.line(x0, y0, x1, y1, w, col);
    this.ell(x1, y1, 2, 1, mix(P.skin, '#3b2620', 0.55));
    this.R(x1 - 1, y1, 3, 1, P.skin);
    this.R(x1, y1 - 1, 1, 1, P.skin);
  }
  private glyph(rows: readonly string[], x: number, y: number, col: string) {
    this.ctx.fillStyle = col;
    rows.forEach((r, dy) => {
      for (let dx = 0; dx < r.length; dx++) if (r[dx] === '#') this.ctx.fillRect(x + dx, y + dy, 1, 1);
    });
  }
  private bubble(cx: number, top: number, rows: readonly string[], fill: string, ink: string) {
    const w = rows[0].length + 6;
    const h = rows.length + 5;
    const x = Math.round(cx - w / 2);
    this.R(x, top, w, h, P.ink);
    this.R(x + 1, top + 1, w - 2, h - 2, fill);
    this.R(cx - 1, top + h, 3, 1, P.ink);
    this.R(cx, top + h + 1, 1, 1, P.ink);
    this.glyph(rows, x + 3, top + 2, ink);
  }

  // ───────── 정적 배경 ─────────

  private sheets(L: Layout): Sheet[] {
    const p = L.panY;
    const b = L.basketY;
    return [
      { ox: 10, oy: p - 19, ux: 64, uy: -5, vx: 6, vy: 36, seed: 1 }, // 팬 왼쪽 밑
      { ox: 58, oy: p - 21, ux: 50, uy: 4, vx: -3, vy: 38, seed: 2 }, // 팬 오른쪽 밑
      { ox: 4, oy: b - 18, ux: 56, uy: 6, vx: 2, vy: 26, seed: 3 }, // 소쿠리 왼쪽 밑
      { ox: 54, oy: b - 14, ux: 54, uy: -4, vx: -1, vy: 24, seed: 4 }, // 소쿠리 오른쪽 밑
    ];
  }

  /** 신문지 한 장: 그림자 → 종이 → 제목·사진·기사 줄 (종이 방향을 따라 기울어짐) */
  private drawSheet(g: CanvasRenderingContext2D, s: Sheet) {
    const det = s.ux * s.vy - s.uy * s.vx;
    const xs = [s.ox, s.ox + s.ux, s.ox + s.vx, s.ox + s.ux + s.vx];
    const ys = [s.oy, s.oy + s.uy, s.oy + s.vy, s.oy + s.uy + s.vy];
    const lenU = Math.hypot(s.ux, s.uy);
    const lenV = Math.hypot(s.vx, s.vy);
    const local = (x: number, y: number) => {
      const dx = x - s.ox;
      const dy = y - s.oy;
      return [(dx * s.vy - dy * s.vx) / det, (s.ux * dy - s.uy * dx) / det];
    };
    for (let pass = 0; pass < 2; pass++) {
      const off = pass === 0 ? 1 : 0;
      for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)) + 1; y++) {
        for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)) + 1; x++) {
          const [a, b] = local(x - off, y - off);
          if (a < 0 || a > 1 || b < 0 || b > 1) continue;
          if (pass === 0) {
            g.fillStyle = P.paperShadow;
            g.fillRect(x, y, 1, 1);
            continue;
          }
          const ua = a * lenU;
          const vb = b * lenV;
          let col: string = P.paper;
          const margin = ua < 3 || ua > lenU - 3 || vb < 2 || vb > lenV - 2;
          if (!margin) {
            if (vb > 3 && vb < 5 && ua < lenU * 0.55) col = P.newsHead;
            else if (ua > lenU * 0.68 && ua < lenU - 4 && vb > 7 && vb < 15) col = (Math.floor(ua) + Math.floor(vb)) % 3 ? P.newsPhoto : '#bcb5a8';
            else if (vb > 7 && Math.floor(vb) % 3 === 0) {
              const colW = 16;
              const inCol = Math.floor(ua) % colW;
              const lineEnd = colW - 3 - Math.floor(hash(Math.floor(vb) * 7 + Math.floor(ua / colW) + s.seed * 31) * 5);
              if (inCol < lineEnd && !(ua > lenU * 0.66 && vb < 16)) col = P.newsText;
            }
          }
          g.fillStyle = col;
          g.fillRect(x, y, 1, 1);
        }
      }
    }
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      g.fillStyle = 'rgba(150,140,125,0.35)';
      g.fillRect(Math.round(s.ox + s.ux * 0.5 + s.vx * t), Math.round(s.oy + s.uy * 0.5 + s.vy * t), 1, 1);
    }
  }

  private bowl(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, fill: string, shine: string) {
    this.ellipseOn(g, cx + 1, cy + 2, rx, ry, P.paperShadow);
    this.ellipseOn(g, cx, cy + 2, rx, ry, P.outline);
    this.ellipseOn(g, cx, cy + 2, rx - 1, ry - 1, P.bowlShade);
    this.ellipseOn(g, cx, cy, rx, ry, P.outline);
    this.ellipseOn(g, cx, cy, rx - 1, ry - 1, P.bowl);
    this.ellipseOn(g, cx, cy, rx - 2, ry - 1, fill);
    g.fillStyle = shine;
    g.fillRect(cx - Math.round(rx / 3), cy - 1, Math.max(1, Math.round(rx / 3)), 1);
  }

  private plate(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number) {
    this.ellipseOn(g, cx + 1, cy + 1, rx, ry, P.paperShadow);
    this.ellipseOn(g, cx, cy, rx, ry, P.outline);
    this.ellipseOn(g, cx, cy, rx - 1, ry - 1, '#7f9cc8');
    this.ellipseOn(g, cx, cy, rx - 2, ry - 1, P.bowl);
  }

  private buildBackground(): HTMLCanvasElement {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    const L = sceneLayout(H);
    const R = (x: number, y: number, w: number, h: number, col: string) => {
      g.fillStyle = col;
      g.fillRect(Math.round(x), Math.round(y), w, h);
    };

    // ── 벽 ──
    R(0, 0, W, L.wallBottom, P.wall);
    R(0, L.wallBottom - 4, W, 4, P.wallShade);
    // 왼쪽: 활짝 연 창 너머 눈 오는 마당
    const wy = 5;
    const wh = Math.max(16, Math.min(40, L.wallBottom - 16));
    this.win = { x: 6, y: wy, w: 30, h: wh };
    R(4, wy - 2, 34, wh + 4, P.beam);
    for (let y = 0; y < wh; y++) {
      g.fillStyle = mix(P.sky, P.skyLow, y / wh);
      g.fillRect(6, wy + y, 30, 1);
    }
    for (let x = 0; x < 30; x++) {
      const hy = Math.round(wh * 0.55 + Math.sin(x * 0.25) * 2);
      R(6 + x, wy + hy, 1, wh - hy, '#e9eef5');
    }
    const roofY = wy + Math.round(wh * 0.68);
    R(6, roofY, 30, 3, P.roof);
    R(6, roofY - 1, 30, 1, P.snow);
    R(6, roofY + 3, 30, wh - Math.round(wh * 0.68) - 3, P.snow);
    for (let x = 6; x < 36; x += 3) R(x, roofY + 2, 1, 1, '#4a5269');
    R(27, wy, 9, wh, P.hanji);
    g.fillStyle = P.lattice;
    for (let ly = wy + 3; ly < wy + wh; ly += 4) g.fillRect(27, ly, 9, 1);
    for (let lx = 29; lx < 36; lx += 3) g.fillRect(lx, wy, 1, wh);
    R(26, wy, 1, wh, P.beam);

    // 엄마 뒤: 꽃과 새를 그린 여섯 폭 병풍
    const sx0 = 42;
    const sw = 64;
    const sTop = Math.max(6, L.wallBottom - 46);
    const sh = L.wallBottom - sTop + 6;
    R(sx0 - 1, sTop - 1, sw + 2, sh + 1, P.screenFrame);
    for (let i = 0; i < 6; i++) {
      const px = sx0 + i * Math.floor(sw / 6);
      const pw = Math.floor(sw / 6) - 1;
      R(px, sTop, pw, sh, i % 2 ? P.screen : '#f7efd9');
      R(px, sTop, pw, 2, '#d9c7a0');
      R(px, sTop + sh - 3, pw, 3, '#d9c7a0');
    }
    // 매화 가지와 새
    g.fillStyle = '#6b4a3a';
    for (let i = 0; i < 46; i++) {
      const x = sx0 + 4 + i;
      const y = sTop + 10 + Math.round(Math.sin(i * 0.18) * 4 + i * 0.12);
      g.fillRect(x, y, 1, 1);
      if (i % 9 === 4) {
        g.fillStyle = '#e88a96';
        g.fillRect(x - 1, y - 2, 3, 2);
        g.fillStyle = '#f7c0c8';
        g.fillRect(x, y - 2, 1, 1);
        g.fillStyle = '#6b4a3a';
      }
    }
    R(sx0 + 46, sTop + 6, 4, 3, '#5d7bb0');
    R(sx0 + 49, sTop + 6, 2, 1, '#f2d27a');
    // 기둥·보
    R(0, 0, W, 2, P.beamDark);
    R(0, 0, 3, L.wallBottom, P.beam);
    R(W - 3, 0, 3, L.wallBottom, P.beam);
    R(0, L.wallBottom - 1, W, 2, P.beamDark);

    // ── 마루 ──
    for (let y = L.wallBottom + 1; y < H; y++) {
      const row = Math.floor((y - L.wallBottom) / 6);
      g.fillStyle = (y - L.wallBottom) % 6 === 0 ? P.floorLine : row % 2 ? P.floor : P.floorLight;
      g.fillRect(0, y, W, 1);
    }
    g.fillStyle = P.floorLine;
    for (let row = 0; row < 60; row++) {
      const y = L.wallBottom + 1 + row * 6;
      if (y >= H) break;
      const off = Math.round(hash(row) * 40);
      for (let x = off; x < W; x += 46) g.fillRect(x, y, 1, 6);
    }
    for (let y = L.wallBottom + 1; y < L.wallBottom + 70 && y < H; y++) {
      const t = y - L.wallBottom;
      g.fillStyle = 'rgba(255,246,222,0.12)';
      g.fillRect(Math.round(6 + t * 0.55), y, 24, 1);
    }

    // ── 신문지 여러 장 ──
    for (const s of this.sheets(L)) this.drawSheet(g, s);

    // ── 프라이팬 주변 소품 ──
    const p = L.panY;
    // 엄마 왼쪽: 밀가루 접시 + 계란물 그릇·젓가락
    this.plate(g, 11, p - 8, 8, 3);
    this.ellipseOn(g, 11, p - 9, 4, 2, P.flour);
    this.bowl(g, 10, p + 6, 7, 3, P.egg, P.eggLight);
    this.lineOn(g, 3, p + 2, 17, p + 1, 1, '#8a5a3a');
    this.lineOn(g, 4, p + 3, 18, p + 3, 1, '#8a5a3a');
    // 엄마 오른쪽: 아직 부치지 않은 전 재료 쟁반
    this.plate(g, 102, p - 7, 9, 4);
    for (const [x, y] of [[98, p - 8], [102, p - 9], [100, p - 6]]) {
      this.ellipseOn(g, x, y, 2, 1, '#f5e7de');
    }
    for (const [x, y] of [[105, p - 7], [104, p - 5]]) this.ellipseOn(g, x, y, 2, 1, '#d9908a');
    // 오른쪽 앞: 여분의 간장 종지 + 꽃무늬 키친타월
    this.bowl(g, 104, p + 9, 5, 2, '#5a3a2a', '#8a6a5a');
    const tx = 98;
    const ty = L.basketY - 26;
    R(tx - 1, ty - 1, 11, 13, P.outline);
    R(tx, ty, 9, 11, P.towel);
    R(tx + 6, ty, 3, 11, '#e9e2d6');
    g.fillStyle = '#f4b8c6';
    for (const [fx, fy] of [[tx + 2, ty + 3], [tx + 4, ty + 7]]) g.fillRect(fx, fy, 1, 1);
    this.ellipseOn(g, tx + 4, ty - 1, 4, 1, P.outline);
    R(tx + 1, ty - 1, 7, 1, P.towel);
    R(tx + 3, ty - 1, 2, 1, '#a08a78');
    return c;
  }

  // ───────── 프레임 ─────────

  draw(sim: Sim) {
    const { ctx, W, H } = this;
    if (!this.bg) return;
    const dt = Math.max(0, Math.min(0.05, sim.clock - this.lastClock));
    this.lastClock = sim.clock;
    const L = sceneLayout(H);
    if (this.flash > 0 && !sim.paused) this.flash -= dt;

    ctx.drawImage(this.bg, 0, 0);
    this.drawWindowSnow(sim);
    const face = this.drawMom(sim, L);
    this.drawPan(sim, L, dt);
    this.drawMomArms(sim, L);
    this.drawSteam(sim, L, dt);
    this.drawFocusLight(sim, L, face);
    this.drawBasket(sim, L);
    this.drawOppa(sim, L);
    this.drawKid(sim, L);
    this.drawKidEffects(sim, L);
    this.drawParticles(dt, sim.paused);
    this.drawSignals(sim, face);

    if (this.flash > 0) {
      ctx.fillStyle = `rgba(200,87,79,${(this.flash * 1.4).toFixed(2)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  private drawWindowSnow(sim: Sim) {
    const { x, y, h } = this.win;
    this.ctx.fillStyle = P.snow;
    for (let i = 0; i < 14; i++) {
      const sp = 4 + hash(i + 5) * 5;
      const fy = (hash(i + 20) * h + sim.clock * sp) % h;
      const fx = (hash(i + 40) * 19 + Math.sin(sim.clock * 0.8 + i) * 1.5 + 19) % 20;
      this.ctx.fillRect(x + Math.round(fx), y + Math.round(fy), 1, 1);
    }
  }

  private momState(sim: Sim) {
    return sim.phase === 'play' || (sim.phase === 'end' && sim.gameOver) ? sim.mom.state : 'cook';
  }

  private momPose(sim: Sim, L: Layout) {
    const m = sim.mom;
    const shake = m.state === 'angry' && m.t < 0.6 ? (Math.floor(sim.clock * 30) % 2 ? 1 : -1) : 0;
    const nod = this.momState(sim) === 'cook' ? Math.floor(sim.clock / 0.65) % 2 : 0;
    const headX = Math.round(MOM.BASE_X + m.lean - MOM_HEAD_W / 2) + shake;
    const headY = Math.round(L.momTop + m.rise) + nod;
    const torsoX = Math.round(MOM.BASE_X + m.lean * 0.55 - MOM_TORSO_W / 2) + shake;
    const torsoY = Math.round(L.momTop + m.rise * 0.8) + MOM_TORSO_Y;
    return { headX, headY, torsoX, torsoY };
  }

  /**
   * 엄마: 평소엔 팬을 내려다보며 전을 부친다. 의심도가 높을수록 표정이 굳어진다 (후반부 힌트).
   * 집중 감시 예고: 뒤집개 멈춤 → 수상한 표정 → 상체 들기.
   */
  private drawMom(sim: Sim, L: Layout) {
    const { ctx } = this;
    const m = sim.mom;
    const state = this.momState(sim);
    const { headX, headY, torsoX, torsoY } = this.momPose(sim, L);
    const turn: -1 | 0 | 1 = state === 'cook' || state === 'focusStop' || state === 'focusSuspect' ? 0 : m.gaze < -0.3 ? -1 : m.gaze > 0.3 ? 1 : 0;
    ctx.drawImage(this.momTorso, torsoX, torsoY);
    ctx.drawImage(this.momHeads[turn], headX, headY);

    const f = turn * MOM_FACE.turnShift;
    const ink = C.eye;
    const ey = headY + MOM_FACE.eyeY;
    const lx = headX + MOM_FACE.leftEye + f;
    const rx = headX + MOM_FACE.rightEye + f;
    const mx = headX + MOM_FACE.mouthX + f;
    const my = headY + MOM_FACE.mouthY;
    const cy = headY + MOM_FACE.cheekY;
    const side = m.gaze < -0.15 ? -1 : m.gaze > 0.15 ? 1 : 0;
    const dotEyes = (dir: number, tall = 2) => {
      const o = dir < 0 ? 0 : dir > 0 ? 1 : 0;
      this.R(lx + o, ey - 1, 1, tall, ink);
      this.R(rx + o, ey - 1, 1, tall, ink);
      if (dir === 0) {
        this.R(lx + 1, ey - 1, 1, tall, ink);
        this.R(rx + 1, ey - 1, 1, tall, ink);
      }
    };
    const level = sim.suspicion >= 70 ? 2 : sim.suspicion >= 35 ? 1 : 0;

    if (state !== 'angry') {
      this.R(lx - 2, cy, 2, 1, C.blush);
      this.R(rx + 2, cy, 2, 1, C.blush);
    }
    switch (state) {
      case 'cook':
        if (level === 0) {
          // 팬을 내려다보는 웃는 눈
          this.R(lx, ey, 2, 1, ink);
          this.R(rx, ey, 2, 1, ink);
          this.R(lx - 1, ey - 1, 1, 1, ink);
          this.R(rx + 2, ey - 1, 1, 1, ink);
          this.R(mx, my, 1, 1, C.mouth);
        } else if (level === 1) {
          // 무슨 소리지? 한쪽 눈썹이 살짝
          this.R(lx, ey, 2, 1, ink);
          this.R(rx, ey, 2, 1, ink);
          this.R(rx, ey - 3, 2, 1, ink);
          this.R(mx - 1, my, 2, 1, C.mouth);
        } else {
          // 수상하다: 실눈 + 찌푸린 눈썹 + 굳은 입
          this.R(lx, ey, 2, 1, ink);
          this.R(rx, ey, 2, 1, ink);
          this.R(lx, ey - 3, 1, 1, ink);
          this.R(lx + 1, ey - 2, 1, 1, ink);
          this.R(rx + 1, ey - 3, 1, 1, ink);
          this.R(rx, ey - 2, 1, 1, ink);
          this.R(mx - 1, my, 3, 1, C.mouth);
        }
        break;
      case 'focusStop':
        dotEyes(0);
        this.R(mx, my, 1, 1, C.mouth);
        break;
      case 'focusSuspect':
        this.R(lx, ey, 2, 1, ink);
        this.R(rx, ey, 2, 1, ink);
        this.R(rx, ey - 3, 2, 1, ink);
        this.R(lx, ey - 2, 2, 1, ink);
        this.R(mx - 1, my, 3, 1, C.mouth);
        break;
      case 'react':
        dotEyes(side, 3);
        this.R(lx, ey - 4, 2, 1, ink);
        this.R(rx, ey - 4, 2, 1, ink);
        this.R(mx, my - 1, 1, 2, '#8a3a34');
        break;
      case 'focusRise':
      case 'focusSweep':
        dotEyes(side, 3);
        this.R(mx, my, 1, 1, C.mouth);
        break;
      case 'focusStare':
        dotEyes(side, 2);
        this.R(lx, ey - 3, 1, 1, ink);
        this.R(lx + 1, ey - 2, 1, 1, ink);
        this.R(rx + 1, ey - 3, 1, 1, ink);
        this.R(rx, ey - 2, 1, 1, ink);
        this.R(mx - 1, my, 3, 1, C.mouth);
        break;
      default:
        this.R(lx - 1, ey - 3, 1, 1, ink);
        this.R(lx, ey - 2, 2, 1, ink);
        this.R(rx, ey - 2, 2, 1, ink);
        this.R(rx + 2, ey - 3, 1, 1, ink);
        this.R(lx, ey, 2, 1, ink);
        this.R(rx, ey, 2, 1, ink);
        this.R(mx - 1, my - 1, 3, 2, '#8a3a34');
        this.R(lx - 3, cy - 1, 2, 2, P.red);
        this.R(rx + 3, cy - 1, 2, 2, P.red);
    }
    return { x: headX + MOM_HEAD_W / 2, top: headY, eyeY: ey };
  }

  private panRowX(r: number) {
    return PAN.FAR_X + Math.round(r * PAN.SKEW);
  }
  private panPoint(u: number, r: number, L: Layout) {
    return { x: this.panRowX(r) + u * PAN.W, y: L.panTop + r };
  }

  private drawMomArms(sim: Sim, L: Layout) {
    const { headY, torsoX, torsoY } = this.momPose(sim, L);
    const ls = { x: torsoX + MOM_SHOULDER.left.x, y: torsoY + MOM_SHOULDER.left.y };
    const rs = { x: torsoX + MOM_SHOULDER.right.x, y: torsoY + MOM_SHOULDER.right.y };
    const state = this.momState(sim);
    const sleeve = C.blouse.base;
    const rimY = L.panTop + 1;
    if (state === 'cook' || state === 'focusStop' || state === 'focusSuspect') {
      // 뒤집개로 전 뒤집기. 집중 감시 예고 땐 뒤집개를 멈추고 살짝 든다.
      const frozen = state !== 'cook';
      const k = Math.floor(sim.clock / 1.1);
      const t = frozen ? 0 : (sim.clock % 1.1) / 1.1;
      const j = PAN_JEON[MOM_FLIPS[k % MOM_FLIPS.length]];
      const pt = this.panPoint(j.u, j.r, L);
      const lift = frozen ? 4 : t < 0.25 ? Math.round(Math.sin((t / 0.25) * Math.PI) * 3) : 0;
      const hx = Math.round(pt.x + 4);
      const hy = Math.round(pt.y - 4 - lift);
      this.R(pt.x - 2, pt.y - lift, 5, 2, P.steel);
      this.line(pt.x + 2, pt.y - lift, hx, hy, 1, P.wood);
      // 왼손은 젓가락을 쥐고 팬 가장자리 가까이
      this.line(ls.x + 2, rimY + 2, ls.x + 10, rimY + 5, 1, '#8a5a3a');
      this.arm(ls.x, ls.y, ls.x + 2, rimY + 2, 3, sleeve);
      this.arm(rs.x, rs.y, hx, hy, 3, sleeve);
    } else if (state === 'angry') {
      this.R(rs.x + 2, headY - 3, 3, 5, P.steel);
      this.arm(rs.x, rs.y, rs.x + 3, headY + 4, 3, sleeve);
      this.arm(ls.x, ls.y, ls.x - 2, ls.y + 5, 3, sleeve);
    } else {
      this.arm(ls.x, ls.y, ls.x + 1, rimY, 3, sleeve);
      this.arm(rs.x, rs.y, rs.x - 1, rimY, 3, sleeve);
    }
  }

  /** 기름을 넉넉히 두른 넓고 얕은 튀김팬. 기름이 일렁이고 전 둘레로 기포가 보글보글 */
  private drawPan(sim: Sim, L: Layout, dt: number) {
    const top = L.panTop;
    const h = PAN.H;
    const w = PAN.W;
    const inset = (r: number) => (r === 0 || r === h - 1 ? 2 : r === 1 || r === h - 2 ? 1 : 0);
    const OIL = '#d8a03e';
    const OIL_DEEP = '#bf8530';
    const OIL_LIGHT = '#ecc26a';
    for (let r = 2; r < h + 4; r++) this.R(this.panRowX(r) + 3, top + r, w, 1, 'rgba(60,40,30,0.2)');
    const mid = Math.round(h / 2);
    this.R(this.panRowX(mid) - 5, top + mid - 2, 6, 4, P.panFront);
    this.R(this.panRowX(mid) - 4, top + mid - 1, 4, 2, P.panRimLight);
    this.R(this.panRowX(mid) + w - 1, top + mid - 2, 6, 4, P.panFront);
    this.R(this.panRowX(mid) + w, top + mid - 1, 4, 2, P.panRimLight);
    for (let r = h; r < h + 3; r++) this.R(this.panRowX(r) + 1, top + r, w - 2, 1, P.panFront);
    const dx = this.panRowX(h + 1) + w - 10;
    this.R(dx - 1, top + h, 4, 3, '#e9e4dc');
    this.R(dx, top + h + 1, 2, 1, P.red);
    for (let r = 0; r < h; r++) {
      const x0 = this.panRowX(r) + inset(r);
      const ww = w - inset(r) * 2;
      this.R(x0, top + r, ww, 1, r < 1 ? P.panRimLight : P.panRim);
      if (r === 2 || r === 3) this.R(x0 + 2, top + r, ww - 4, 1, r === 2 ? '#2f2d35' : '#4a4652');
      if (r >= 4 && r < h - 2) {
        this.R(x0 + 2, top + r, ww - 4, 1, OIL);
        this.R(x0 + 2, top + r, 2, 1, OIL_DEEP);
        this.R(x0 + ww - 4, top + r, 2, 1, OIL_DEEP);
      }
    }
    // 기름 표면 일렁임
    for (let r = 5; r < h - 3; r += 2) {
      const x0 = this.panRowX(r) + 4;
      const span = w - 8;
      for (let k = 0; k < 3; k++) {
        const off = (((sim.clock * (5 + k * 2) + hash(r * 7 + k) * span + Math.sin(sim.clock * 2 + r) * 2) % span) + span) % span;
        this.R(x0 + Math.round(off), top + r, 3, 1, OIL_LIGHT);
      }
    }
    this.line(this.panRowX(mid) + w + 5, top + mid, this.panRowX(mid) + w + 9, top - 6, 1, '#2b2a31');

    // 기름에 지져지는 전
    const frozen = this.momState(sim) !== 'cook';
    const momK = MOM_FLIPS[Math.floor(sim.clock / 1.1) % MOM_FLIPS.length];
    const momT = (sim.clock % 1.1) / 1.1;
    PAN_JEON.forEach((j, i) => {
      const pt = this.panPoint(j.u, j.r, L);
      const lift = i === momK && !frozen && momT < 0.25 ? Math.round(Math.sin((momT / 0.25) * Math.PI) * 4) : 0;
      const done = ((sim.clock + j.cook) % FRY_CYCLE) / FRY_CYCLE > 0.45;
      const pale = lift > 2 ? done : !done;
      if (lift === 0) this.ell(Math.round(pt.x), Math.round(pt.y) + 1, 4, 1, OIL_DEEP);
      this.jeon(j.t, pt.x, pt.y - lift, j.v, pale);
      if (!sim.paused && Math.random() < 0.3) {
        const a = Math.random() * Math.PI * 2;
        this.bubbles.push({ x: pt.x + Math.cos(a) * 5, y: pt.y + Math.sin(a) * 2.5, life: 0.25 + Math.random() * 0.35, size: Math.random() < 0.3 ? 2 : 1 });
      }
    });
    for (const b of this.bubbles) {
      if (!sim.paused) b.life -= dt;
      if (b.life <= 0) continue;
      const x = Math.round(b.x);
      const y = Math.round(b.y);
      if (b.size > 1 && b.life > 0.12) {
        this.R(x, y, 2, 1, '#fff3cc');
        this.R(x, y - 1, 2, 1, 'rgba(255,243,204,0.5)');
      } else {
        this.R(x, y, 1, 1, b.life < 0.08 ? 'rgba(255,255,255,0.9)' : '#fff3cc');
      }
    }
    this.bubbles = this.bubbles.filter((b) => b.life > 0).slice(-100);
  }

  private drawSteam(sim: Sim, L: Layout, dt: number) {
    if (!sim.paused && Math.random() < dt * 7) this.steam.push({ x: 26 + Math.random() * 60, y: L.panTop + 4, life: 1, phase: Math.random() * 6 });
    for (const s of this.steam) {
      if (!sim.paused) {
        s.y -= dt * 8;
        s.life -= dt * 0.9;
        s.phase += dt * 4;
      }
      this.ctx.fillStyle = `rgba(255,255,255,${(Math.max(0, s.life) * 0.5).toFixed(2)})`;
      const x = Math.round(s.x + Math.sin(s.phase) * 1.5);
      this.ctx.fillRect(x, Math.round(s.y), 1, 2);
      this.ctx.fillRect(x + 1, Math.round(s.y) - 2, 1, 1);
    }
    this.steam = this.steam.filter((s) => s.life > 0);
  }

  /** 집중 감시 판정 중: 엄마 눈에서 방 전체로 훑는 빛 (가려 주는 곳 없음) */
  private drawFocusLight(sim: Sim, L: Layout, face: { x: number; eyeY: number }) {
    if (sim.phase !== 'play') return;
    const st = sim.mom.state;
    if (st !== 'focusSweep' && st !== 'focusStare') return;
    const { ctx, W } = this;
    const ax = MOM.BASE_X + sim.mom.lean;
    const ay = face.eyeY;
    const top = L.panTop + PAN.H + 3;
    const bottom = L.kidFeet + 2;
    const kidRow = L.kidFeet - 14;
    const caught = sim.mom.focusCaught;
    const rgb = caught ? '255,120,100' : '255,230,130';
    const gazeX = ax + sim.mom.gaze * 52;
    for (let y = top; y <= bottom; y++) {
      const t = (y - ay) / (kidRow - ay);
      const x0 = st === 'focusStare' ? Math.round(ax - ax * t) : Math.round(ax + (gazeX - 34 - ax) * t);
      const x1 = st === 'focusStare' ? Math.round(ax + (W - ax) * t) : Math.round(ax + (gazeX + 34 - ax) * t);
      for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
        const edge = x === x0 || x === x1;
        const a = edge ? 0.5 : (y + Math.floor(sim.clock * 6)) % 4 === 0 ? 0.3 : 0.2;
        ctx.fillStyle = `rgba(${rgb},${a})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  /** 둥글고 깊은 대나무 소쿠리 + 키친타월. 전은 종류별로 모여 살짝 포개져 있다. */
  private drawBasket(sim: Sim, L: Layout) {
    const { CX: cx, RX: rx, RY: ry } = BASKET;
    const cy = L.basketY;
    const { ctx } = this;
    this.ell(cx + 2, cy + 5, rx, ry, 'rgba(60,40,30,0.22)');
    this.ell(cx, cy + 3, rx, ry, mix(P.basketDark, '#3b2620', 0.4));
    this.ell(cx, cy + 3, rx - 1, ry - 1, P.basketDark);
    ctx.fillStyle = mix(P.basketDark, '#3b2620', 0.25);
    for (let dy = 0; dy <= ry + 3; dy++) {
      const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - ((dy - 3) / (ry + 0.5)) ** 2)));
      for (let x = cx - hw + 1; x < cx + hw; x++) if ((x + dy * 2) % 4 === 0 && dy > ry - 4) ctx.fillRect(x, cy + dy, 1, 1);
    }
    this.ell(cx, cy, rx, ry, mix(P.basket, '#3b2620', 0.45));
    this.ell(cx, cy, rx - 1, ry - 1, P.basketLight);
    this.ell(cx, cy, rx - 3, ry - 2, P.basket);
    ctx.fillStyle = P.basketDark;
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      ctx.fillRect(Math.round(cx + Math.cos(a) * (rx - 1.5)), Math.round(cy + Math.sin(a) * (ry - 1)), 1, 1);
    }
    this.ell(cx, cy + 1, rx - 4, ry - 3, P.basketDark);
    this.ell(cx, cy, rx - 6, ry - 4, P.towel);
    ctx.fillStyle = P.towelFold;
    for (const [x, y, w] of [[cx - 24, cy - 6, 6], [cx + 8, cy - 7, 8], [cx - 10, cy + 6, 7], [cx + 20, cy + 3, 5]]) ctx.fillRect(x, y, w, 1);
    for (const [x, y] of [[cx - 31, cy - 4], [cx + 29, cy - 6], [cx - 5, cy - 10]]) {
      this.R(x, y, 4, 2, P.towel);
      this.R(x, y + 2, 4, 1, P.towelFold);
    }
    // 손이 닿는 전에 작은 반짝임 (먹을 수 있는 곳 안내)
    const target = sim.phase === 'play' && !isMouthFull(sim) ? nearestSlot(sim, sim.kid.x) : -1;
    sim.slots.forEach((s, i) => {
      if (!s.has) return;
      this.jeon(s.type, s.x, cy + s.dy, s.variant);
      if (i === target && Math.floor(sim.clock * 3) % 2) this.R(s.x, cy + s.dy - 4, 1, 1, P.white);
      // 갓 나온 전: 하얀 김이 모락모락 + 윤기
      if (s.fresh) {
        const ph = (sim.clock * 1.6 + s.x * 0.37) % 1;
        const sx = s.x + Math.round(Math.sin(sim.clock * 3 + s.x) * 1);
        this.R(sx, cy + s.dy - 4 - Math.round(ph * 6), 1, 2, `rgba(255,255,255,${(0.85 * (1 - ph)).toFixed(2)})`);
        this.R(s.x - 2, cy + s.dy - 1, 1, 1, '#fffbe8');
      }
    });
    // 방금 리필된 종류: 반짝 뿅
    const r = sim.lastRefill;
    if (r && r.t < 0.7 && sim.phase === 'play') {
      const gx = BASKET.GROUP_X[r.type];
      for (let i = 0; i < 6; i++) {
        if ((Math.floor(r.t * 14) + i) % 2) continue;
        const a = (i / 6) * Math.PI * 2;
        this.R(Math.round(gx + Math.cos(a) * (6 + r.t * 8)), Math.round(cy + Math.sin(a) * (3 + r.t * 4)), 1, 1, P.yellow);
      }
    }
    for (let dy = ry - 3; dy <= ry; dy++) {
      const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy / (ry + 0.5)) ** 2)));
      this.R(cx - hw, cy + dy, hw * 2 + 1, 1, dy === ry ? mix(P.basket, '#3b2620', 0.45) : dy === ry - 3 ? P.basketLight : P.basket);
    }
    ctx.fillStyle = P.basketDark;
    for (let x = cx - rx + 6; x < cx + rx - 5; x += 3) ctx.fillRect(x, cy + ry - 1, 1, 1);
  }

  /** 오빠: 화면을 가로질러 지나가다, 먹는 걸 보면 멈춰 서서 가리킨다 */
  private drawOppa(sim: Sim, L: Layout) {
    const o = sim.oppa;
    if (o.phase !== 'walk' && o.phase !== 'point') return;
    const pose: OppaPose = o.phase === 'point' ? 'point' : Math.floor(sim.clock * 8) % 2 ? 'walkA' : 'walkB';
    const img = this.oppaSprites[pose];
    const x = Math.round(o.x) - Math.floor(OPPA_W / 2);
    const y = L.kidFeet - 3 - OPPA_H + (pose === 'walkA' ? 0 : pose === 'walkB' ? 1 : 0);
    this.ctx.fillStyle = 'rgba(60,40,30,0.22)';
    this.ctx.fillRect(x + 5, L.kidFeet - 4, OPPA_W - 10, 2);
    const facingRight = o.phase === 'point' ? sim.kid.x >= o.x : o.dir > 0;
    if (facingRight) this.ctx.drawImage(img, x, y);
    else {
      this.ctx.save();
      this.ctx.translate(x + OPPA_W, y);
      this.ctx.scale(-1, 1);
      this.ctx.drawImage(img, 0, 0);
      this.ctx.restore();
    }
  }

  /** 지금 아이 동작 */
  private kidPose(sim: Sim): KidLook {
    const k = sim.kid;
    const frame: 0 | 1 = Math.floor(sim.clock * 4) % 2 ? 1 : 0;
    if (sim.phase === 'end' || sim.phase === 'result') {
      if (sim.gameOver) return { pose: 'busted', frame: 0 };
      if (sim.cleared) return { pose: 'joy', frame };
    }
    if (k.stun > 0) return { pose: 'panic', frame: 0 };
    if (k.eat === 'chew') return { pose: Math.floor(sim.clock * 7) % 2 ? 'chewB' : 'chewA', frame: 0 };
    if (k.eat === 'swallow') return { pose: 'swallow', frame: 0 };
    if (k.headDown || k.eat === 'reach') return { pose: 'duck', frame: 0 };
    if (k.smug) return { pose: k.smug, frame };
    if (k.moving) return { pose: 'walk', frame: Math.floor(sim.clock * 8) % 2 ? 1 : 0 };
    return { pose: 'idle', frame: 0 };
  }

  /**
   * 아이: 화면 맨 앞에서 소쿠리를 향해 앉은 비스듬한 뒷모습 (옆얼굴이 살짝 보임).
   * 버튼을 누르면 몸을 숙여 소쿠리 앞 테두리를 짚고(전이 하나 사라짐) → 고개를 돌려 볼 빵빵 오물오물 → 꿀꺽. 팔을 길게 뻗지 않는다.
   */
  private drawKid(sim: Sim, L: Layout) {
    const look = this.kidPose(sim);
    let x = Math.round(sim.kid.x) - Math.floor(KID_W / 2);
    // 먹을 때는 소쿠리 쪽으로 몸을 쑥 숙인다 (팔을 뻗지 않음)
    const y = L.kidTop + (look.pose === 'walk' ? look.frame : look.pose === 'duck' ? -3 : 0);
    if (look.pose === 'panic' || (look.pose === 'busted' && sim.phaseTime < 0.6)) x += Math.floor(sim.clock * 30) % 2 ? 1 : -1;
    this.ctx.fillStyle = 'rgba(60,40,30,0.25)';
    this.ctx.fillRect(x + 6, L.kidFeet - 1, KID_W - 12, 2);
    this.ctx.drawImage(this.kidSprite(look), x, y);
  }

  /** 아이 머리 위 연출: 휘파람 음표, 당황 땀, 감시 예고 중 식은땀, 성공 반짝이, 바삭 부스러기 */
  private drawKidEffects(sim: Sim, L: Layout) {
    const k = sim.kid;
    const look = this.kidPose(sim);
    const x = Math.round(k.x) - Math.floor(KID_W / 2);
    const y = L.kidTop;
    if (look.pose === 'chewA' || look.pose === 'chewB') {
      if (k.mouthType >= 0 && JEON_TYPES[k.mouthType].noise === 'crunch' && Math.floor(sim.clock * 10) % 3 === 0) {
        this.R(x + KID_W - 3, y + 16 + (Math.floor(sim.clock * 10) % 2), 1, 1, '#f2cf6e');
        this.R(x + 2, y + 17, 1, 1, '#f2cf6e');
      }
    }
    if (look.pose === 'swallow') {
      this.R(x + KID_W / 2 - 1, y + 24, 3, 1, P.white);
      this.R(x + KID_W / 2, y + 25, 1, 1, P.white);
    }
    if (look.pose === 'joy') {
      for (let i = 0; i < 4; i++) {
        if ((Math.floor(sim.clock * 6) + i) % 2) continue;
        const a = (i / 4) * Math.PI * 2 + sim.clock;
        this.R(Math.round(k.x + Math.cos(a) * 18), Math.round(y + 8 + Math.sin(a) * 10), 1, 1, P.yellow);
      }
    }
    if (sim.phase !== 'play') return;
    if (k.smug === 'whistle') {
      const t = k.smugT;
      this.glyph(t % 0.8 < 0.4 ? GLYPH_NOTE : GLYPH_NOTE2, x + KID_W - 2, y + 4 - Math.round((t % 0.8) * 8), P.ink);
    } else if (k.smug === 'toeTap' && Math.floor(sim.clock * 4) % 2) {
      this.glyph(GLYPH_NOTE, x - 4, y + 2, P.ink);
    }
    if (look.pose === 'panic') {
      this.bubble(x + KID_W / 2, y - 12, GLYPH_EX, P.red, P.white);
      this.sweat(x + KID_W - 2, y + 4, sim.clock);
    } else if (isEating(sim) && isFocus(sim.mom.state) && sim.mom.state !== 'focusSweep' && sim.mom.state !== 'focusStare') {
      // 감시 예고 중인데 아직 먹고 있음: 식은땀
      this.sweat(x + KID_W - 2, y + 4, sim.clock);
    }
  }

  private sweat(x: number, y: number, clock: number) {
    const dy = Math.floor(clock * 4) % 3;
    this.R(x, y + dy, 1, 2, '#9fc6e8');
    this.R(x - 1, y + dy + 2, 3, 1, '#9fc6e8');
  }

  private drawSignals(sim: Sim, face: { x: number; top: number }) {
    const state = this.momState(sim);
    if (state === 'angry' && Math.floor(sim.clock * 6) % 2) {
      this.R(face.x - 16, face.top + 3, 2, 2, P.white);
      this.R(face.x + 15, face.top + 2, 2, 2, P.white);
    }
  }

  private drawParticles(dt: number, paused: boolean) {
    for (const p of this.particles) {
      if (!paused) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 40 * dt;
        p.life -= dt;
      }
      if (p.life <= 0) continue;
      this.ctx.fillStyle = p.color;
      this.ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }
}
