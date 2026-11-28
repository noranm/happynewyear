// 한옥 안방의 명절 풍경을 저해상도 캔버스(가로 112칸)에 도트로 그린 뒤 CSS로 확대한다.
// 비스듬히 위에서 내려다본 3/4 시점: 멀리 엄마 → 비스듬한 전기 프라이팬 → 가까운 이모(뒷모습)
// → 완성된 전 소쿠리 → 가장 가까운 아이. 신문지는 여러 장이 서로 다른 각도로 겹쳐 깔려 있다.
//
// 엄마 자세·시선, 이모 위치, 소쿠리의 전은 모두 logic.ts 값을 그대로 그린다 (판정과 화면이 어긋나지 않게).
// 엄마 시야는 노란 빛으로 보여 주고, 이모 몸이 가리는 그림자 부분은 비워 둔다.

import { IMO, KID, MOM, VIEW, WORLD, BASKET } from './constants';
import { isFocus, isMouthFull, isWatching, viewGeometry, type Sim } from './logic';
import {
  buildImo,
  buildJeon,
  buildKid,
  buildMomHead,
  buildMomTorso,
  C,
  IMO_H,
  IMO_RIGHT_SHOULDER,
  IMO_W,
  KID_H,
  KID_W,
  mix,
  MOM_FACE,
  MOM_HEAD_W,
  MOM_SHOULDER,
  MOM_TORSO_W,
  MOM_TORSO_Y,
  type KidLook,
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
  panSurface: '#5f5d68',
  panSheen: '#6f6d79',
  panFront: '#2c2b32',
  steel: '#cfd2d9',
  steelDark: '#9a9ea8',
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
} as const;

const GLYPH_Q = ['.###.', '#...#', '...#.', '..#..', '.....', '..#..'];
const GLYPH_EX = ['#', '#', '#', '#', '.', '#'];
const GLYPH_DOTS = ['.....', '.....', '.....', '.....', '.....', '#.#.#'];
const GLYPH_NOTE = ['..##', '..#.', '..#.', '###.', '##..'];

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string }
interface Steam { x: number; y: number; life: number; phase: number }

/** 비스듬한 전기 프라이팬 (가까운 줄일수록 왼쪽으로 밀림) */
const PAN = { W: 64, H: 20, FAR_X: 27, SKEW: -0.3 };

/** 프라이팬 위 전: u = 가로 비율, r = 줄 (0 먼 쪽 ~ PAN.H 가까운 쪽). 같은 종류끼리 모여 있다. */
const PAN_JEON = [
  { t: 0, u: 0.15, r: 6, v: 0, pale: false },
  { t: 0, u: 0.27, r: 7, v: 3, pale: true },
  { t: 0, u: 0.14, r: 13, v: 1, pale: false },
  { t: 0, u: 0.26, r: 14, v: 2, pale: false },
  { t: 1, u: 0.45, r: 6, v: 0, pale: false },
  { t: 1, u: 0.59, r: 7, v: 3, pale: true },
  { t: 1, u: 0.5, r: 14, v: 4, pale: false },
  { t: 2, u: 0.76, r: 6, v: 0, pale: true },
  { t: 2, u: 0.8, r: 11, v: 1, pale: false },
  { t: 2, u: 0.76, r: 15, v: 2, pale: false },
] as const;
/** 엄마가 뒤집는 먼 줄 / 이모가 뒤집는 가까운 줄 */
const MOM_FLIPS = [0, 4, 7, 1, 5];
const IMO_FLIPS = [6, 9, 8];

/** 아래(가장 가까운 아이)부터 쌓아 올려 원근 순서를 고정한다. 남는 높이는 벽으로 간다. */
export function sceneLayout(H: number) {
  const extra = Math.max(0, H - 172);
  const kidFeet = H - 9 - Math.round(extra * 0.08);
  const basketY = kidFeet - 31 - Math.round(extra * 0.06);
  const imoBottom = basketY - 5;
  const imoTop = imoBottom - IMO_H;
  const panY = imoTop - 7; // 프라이팬 중심 줄
  const momTop = panY - 38;
  return { kidFeet, basketY, imoBottom, imoTop, panY, panTop: panY - PAN.H / 2, momTop, wallBottom: momTop + 17 };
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
  private imoSprites = [buildImo(false), buildImo(true)];
  private imo = this.imoSprites.map((s) => s.toCanvas());
  private imoSpans = this.imoSprites[0].rowSpans();
  private kidCache = new Map<string, HTMLCanvasElement>();
  private jeonCache = new Map<string, HTMLCanvasElement>();
  private particles: Particle[] = [];
  private steam: Steam[] = [];
  private lastClock = 0;
  private flash = 0;
  private win = { x: 5, y: 4, w: 34, h: 30 };

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  private kidSprite(look: KidLook) {
    const key = `${look.down}|${look.face}|${look.cheek}|${look.startled}`;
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

  burst(kind: 'grab' | 'swallow' | 'caught', x: number) {
    const L = sceneLayout(this.H);
    if (kind === 'grab') {
      for (let i = 0; i < 5; i++)
        this.particles.push({ x, y: L.basketY - 2, vx: (Math.random() - 0.5) * 16, vy: -6 - Math.random() * 8, life: 0.4, color: i % 2 ? '#e8b464' : '#fbe6a2' });
    } else if (kind === 'swallow') {
      const y = L.kidFeet - KID_H + 2;
      for (let i = 0; i < 5; i++)
        this.particles.push({ x: x + (Math.random() - 0.5) * 12, y, vx: (Math.random() - 0.5) * 10, vy: -14 - Math.random() * 6, life: 0.5, color: '#fff1b8' });
    } else {
      this.flash = 0.25;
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
  /** 짧고 통통한 팔: 어깨 → 손, 소매색 + 부드러운 윤곽 + 동그란 손 */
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
      { ox: 14, oy: p - 17, ux: 70, uy: -5, vx: 6, vy: 33, seed: 1 }, // 프라이팬·엄마 밑
      { ox: 1, oy: p + 7, ux: 46, uy: 5, vx: -2, vy: b - p - 4, seed: 2 }, // 왼쪽 (계란물)
      { ox: 64, oy: p + 4, ux: 46, uy: 7, vx: -5, vy: b - p - 2, seed: 3 }, // 오른쪽 (키친타월)
      { ox: 15, oy: b - 15, ux: 82, uy: -3, vx: 3, vy: 25, seed: 4 }, // 소쿠리 밑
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
            if (vb > 3 && vb < 5 && ua < lenU * 0.55) col = P.newsHead; // 제목
            else if (ua > lenU * 0.68 && ua < lenU - 4 && vb > 7 && vb < 15) col = (Math.floor(ua) + Math.floor(vb)) % 3 ? P.newsPhoto : '#bcb5a8'; // 사진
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
    // 접힌 자국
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
    // 왼쪽: 활짝 연 창 너머 눈 오는 마당 (눈송이는 매 프레임 그림)
    const wy = 4;
    const wh = Math.max(16, L.wallBottom - 13);
    this.win = { x: 6, y: wy, w: 34, h: wh };
    R(4, wy - 2, 38, wh + 4, P.beam);
    for (let y = 0; y < wh; y++) {
      g.fillStyle = mix(P.sky, P.skyLow, y / wh);
      g.fillRect(6, wy + y, 34, 1);
    }
    // 먼 산 + 이웃집 눈 덮인 기와지붕
    for (let x = 0; x < 34; x++) {
      const hy = Math.round(wh * 0.55 + Math.sin(x * 0.25) * 2);
      R(6 + x, wy + hy, 1, wh - hy, '#e9eef5');
    }
    const roofY = wy + Math.round(wh * 0.68);
    R(6, roofY, 34, 3, P.roof);
    R(6, roofY - 1, 34, 1, P.snow);
    R(6, roofY + 3, 34, wh - Math.round(wh * 0.68) - 3, P.snow);
    for (let x = 6; x < 40; x += 3) R(x, roofY + 2, 1, 1, '#4a5269');
    // 열어 둔 미닫이 문짝 (오른쪽에 겹쳐 있음)
    R(30, wy, 10, wh, P.hanji);
    g.fillStyle = P.lattice;
    for (let ly = wy + 3; ly < wy + wh; ly += 4) g.fillRect(30, ly, 10, 1);
    for (let lx = 32; lx < 40; lx += 3) g.fillRect(lx, wy, 1, wh);
    R(29, wy, 1, wh, P.beam);
    // 오른쪽: 닫힌 창호 (은은한 빛)
    R(72, wy - 2, 36, wh + 4, P.beam);
    R(74, wy, 32, wh, P.hanji);
    R(74, wy + wh - 6, 32, 6, P.hanjiWarm);
    g.fillStyle = P.lattice;
    for (let lx = 77; lx < 106; lx += 4) g.fillRect(lx, wy, 1, wh);
    for (let ly = wy + 3; ly < wy + wh; ly += 4) g.fillRect(74, ly, 32, 1);
    R(89, wy, 2, wh, P.beam);
    // 벽 장식: 붉은 매듭
    R(55, 2, 2, 3, P.beamDark);
    R(53, 5, 6, 5, P.red);
    R(54, 6, 4, 3, '#e98a7f');
    R(55, 10, 2, 2, P.red);
    R(54, 12, 1, 5, P.red);
    R(56, 12, 1, 6, P.red);
    R(57, 12, 1, 5, P.red);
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
    // 창으로 들어오는 은은한 햇빛
    for (let y = L.wallBottom + 1; y < L.wallBottom + 70 && y < H; y++) {
      const t = y - L.wallBottom;
      const x0 = Math.round(8 + t * 0.55);
      g.fillStyle = 'rgba(255,246,222,0.13)';
      g.fillRect(x0, y, 26, 1);
    }

    // ── 신문지 여러 장 ──
    for (const s of this.sheets(L)) this.drawSheet(g, s);

    // ── 프라이팬 주변 소품 (엄마·이모가 손 뻗으면 닿는 곳) ──
    const p = L.panY;
    // 엄마 왼쪽: 밀가루 접시
    this.plate(g, 16, p - 9, 9, 4);
    this.ellipseOn(g, 16, p - 10, 5, 2, P.flour);
    R(14, p - 11, 3, 1, P.white);
    // 엄마 오른쪽: 아직 부치지 않은 전 재료 접시 (생선살·고기 반죽·꼬치)
    this.plate(g, 97, p - 9, 11, 4);
    for (const [x, y] of [[91, p - 10], [95, p - 11], [93, p - 8]]) {
      this.ellipseOn(g, x, y, 2, 1, '#f5e7de');
      R(x - 1, y - 1, 2, 1, '#fff6f0');
    }
    for (const [x, y] of [[99, p - 10], [101, p - 8]]) {
      this.ellipseOn(g, x, y, 2, 1, '#d9908a');
      R(x, y - 1, 1, 1, '#e9aaa4');
    }
    this.lineOn(g, 100, p - 12, 106, p - 11, 1, P.wood);
    R(101, p - 13, 4, 2, '#e7857a');
    R(103, p - 12, 2, 1, '#7fae6a');
    // 이모 왼쪽 앞: 계란물 그릇 + 젓가락
    this.bowl(g, 19, p + 13, 8, 4, P.egg, P.eggLight);
    this.lineOn(g, 12, p + 9, 27, p + 7, 1, '#8a5a3a');
    this.lineOn(g, 13, p + 10, 28, p + 9, 1, '#8a5a3a');
    // 오른쪽: 여분 간장 종지 + 쉬고 있는 뒤집개
    this.bowl(g, 97, p + 14, 5, 2, '#5a3a2a', '#8a6a5a');
    this.lineOn(g, 90, p + 3, 101, p + 7, 1, P.wood);
    R(86, p + 1, 5, 3, P.steel);
    R(86, p + 3, 5, 1, P.steelDark);
    // 꽃무늬 키친타월 롤
    const tx = 101;
    const ty = L.imoTop + 30;
    R(tx - 1, ty - 1, 12, 15, P.outline);
    R(tx, ty, 10, 13, P.towel);
    R(tx + 7, ty, 3, 13, '#e9e2d6');
    g.fillStyle = '#f4b8c6';
    for (const [fx, fy] of [[tx + 2, ty + 3], [tx + 5, ty + 7], [tx + 2, ty + 10]]) g.fillRect(fx, fy, 1, 1);
    this.ellipseOn(g, tx + 5, ty - 1, 5, 1, P.outline);
    this.ellipseOn(g, tx + 5, ty - 1, 4, 0, P.towel);
    R(tx + 4, ty - 1, 2, 1, '#a08a78');
    this.lineOn(g, tx + 1, ty + 13, tx - 4, ty + 17, 2, P.towel);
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
    this.drawPan(sim, L);
    this.drawMomArms(sim, L);
    this.drawSteam(sim, L, dt);
    this.drawImo(sim, L);
    this.drawBasket(sim, L);
    this.drawKid(sim, L);
    this.drawSight(sim, L, face);
    this.drawParticles(dt, sim.paused);
    this.drawSignals(sim, face);

    if (this.flash > 0) {
      ctx.fillStyle = `rgba(200,87,79,${(this.flash * 1.4).toFixed(2)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /** 열린 창 너머로 내리는 눈 */
  private drawWindowSnow(sim: Sim) {
    const { x, y, h } = this.win;
    this.ctx.fillStyle = P.snow;
    for (let i = 0; i < 16; i++) {
      const sp = 4 + hash(i + 5) * 5;
      const fy = (hash(i + 20) * h + sim.clock * sp) % h;
      const fx = (hash(i + 40) * 22 + Math.sin(sim.clock * 0.8 + i) * 1.5 + 22) % 23;
      this.ctx.fillRect(x + Math.round(fx), y + Math.round(fy), 1, 1);
    }
  }

  private momState(sim: Sim) {
    return sim.phase === 'play' || (sim.phase === 'end' && sim.gameOver) ? sim.mom.state : 'cook';
  }

  private momPose(sim: Sim, L: Layout) {
    const m = sim.mom;
    const shake = m.state === 'angry' && m.t < 0.6 ? (Math.floor(sim.clock * 30) % 2 ? 1 : -1) : 0;
    // 전 부칠 땐 고개를 살짝 끄덕끄덕
    const nod = this.momState(sim) === 'cook' ? Math.floor(sim.clock / 0.65) % 2 : 0;
    const headX = Math.round(MOM.BASE_X + m.lean - MOM_HEAD_W / 2) + shake;
    const headY = Math.round(L.momTop + m.rise) + nod;
    const torsoX = Math.round(MOM.BASE_X + m.lean * 0.55 - MOM_TORSO_W / 2) + shake;
    const torsoY = Math.round(L.momTop + m.rise * 0.8) + MOM_TORSO_Y;
    return { headX, headY, torsoX, torsoY };
  }

  /** 엄마: 큰 머리의 SD 캐릭터. 고개·상체 기울기와 작은 눈으로 어디를 보는지 보여 준다. */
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
    /** 작고 동그란 눈 (2×2), 눈동자 방향만큼 한 칸 치우침 */
    const dotEyes = (dir: number, tall = 2) => {
      const o = dir < 0 ? 0 : dir > 0 ? 1 : 0;
      this.R(lx + o, ey - 1, 1, tall, ink);
      this.R(rx + o, ey - 1, 1, tall, ink);
      if (dir === 0) {
        this.R(lx + 1, ey - 1, 1, tall, ink);
        this.R(rx + 1, ey - 1, 1, tall, ink);
      }
    };

    if (state !== 'angry') {
      this.R(lx - 2, cy, 2, 1, C.blush);
      this.R(rx + 2, cy, 2, 1, C.blush);
    }
    switch (state) {
      case 'cook':
        // 프라이팬을 내려다보는 웃는 눈
        this.R(lx, ey, 2, 1, ink);
        this.R(rx, ey, 2, 1, ink);
        this.R(lx - 1, ey - 1, 1, 1, ink);
        this.R(rx + 2, ey - 1, 1, 1, ink);
        this.R(mx, my, 1, 1, C.mouth);
        break;
      case 'glance':
      case 'look':
        dotEyes(m.side);
        this.R(mx - 1 + (m.side > 0 ? 1 : 0), my, 2, 1, C.mouth);
        break;
      case 'focusStop':
        dotEyes(0);
        this.R(mx, my, 1, 1, C.mouth);
        break;
      case 'focusSuspect':
        // 실눈 + 한쪽 눈썹 치켜듦
        this.R(lx, ey, 2, 1, ink);
        this.R(rx, ey, 2, 1, ink);
        this.R(rx, ey - 3, 2, 1, ink);
        this.R(lx, ey - 2, 2, 1, ink);
        this.R(mx - 1, my, 3, 1, C.mouth);
        break;
      case 'focusRise':
      case 'focusSweep':
        dotEyes(side, 3);
        this.R(mx, my, 1, 1, C.mouth);
        break;
      case 'focusStare':
        dotEyes(side, 2);
        // 찌푸린 눈썹
        this.R(lx, ey - 3, 1, 1, ink);
        this.R(lx + 1, ey - 2, 1, 1, ink);
        this.R(rx + 1, ey - 3, 1, 1, ink);
        this.R(rx, ey - 2, 1, 1, ink);
        this.R(mx - 1, my, 3, 1, C.mouth);
        break;
      default:
        // 화남: 세모 눈썹, 벌린 입, 빨간 볼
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

  /** 프라이팬 줄 r의 왼쪽 끝 x (비스듬함) */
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
    if (state === 'cook' || state === 'glance' || state === 'focusStop' || state === 'focusSuspect') {
      // 뒤집개로 먼 줄 전 뒤집기. 집중 감시 예고 땐 뒤집개를 멈추고 살짝 든다.
      const frozen = state === 'focusStop' || state === 'focusSuspect';
      const k = Math.floor(sim.clock / 1.3);
      const t = frozen ? 0 : (sim.clock % 1.3) / 1.3;
      const j = PAN_JEON[MOM_FLIPS[k % MOM_FLIPS.length]];
      const pt = this.panPoint(j.u, j.r, L);
      const lift = frozen ? 3 : t < 0.25 ? Math.round(Math.sin((t / 0.25) * Math.PI) * 3) : 0;
      const hx = Math.round(pt.x + 4);
      const hy = Math.round(pt.y - 3 - lift);
      this.R(pt.x - 2, pt.y - lift, 5, 2, P.steel);
      this.line(pt.x + 2, pt.y - lift, hx, hy, 1, P.wood);
      this.arm(ls.x, ls.y, ls.x + 1, rimY + 1, 3, sleeve);
      this.arm(rs.x, rs.y, hx, hy, 3, sleeve);
    } else if (state === 'angry') {
      this.R(rs.x + 2, headY - 3, 3, 5, P.steel);
      this.arm(rs.x, rs.y, rs.x + 3, headY + 3, 3, sleeve);
      this.arm(ls.x, ls.y, ls.x - 2, ls.y + 5, 3, sleeve);
    } else {
      // 팬 가장자리를 짚고 몸을 내밀거나 세움
      this.arm(ls.x, ls.y, ls.x + 1, rimY, 3, sleeve);
      this.arm(rs.x, rs.y, rs.x - 1, rimY, 3, sleeve);
    }
  }

  /** 넓고 모서리가 둥근 사각 전기 프라이팬. 비스듬히 놓여 있다. */
  private drawPan(sim: Sim, L: Layout) {
    const top = L.panTop;
    const h = PAN.H;
    const w = PAN.W;
    const inset = (r: number) => (r === 0 || r === h - 1 ? 2 : r === 1 || r === h - 2 ? 1 : 0);
    // 그림자
    for (let r = 2; r < h + 4; r++) this.R(this.panRowX(r) + 3, top + r, w, 1, 'rgba(60,40,30,0.2)');
    // 손잡이 (양옆 가운데)
    const mid = Math.round(h / 2);
    this.R(this.panRowX(mid) - 5, top + mid - 2, 6, 4, P.panFront);
    this.R(this.panRowX(mid) - 4, top + mid - 1, 4, 2, P.panRimLight);
    this.R(this.panRowX(mid) + w - 1, top + mid - 2, 6, 4, P.panFront);
    this.R(this.panRowX(mid) + w, top + mid - 1, 4, 2, P.panRimLight);
    // 앞면 두께 (가까운 쪽)
    for (let r = h; r < h + 3; r++) {
      const x0 = this.panRowX(r);
      this.R(x0 + 1, top + r, w - 2, 1, P.panFront);
    }
    // 온도 조절 다이얼
    const dx = this.panRowX(h + 1) + w - 10;
    this.R(dx - 1, top + h, 4, 3, '#e9e4dc');
    this.R(dx, top + h + 1, 2, 1, P.red);
    // 테두리 + 바닥면
    for (let r = 0; r < h; r++) {
      const x0 = this.panRowX(r) + inset(r);
      const ww = w - inset(r) * 2;
      this.R(x0, top + r, ww, 1, r < 1 ? P.panRimLight : P.panRim);
      if (r >= 2 && r < h - 2) this.R(x0 + 2, top + r, ww - 4, 1, P.panSurface);
    }
    // 기름 반짝임
    this.ctx.fillStyle = P.panSheen;
    for (let i = 0; i < 9; i++) {
      const r = 3 + Math.floor(hash(i + 44) * (h - 6));
      const x = this.panRowX(r) + 4 + Math.round(hash(i + 33) * (w - 8));
      if ((Math.floor(sim.clock * 3) + i) % 3) this.ctx.fillRect(x, top + r, 1, 1);
    }
    // 전기 코드
    this.line(this.panRowX(mid) + w + 5, top + mid, this.panRowX(mid) + w + 10, top - 6, 1, '#2b2a31');
    this.line(this.panRowX(mid) + w + 10, top - 6, this.panRowX(mid) + w + 13, L.wallBottom, 1, '#2b2a31');

    // 부치는 중인 전 (같은 종류끼리). 먼 줄은 엄마, 가까운 줄은 이모가 뒤집는다.
    const momFrozen = this.momState(sim) === 'focusStop' || this.momState(sim) === 'focusSuspect';
    const momK = MOM_FLIPS[Math.floor(sim.clock / 1.3) % MOM_FLIPS.length];
    const momT = (sim.clock % 1.3) / 1.3;
    const imo = this.imoCook(sim);
    PAN_JEON.forEach((j, i) => {
      const pt = this.panPoint(j.u, j.r, L);
      let lift = 0;
      if (i === momK && !momFrozen && momT < 0.25) lift = Math.round(Math.sin((momT / 0.25) * Math.PI) * 4);
      if (i === imo.flipIdx && imo.flipT < 0.25) lift = Math.round(Math.sin((imo.flipT / 0.25) * Math.PI) * 4);
      // 뒤집는 순간 반대 면(덜 익은 색)이 보인다
      const pale = lift > 2 ? !j.pale : j.pale;
      this.jeon(j.t, pt.x, pt.y - lift, j.v, pale);
      // 지글지글 기름 방울
      if ((Math.floor(sim.clock * 5) + i) % 4 === 0) this.R(pt.x + 4, pt.y - 1, 1, 1, '#fff6d8');
    });
  }

  private drawSteam(sim: Sim, L: Layout, dt: number) {
    if (!sim.paused && Math.random() < dt * 7) this.steam.push({ x: 34 + Math.random() * 50, y: L.panTop + 4, life: 1, phase: Math.random() * 6 });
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

  /** 이모가 가까운 줄 전을 뒤집는 박자 */
  private imoCook(sim: Sim) {
    const PERIOD = 1.15;
    const ft = sim.clock + 0.5;
    return { flipIdx: IMO_FLIPS[Math.floor(ft / PERIOD) % IMO_FLIPS.length], flipT: (ft % PERIOD) / PERIOD };
  }

  /**
   * 이모: 넓은 등을 보이고 앉아 있다. 오른손은 팔꿈치를 굽혀 뒤집개로 전을 뒤집고
   * (어깨가 살짝 들썩), 왼손은 몸 가까이에. 팔이 늘어나지 않도록 손 위치는 어깨 가까이에 고정.
   */
  private drawImo(sim: Sim, L: Layout) {
    const c = this.imoCook(sim);
    const flipping = c.flipT < 0.25;
    const x = IMO.X - Math.floor(IMO_W / 2);
    const y = L.imoTop + (flipping ? 0 : 1);
    const lift = flipping ? Math.round(Math.sin((c.flipT / 0.25) * Math.PI) * 2) : 0;
    const sx = x + IMO_RIGHT_SHOULDER.x;
    const sy = y + IMO_RIGHT_SHOULDER.y;

    // 뒤집개: 몸 앞(머리에 가려진 손)에서 팬 가까운 줄 전 밑으로 — 이모 뒤에 먼저 그린다
    const j = PAN_JEON[c.flipIdx];
    const pt = this.panPoint(j.u, j.r, L);
    const jl = flipping ? Math.round(Math.sin((c.flipT / 0.25) * Math.PI) * 4) : 0;
    const hx = sx - 4;
    const hy = sy - 8 - lift;
    this.line(hx, hy, pt.x + 1, pt.y + 1 - jl, 1, P.wood);
    this.R(pt.x - 2, pt.y + 1 - jl, 5, 2, P.steel);

    this.ctx.fillStyle = 'rgba(60,40,30,0.22)';
    this.ctx.fillRect(x + 3, L.imoBottom - 1, IMO_W - 6, 2);
    this.ctx.drawImage(this.imo[flipping ? 1 : 0], x, y);

    // 오른팔: 앞으로 굽힌 팔이라 뒤에서는 봉긋한 팔꿈치만 옆으로 살짝 보인다
    const sleeve = C.sleeve.base;
    const ex = sx + 4;
    const ey = sy + 3 - lift;
    this.ell(ex, ey, 5, 4, mix(sleeve, '#3b2620', 0.6));
    this.ell(ex, ey, 4, 3, sleeve);
    this.R(ex - 2, ey - 2, 2, 1, C.sleeve.light);
  }

  /**
   * 엄마 시야: 눈에서 퍼져 나오는 노란 빛.
   * 일반 감시 땐 이모 몸 뒤로 그림자가 생겨 숨을 자리가 보인다 (엄마가 기울면 그림자가 반대로 밀림).
   * 집중 감시 땐 그림자 없이 훑고, 빤히 볼 땐 아래 전체를 비춘다.
   * 아이 줄(kidRow)에서의 가로 범위가 logic.ts 판정과 정확히 같다.
   */
  private drawSight(sim: Sim, L: Layout, face: { x: number; top: number; eyeY: number }) {
    if (sim.phase !== 'play') return;
    const st = sim.mom.state;
    const preview = st === 'glance';
    const focus = st === 'focusSweep' || st === 'focusStare';
    if (!preview && st !== 'look' && !focus) return;

    const { ctx, W } = this;
    const v = viewGeometry(sim);
    const ax = v.eyeX;
    const ay = face.eyeY;
    const kidRow = L.kidFeet - Math.round(KID_H / 2);
    const top = L.panTop + PAN.H + 3;
    const bottom = L.kidFeet + 2;
    const imoX = IMO.X - Math.floor(IMO_W / 2);
    const imoY = L.imoTop;
    const imoMid = imoY + Math.round(IMO_H * 0.55);
    const imoHalf = 23;

    const danger = sim.exposed && (sim.kid.headDown || isMouthFull(sim) || (focus && sim.kid.moving));
    const rgb = danger ? '255,120,100' : '255,230,130';
    const alpha = preview ? 0.12 : 0.26;

    for (let y = top; y <= bottom; y++) {
      const t = (y - ay) / (kidRow - ay);
      let x0: number;
      let x1: number;
      if (st === 'focusStare') {
        x0 = Math.round(ax + (0 - ax) * t);
        x1 = Math.round(ax + (W - ax) * t);
      } else {
        x0 = Math.round(ax + (v.gazeX - VIEW.HALF - ax) * t);
        x1 = Math.round(ax + (v.gazeX + VIEW.HALF - ax) * t);
      }
      let s0 = Infinity;
      let s1 = -Infinity;
      if (!focus && y >= imoMid) {
        const s = (y - imoMid) / (kidRow - imoMid);
        s0 = Math.round(sim.imo.x - imoHalf + (v.shieldC - VIEW.SHIELD_HALF - (sim.imo.x - imoHalf)) * s);
        s1 = Math.round(sim.imo.x + imoHalf + (v.shieldC + VIEW.SHIELD_HALF - (sim.imo.x + imoHalf)) * s);
      }
      const span = this.imoSpans[y - imoY];
      const b0 = span ? imoX + span[0] : Infinity;
      const b1 = span ? imoX + span[1] : -Infinity;
      for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
        if (x >= s0 && x <= s1) continue;
        if (x >= b0 && x <= b1) continue;
        const edge = x === x0 || x === x1 || x === s0 - 1 || x === s1 + 1;
        const a = edge ? alpha * 2.4 : (y + Math.floor(sim.clock * 6)) % 4 === 0 ? alpha * 1.5 : alpha;
        ctx.fillStyle = `rgba(${rgb},${Math.min(0.9, a).toFixed(2)})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  /** 둥글고 깊은 대나무 소쿠리 + 키친타월. 전은 종류별로 모여 살짝 포개져 있다. */
  private drawBasket(sim: Sim, L: Layout) {
    const { CX: cx, RX: rx, RY: ry } = BASKET;
    const cy = L.basketY;
    const { ctx } = this;
    // 그림자 · 바깥 몸통 (깊이: 아래로 3칸 두께)
    this.ell(cx + 2, cy + 5, rx, ry, 'rgba(60,40,30,0.22)');
    this.ell(cx, cy + 3, rx, ry, mix(P.basketDark, '#3b2620', 0.4));
    this.ell(cx, cy + 3, rx - 1, ry - 1, P.basketDark);
    // 대나무 엮음 (바깥 옆면)
    ctx.fillStyle = mix(P.basketDark, '#3b2620', 0.25);
    for (let dy = 0; dy <= ry + 3; dy++) {
      const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - ((dy - 3) / (ry + 0.5)) ** 2)));
      for (let x = cx - hw + 1; x < cx + hw; x++) if ((x + dy * 2) % 4 === 0 && dy > ry - 4) ctx.fillRect(x, cy + dy, 1, 1);
    }
    // 테두리 (윗면)
    this.ell(cx, cy, rx, ry, mix(P.basket, '#3b2620', 0.45));
    this.ell(cx, cy, rx - 1, ry - 1, P.basketLight);
    this.ell(cx, cy, rx - 3, ry - 2, P.basket);
    // 테두리 묶은 끈
    ctx.fillStyle = P.basketDark;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.fillRect(Math.round(cx + Math.cos(a) * (rx - 1.5)), Math.round(cy + Math.sin(a) * (ry - 1)), 1, 1);
    }
    // 안쪽 바닥 엮음
    this.ell(cx, cy + 1, rx - 4, ry - 3, P.basketDark);
    ctx.fillStyle = P.basket;
    for (let dy = -ry + 4; dy <= ry - 3; dy++) {
      const hw = Math.round((rx - 4) * Math.sqrt(Math.max(0, 1 - ((dy - 1) / (ry - 2.5)) ** 2)));
      for (let x = cx - hw; x <= cx + hw; x++) if ((x - dy) % 3 !== 0) ctx.fillRect(x, cy + dy, 1, 1);
    }
    // 키친타월 (가장자리가 구겨져 살짝 삐져나옴)
    this.ell(cx, cy, rx - 6, ry - 4, P.towel);
    ctx.fillStyle = P.towelFold;
    for (const [x, y, w] of [[cx - 22, cy - 5, 6], [cx + 8, cy - 6, 8], [cx - 10, cy + 5, 7], [cx + 18, cy + 3, 5]]) ctx.fillRect(x, y, w, 1);
    for (const [x, y] of [[cx - 28, cy - 4], [cx + 27, cy - 6], [cx - 5, cy - 9]]) {
      this.R(x, y, 4, 2, P.towel);
      this.R(x, y + 2, 4, 1, P.towelFold);
    }
    // 전 (뒤에서부터)
    for (const s of sim.slots) {
      if (s.has) this.jeon(s.type, s.x, cy + s.dy, s.variant);
    }
    // 앞쪽 테두리가 전 아래쪽을 살짝 가림 (깊이감)
    for (let dy = ry - 3; dy <= ry; dy++) {
      const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy / (ry + 0.5)) ** 2)));
      this.R(cx - hw, cy + dy, hw * 2 + 1, 1, dy === ry ? mix(P.basket, '#3b2620', 0.45) : dy === ry - 3 ? P.basketLight : P.basket);
    }
    ctx.fillStyle = P.basketDark;
    for (let x = cx - rx + 6; x < cx + rx - 5; x += 3) ctx.fillRect(x, cy + ry - 1, 1, 1);
  }

  /**
   * 아이: 버튼을 누르면 고개를 살짝 숙이고(전이 하나 사라짐) → 고개를 돌려 볼 빵빵 → 오물오물 → 꿀꺽.
   * 팔을 뻗는 동작은 없다. 손을 떼면 고개를 들어 모르는 척.
   */
  private drawKid(sim: Sim, L: Layout) {
    const k = sim.kid;
    let x = Math.round(k.x) - Math.floor(KID_W / 2);
    let y = L.kidFeet - KID_H;
    if (k.moving) y -= Math.floor(sim.clock * 16) % 2; // 종종걸음
    const startled = k.stun > KID.STUN - 0.8;
    if (startled) x += Math.floor(sim.clock * 30) % 2 ? 1 : -1;

    const chewing = k.eat === 'chew';
    const swallowing = k.eat === 'swallow';
    const look: KidLook = {
      down: k.headDown || k.eat === 'reach',
      face: chewing || swallowing ? 'side' : 'back',
      cheek: chewing ? (Math.floor(sim.clock * 7) % 2 ? 2 : 1) : 0,
      startled,
    };
    this.ctx.fillStyle = 'rgba(60,40,30,0.25)';
    this.ctx.fillRect(x + 4, L.kidFeet - 1, KID_W - 8, 2);
    this.ctx.drawImage(this.kidSprite(look), x, y);
    // 꿀꺽
    if (swallowing) {
      this.R(x + 21, y + 17, 2, 1, P.white);
      this.R(x + 22, y + 18, 1, 1, P.white);
    }

    if (sim.phase !== 'play') return;
    const innocent = !k.headDown && !isMouthFull(sim) && k.stun === 0;
    if (k.stun > 0) {
      this.bubble(x + 14, y - 12, GLYPH_EX, P.red, P.white);
      this.sweat(x + 25, y + 2, sim.clock);
    } else if (sim.exposed) {
      this.sweat(x + 25, y + 2, sim.clock);
    }
    if (innocent && isWatching(sim) && Math.floor(sim.clock * 2) % 2) this.glyph(GLYPH_NOTE, x + 22, y - 5, P.ink);
  }

  private sweat(x: number, y: number, clock: number) {
    const dy = Math.floor(clock * 4) % 3;
    this.R(x, y + dy, 1, 2, '#9fc6e8');
    this.R(x - 1, y + dy + 2, 3, 1, '#9fc6e8');
  }

  private drawSignals(sim: Sim, face: { x: number; top: number }) {
    const state = this.momState(sim);
    if (sim.phase !== 'play' && state !== 'angry') return;
    const cx = Math.round(face.x) + 15;
    const top = Math.max(1, face.top - 6);
    if (state === 'focusStop') this.bubble(cx, top, GLYPH_DOTS, P.white, P.ink);
    else if (state === 'focusSuspect') this.bubble(cx, top, GLYPH_Q, P.white, P.ink);
    else if (isFocus(state)) this.bubble(cx, top, GLYPH_EX, P.yellow, P.ink);
    else if (state === 'angry' && Math.floor(sim.clock * 6) % 2) {
      this.R(face.x - 14, face.top + 3, 2, 2, P.white);
      this.R(face.x + 13, face.top + 2, 2, 2, P.white);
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
