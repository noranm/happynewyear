// 한옥 안방의 명절 풍경을 저해상도 캔버스(가로 128px)에 도트로 그린 뒤 CSS로 확대한다.
// 정수 좌표 fillRect·drawImage만 써서 픽셀 경계가 선명하게 유지된다.
//
// 위 → 아래(멀리 → 가까이): 벽·창호 / 엄마 / 전기 프라이팬 / 이모(뒷모습) / 전 접시 / 숨은 아이
// 엄마의 시야는 노란 빛으로 보여 준다. 이모 몸이 가리는 그림자 부분은 비워 둔다.
// 엄마 자세·시선·이모 위치는 모두 logic.ts의 값을 그대로 그린다 (판정과 화면이 어긋나지 않게).

import { BASKET, KID, VIEW, WORLD } from './constants';
import { isFocus, isMouthFull, isWatching, viewGeometry, type Sim } from './logic';
import {
  buildImo,
  buildKid,
  buildMomHead,
  buildMomTorso,
  C,
  IMO_ARMS,
  IMO_H,
  IMO_W,
  KID_H,
  KID_SHOULDER,
  KID_W,
  MOM_FACE,
  MOM_HEAD_W,
  MOM_TORSO_W,
  OUTLINE,
  type KidLook,
} from './sprites';

export const LOGICAL_WIDTH = WORLD.WIDTH;
const CX = WORLD.MID;

const P = {
  wall: '#efe4cf',
  wallShade: '#e0d2b8',
  beam: '#7a5240',
  beamDark: '#5e3d30',
  paper: '#fbf3dc',
  paperWarm: '#f6e2b0',
  lattice: '#a87a5c',
  floor: '#c08a58',
  floorLight: '#cd9966',
  floorLine: '#9c6a42',
  news: '#ebe6da',
  newsShade: '#dcd5c5',
  newsText: '#bdb5a5',
  newsHead: '#8f877b',
  ink: '#3b3149',
  outline: OUTLINE,
  skin: C.skin.base,
  pan: '#3d3b44',
  panRim: '#2b2a31',
  panInner: '#57555f',
  panShine: '#6d6b77',
  steel: '#c9ccd4',
  plate: '#f6f1e7',
  plateShade: '#ddd3c2',
  plateRim: '#5d7bb0',
  bowl: '#f4efe4',
  egg: '#f2c84a',
  eggLight: '#f8dc7c',
  flour: '#fbf8f0',
  chopstick: '#8a5a3a',
  basket: '#c9a36a',
  basketDark: '#a07d4a',
  ddangEdge: '#8e5626',
  ddang: '#c98a3c',
  ddangTop: '#e2ad5a',
  fishEdge: '#c99a3c',
  fish: '#f2d27a',
  fishTop: '#fbe7a0',
  stick: '#c9a36a',
  crab: '#d9665a',
  ham: '#eba7a4',
  scallion: '#78a37f',
  eggStrip: '#f2cd62',
  look: 'rgba(255,232,140,',
  lookAlert: 'rgba(255,120,100,',
  red: '#c8574f',
  yellow: '#f2d27a',
  white: '#ffffff',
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

/** 아래(가장 가까운 아이)부터 쌓아 올려 원근 순서를 고정한다. 남는 높이는 주로 벽으로 간다. */
export function sceneLayout(H: number) {
  const extra = Math.max(0, H - 180);
  const kidFeet = Math.round(H - 8 - extra * 0.12);
  // plateY = 전 소쿠리 중심. 아이 머리가 소쿠리 앞쪽에 살짝 겹친다 (아이가 더 가까움)
  const plateY = Math.round(kidFeet - 34 - extra * 0.1);
  const imoBottom = Math.round(plateY - 6 - extra * 0.06);
  const imoTop = imoBottom - IMO_H;
  const panY = imoTop - 5;
  const momHeadTop = panY - 40;
  return { kidFeet, plateY, imoBottom, imoTop, panY, momHeadTop, wallBottom: momHeadTop + 24 };
}
type Layout = ReturnType<typeof sceneLayout>;

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  W = LOGICAL_WIDTH;
  H = 210;
  private bg: HTMLCanvasElement | null = null;
  private momHeads = { [-1]: buildMomHead(-1).toCanvas(), 0: buildMomHead(0).toCanvas(), 1: buildMomHead(1).toCanvas() } as Record<-1 | 0 | 1, HTMLCanvasElement>;
  private momTorso = buildMomTorso().toCanvas();
  private imoSprites = [buildImo(false), buildImo(true)];
  private imo = this.imoSprites.map((s) => s.toCanvas());
  private imoSpans = this.imoSprites[0].rowSpans();
  private kidCache = new Map<string, HTMLCanvasElement>();
  private particles: Particle[] = [];
  private steam: Steam[] = [];
  private lastClock = 0;
  private flash = 0;

  private kidSprite(look: KidLook) {
    const key = `${look.down}|${look.cheeks}|${look.arms}`;
    let c = this.kidCache.get(key);
    if (!c) {
      c = buildKid(look).toCanvas();
      this.kidCache.set(key, c);
    }
    return c;
  }

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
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
    return { x: (CX + sim.mom.lean) / this.W, y: (sceneLayout(this.H).momHeadTop + sim.mom.rise - 2) / this.H };
  }

  burst(kind: 'grab' | 'swallow' | 'refill' | 'caught', x: number) {
    const L = sceneLayout(this.H);
    if (kind === 'grab') {
      // 접시에서 집을 때 부스러기
      for (let i = 0; i < 6; i++)
        this.particles.push({ x, y: L.plateY - 1, vx: (Math.random() - 0.5) * 20, vy: -8 - Math.random() * 10, life: 0.45, color: i % 2 ? P.ddangTop : P.fishTop });
    } else if (kind === 'swallow') {
      const y = L.kidFeet - KID_H + 4;
      for (let i = 0; i < 5; i++)
        this.particles.push({ x: x + (Math.random() - 0.5) * 12, y, vx: (Math.random() - 0.5) * 10, vy: -14 - Math.random() * 6, life: 0.5, color: '#fff1b8' });
    } else if (kind === 'refill') {
      for (let i = 0; i < 4; i++)
        this.particles.push({ x: x + (Math.random() - 0.5) * 8, y: L.plateY - 4, vx: 0, vy: -10 - Math.random() * 8, life: 0.5, color: '#fff1b8' });
    } else {
      this.flash = 0.25;
    }
  }

  // ───────── 정적 배경 ─────────

  private buildBackground(): HTMLCanvasElement {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    const L = sceneLayout(H);
    const R = (x: number, y: number, w: number, h: number, col: string) => {
      g.fillStyle = col;
      g.fillRect(x, y, w, h);
    };

    // 벽과 창호 (따뜻한 빛이 비치는 한지)
    R(0, 0, W, L.wallBottom, P.wall);
    R(0, L.wallBottom - 3, W, 3, P.wallShade);
    const winTop = 5;
    const winH = Math.max(16, L.wallBottom - 14);
    const ww = 32;
    for (const wx of [7, W - 7 - ww]) {
      R(wx - 2, winTop - 2, ww + 4, winH + 4, P.beam);
      R(wx, winTop, ww, winH, P.paper);
      R(wx, winTop + winH - 5, ww, 5, P.paperWarm);
      g.fillStyle = P.lattice;
      for (let lx = wx + 4; lx < wx + ww; lx += 5) g.fillRect(lx, winTop, 1, winH);
      for (let ly = winTop + 4; ly < winTop + winH; ly += 5) g.fillRect(wx, ly, ww, 1);
      R(wx + ww / 2 - 1, winTop, 2, winH, P.beam);
    }
    // 가운데 벽 장식: 붉은 매듭과 술
    R(CX - 1, 3, 2, 3, P.beamDark);
    R(CX - 3, 6, 6, 5, P.red);
    R(CX - 2, 7, 4, 3, '#e07a70');
    R(CX - 1, 11, 2, 2, P.red);
    R(CX - 2, 13, 1, 5, P.red);
    R(CX, 13, 1, 6, P.red);
    R(CX + 1, 13, 1, 5, P.red);
    // 기둥과 보
    R(0, 0, W, 2, P.beamDark);
    R(2, 0, 3, L.wallBottom, P.beam);
    R(W - 5, 0, 3, L.wallBottom, P.beam);
    R(0, L.wallBottom - 1, W, 2, P.beamDark);

    // 마루 (가로 널판)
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

    // 신문지 두 장
    const nTop = L.panY - 15;
    const nBottom = L.plateY + 8;
    this.newspaper(g, 2, nTop, 56, nBottom - nTop, 11);
    this.newspaper(g, 52, nTop + 3, 58, nBottom - nTop - 2, 29);

    // 프라이팬 양옆: 계란물 그릇·젓가락 / 밀가루 그릇
    this.bowl(g, 14, L.panY + 1, P.egg, P.eggLight);
    R(6, L.panY - 4, 14, 1, P.chopstick);
    R(7, L.panY - 3, 14, 1, P.chopstick);
    this.bowl(g, W - 14, L.panY, P.flour, '#ffffff');
    // 왼쪽: 꽃무늬 키친타월 롤
    const by = L.panY + 14;
    R(8, by - 10, 13, 13, P.outline);
    R(9, by - 9, 11, 11, '#fbf8f2');
    R(17, by - 9, 3, 11, '#e9e2d6');
    g.fillStyle = '#f4b8c6';
    for (const [fx, fy] of [[11, by - 7], [15, by - 4], [11, by - 1], [16, by]]) g.fillRect(fx, fy, 1, 1);
    this.ellipseOn(g, 14, by - 10, 6, 1, P.outline);
    this.ellipseOn(g, 14, by - 10, 5, 0, '#fbf8f2');
    R(13, by - 10, 3, 1, '#a08a78');
    // 오른쪽: 손질한 재료 쟁반 (생선살·고기 반죽·꼬치 재료)
    const tx = W - 28;
    const ty = L.panY + 10;
    R(tx, ty, 26, 10, P.outline);
    R(tx + 1, ty + 1, 24, 8, '#e9e2d2');
    for (let i = 0; i < 3; i++) {
      R(tx + 2 + i * 5, ty + 2, 4, 2, '#f3e8de');
      R(tx + 3 + i * 5, ty + 5, 3, 2, '#d9908a');
    }
    R(tx + 17, ty + 2, 6, 1, P.crab);
    R(tx + 17, ty + 4, 6, 1, P.scallion);
    R(tx + 17, ty + 6, 6, 1, P.ham);
    return c;
  }

  private newspaper(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number) {
    g.fillStyle = P.newsShade;
    g.fillRect(x + 1, y + 1, w, h);
    g.fillStyle = P.news;
    g.fillRect(x, y, w, h);
    g.fillStyle = P.newsHead;
    g.fillRect(x + 4, y + 3, Math.round(w * 0.5), 2);
    g.fillRect(x + w - 16, y + 9, 12, 8);
    g.fillStyle = P.newsText;
    const cols = 3;
    const cw = Math.floor((w - 8) / cols);
    for (let ci = 0; ci < cols; ci++) {
      for (let ly = y + 9; ly < y + h - 3; ly += 3) {
        if (ci === cols - 1 && ly < y + 19) continue;
        const len = cw - 2 - Math.round(hash(ly * 7 + ci + seed) * 5);
        g.fillRect(x + 4 + ci * cw, ly, len, 1);
      }
    }
    g.fillStyle = P.newsShade;
    g.fillRect(x, y + Math.round(h / 2), w, 1);
  }

  private bowl(g: CanvasRenderingContext2D, cx: number, cy: number, fill: string, shine: string) {
    this.ellipseOn(g, cx, cy + 2, 9, 4, P.outline);
    this.ellipseOn(g, cx, cy + 2, 8, 3, P.plateShade);
    this.ellipseOn(g, cx, cy, 9, 4, P.outline);
    this.ellipseOn(g, cx, cy, 8, 3, P.bowl);
    this.ellipseOn(g, cx, cy, 6, 2, fill);
    g.fillStyle = shine;
    g.fillRect(cx - 3, cy - 1, 3, 1);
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
  private line(x0: number, y0: number, x1: number, y1: number, w: number, col: string) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    this.ctx.fillStyle = col;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      this.ctx.fillRect(Math.round(x0 + (x1 - x0) * t - w / 2), Math.round(y0 + (y1 - y0) * t - w / 2), w, w);
    }
  }
  /** 윤곽선 있는 팔 + 손 */
  private limb(x0: number, y0: number, x1: number, y1: number, w: number, col: string) {
    this.line(x0, y0, x1, y1, w + 2, P.outline);
    this.line(x0, y0, x1, y1, w, col);
    this.R(x1 - 2, y1 - 2, 4, 4, P.outline);
    this.R(x1 - 1, y1 - 1, 2, 2, P.skin);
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

  // ───────── 전 ─────────

  /** 전 하나 (0 동그랑땡 · 1 명태전 · 2 산적). bite 0~1 만큼 베어 먹힘 */
  private jeon(type: number, cx: number, cy: number, bite = 0) {
    const x = Math.round(cx);
    const y = Math.round(cy);
    if (type === 0) {
      this.ell(x, y, 3, 2, P.ddangEdge);
      this.ell(x, y, 2, 1, P.ddang);
      this.R(x - 1, y - 1, 2, 1, P.ddangTop);
      this.R(x + 1, y, 1, 1, P.crab);
      this.R(x - 2, y, 1, 1, P.scallion);
    } else if (type === 1) {
      this.R(x - 3, y - 2, 7, 4, P.fishEdge);
      this.R(x - 4, y - 1, 9, 2, P.fishEdge);
      this.R(x - 3, y - 1, 7, 2, P.fish);
      this.R(x - 2, y - 2, 4, 1, P.fishTop);
      this.R(x + 1, y, 1, 1, '#fff6d8');
    } else {
      this.R(x - 5, y, 11, 1, P.stick);
      const cols = [P.crab, P.ham, P.scallion, P.eggStrip];
      for (let i = 0; i < 4; i++) this.R(x - 4 + i * 2, y - 2, 2, 4, cols[i]);
    }
    if (bite > 0.4) {
      this.R(x + 1, y - 2, 3, 1, P.skin);
      if (bite > 0.7) this.R(x, y - 1, 4, 1, P.skin);
    }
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

  private momState(sim: Sim) {
    return sim.phase === 'play' || (sim.phase === 'end' && sim.gameOver) ? sim.mom.state : 'cook';
  }

  private momPose(sim: Sim, L: Layout) {
    const m = sim.mom;
    const shake = m.state === 'angry' && m.t < 0.6 ? (Math.floor(sim.clock * 30) % 2 ? 1 : -1) : 0;
    const headX = Math.round(CX + m.lean - MOM_HEAD_W / 2) + shake;
    const headY = Math.round(L.momHeadTop + m.rise);
    const torsoX = Math.round(CX + m.lean * 0.6 - MOM_TORSO_W / 2) + shake;
    return { headX, headY, torsoX, torsoY: headY + 18 };
  }

  /** 엄마 몸·얼굴. 고개 방향과 눈동자만으로 어디를 보는지 알 수 있게 그린다. */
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
    const brown = '#9b5a50';
    // 흰자 2×2 + 눈동자. side: -1 왼쪽, 0 가운데, 1 오른쪽, 2 아래(내려다봄)
    const openEyes = (side: number) => {
      for (const ex of [lx, rx]) {
        this.R(ex, ey - 1, 2, 2, P.white);
        if (side === 0 || side === 2) this.R(ex, ey, 2, 1, ink);
        else this.R(ex + (side < 0 ? 0 : 1), ey - 1, 1, 2, ink);
      }
    };
    const gazeSide = m.gaze < -0.15 ? -1 : m.gaze > 0.15 ? 1 : 0;

    if (state !== 'angry') {
      this.R(lx - 1, cy, 2, 1, C.blush);
      this.R(rx + 1, cy, 2, 1, C.blush);
    }
    switch (state) {
      case 'cook':
        // 프라이팬을 내려다보는 눈 + 살짝 웃는 입
        this.R(lx, ey + 1, 2, 1, ink);
        this.R(rx, ey + 1, 2, 1, ink);
        this.R(mx - 1, my, 1, 1, '#b8655c');
        this.R(mx + 1, my, 1, 1, '#b8655c');
        this.R(mx, my + 1, 1, 1, '#b8655c');
        break;
      case 'glance':
      case 'look':
        // 눈동자가 먼저 가고(예고), 고개·상체가 따라간다
        openEyes(m.side);
        this.R(mx - 1, my, 3, 1, brown);
        break;
      case 'focusStop':
        // 뒤집개를 멈추고 멈칫
        openEyes(2);
        this.R(mx, my, 1, 1, brown);
        break;
      case 'focusSuspect':
        // 실눈 + 한쪽 눈썹 치켜듦
        this.R(lx, ey, 2, 1, ink);
        this.R(rx, ey, 2, 1, ink);
        this.R(lx, ey + 1, 1, 1, ink);
        this.R(rx + 1, ey + 1, 1, 1, ink);
        this.R(rx, ey - 3, 2, 1, ink);
        this.R(lx, ey - 2, 2, 1, ink);
        this.R(mx - 1, my, 3, 1, brown);
        this.R(mx + 1, my - 1, 1, 1, brown);
        break;
      case 'focusRise':
      case 'focusSweep':
      case 'focusStare':
        // 눈을 크게 뜨고 훑어봄 / 빤히 봄 (찌푸린 눈썹)
        openEyes(gazeSide);
        this.R(lx, ey - 2, 2, 1, P.white);
        this.R(rx, ey - 2, 2, 1, P.white);
        if (gazeSide !== 0) {
          this.R(lx + (gazeSide < 0 ? 0 : 1), ey - 2, 1, 1, ink);
          this.R(rx + (gazeSide < 0 ? 0 : 1), ey - 2, 1, 1, ink);
        }
        if (state === 'focusStare') {
          this.R(lx, ey - 4, 1, 1, ink);
          this.R(lx + 1, ey - 3, 1, 1, ink);
          this.R(rx + 1, ey - 4, 1, 1, ink);
          this.R(rx, ey - 3, 1, 1, ink);
        }
        this.R(mx - 1, my, 3, 1, brown);
        break;
      default: {
        // 화난 얼굴: 세모 눈썹, 벌린 입, 빨간 볼
        this.R(lx - 1, ey - 2, 1, 1, ink);
        this.R(lx, ey - 1, 2, 1, ink);
        this.R(rx, ey - 1, 2, 1, ink);
        this.R(rx + 2, ey - 2, 1, 1, ink);
        this.R(lx, ey + 1, 2, 1, ink);
        this.R(rx, ey + 1, 2, 1, ink);
        this.R(mx - 1, my - 1, 3, 2, '#7d3330');
        this.R(lx - 2, cy - 1, 2, 2, P.red);
        this.R(rx + 2, cy - 1, 2, 2, P.red);
      }
    }
    return { x: headX + MOM_HEAD_W / 2, top: headY };
  }

  private drawMomArms(sim: Sim, L: Layout) {
    const { headY, torsoX, torsoY } = this.momPose(sim, L);
    const ls = { x: torsoX + 4, y: torsoY + 10 };
    const rs = { x: torsoX + MOM_TORSO_W - 5, y: torsoY + 10 };
    const panTop = L.panY - 7;
    const state = this.momState(sim);
    const blouse = C.blouse.shade;
    const lean = sim.mom.lean;
    if (state === 'cook' || state === 'glance' || state === 'focusStop' || state === 'focusSuspect') {
      // 뒤집개로 전 뒤집기. 집중 감시 예고 땐 뒤집개가 그 자리에 멈춘다.
      const frozen = state === 'focusStop' || state === 'focusSuspect';
      // 엄마는 팬 뒷줄 담당
      const clock = frozen ? Math.floor(sim.clock / 1.3) * 1.3 : sim.clock;
      const flip = Math.floor(clock / 1.3) % 3;
      const sx = CX + (flip - 1) * 14;
      const sy = L.panY - 2 - (frozen ? 3 : 0);
      this.R(sx - 3, sy + 1, 6, 2, P.steel);
      this.line(sx + 2, sy + 1, sx + 6, sy - 3, 1, P.chopstick);
      this.limb(ls.x, ls.y, CX - 22, panTop + 2, 3, blouse);
      this.limb(rs.x, rs.y, sx + 6, sy - 4, 3, blouse);
    } else if (state === 'angry') {
      // 뒤집개를 쳐들고 화냄
      this.R(rs.x + 3, headY - 6, 3, 6, P.steel);
      this.limb(rs.x, rs.y, rs.x + 4, headY + 1, 3, blouse);
      this.limb(ls.x, ls.y, ls.x - 3, ls.y + 9, 3, blouse);
    } else {
      // 팬 가장자리를 짚고 몸을 내밀거나 세움
      this.limb(ls.x, ls.y, CX - 14 + lean * 0.3, panTop + 1, 3, blouse);
      this.limb(rs.x, rs.y, CX + 14 + lean * 0.3, panTop + 1, 3, blouse);
    }
  }

  private drawPan(sim: Sim, L: Layout) {
    const w = 54;
    const h = 15;
    const x = CX - w / 2;
    const y = L.panY - 7;
    this.R(x - 4, y + 5, 5, 3, P.panRim);
    this.R(x + w - 1, y + 5, 5, 3, P.panRim);
    this.R(x, y + h - 1, w, 3, P.panRim);
    this.R(x + 1, y + h + 2, w - 2, 1, 'rgba(0,0,0,0.2)');
    this.R(x, y, w, h, P.panRim);
    this.R(x + 1, y + 1, w - 2, h - 2, P.pan);
    this.R(x + 2, y + 2, w - 4, h - 4, P.panInner);
    this.ctx.fillStyle = P.panShine;
    for (let i = 0; i < 6; i++) {
      const px = x + 4 + Math.round(hash(i + 33) * (w - 8));
      const py = y + 3 + Math.round(hash(i + 44) * (h - 6));
      if ((Math.floor(sim.clock * 3) + i) % 3) this.ctx.fillRect(px, py, 1, 1);
    }
    this.line(x + w + 3, y + 7, x + w + 8, y - 4, 1, '#2b2a31');
    // 뒷줄은 엄마, 앞줄은 이모가 뒤집는다
    const frozen = this.momState(sim) === 'focusStop' || this.momState(sim) === 'focusSuspect';
    const momFlip = Math.floor(sim.clock / 1.3) % 3;
    const momT = (sim.clock % 1.3) / 1.3;
    const imo = this.imoCook(sim);
    for (let i = 0; i < 6; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      let jy = y + 5 + row * 5;
      if (row === 0 && !frozen && col === momFlip && momT < 0.25) jy -= Math.round(Math.sin((momT / 0.25) * Math.PI) * 4);
      if (row === 1 && col === imo.flipCol && imo.flipT < 0.25) jy -= Math.round(Math.sin((imo.flipT / 0.25) * Math.PI) * 4);
      // 이모가 막 올려놓는 자리는 전이 놓이기 전까지 비어 있음
      if (row === 1 && col === 0 && imo.dip < 0.55) continue;
      this.jeon((i + row) % 3, CX + (col - 1) * 14, jy);
    }
  }

  /**
   * 이모 전 부치기 동작 시계.
   * 오른손: 뒤집개로 앞줄 가운데·오른쪽 전을 번갈아 뒤집음 / 왼손: 계란물에 적신 전을 앞줄 왼쪽에 올림
   */
  private imoCook(sim: Sim) {
    const FLIP = 1.1;
    const DIP = 2.6;
    const ft = sim.clock + 0.45;
    return {
      flipCol: 1 + (Math.floor(ft / FLIP) % 2),
      flipT: (ft % FLIP) / FLIP,
      /** 0~1: 0~0.3 계란물 묻히기 · 0.3~0.55 팬으로 옮기기 · 0.55~0.75 올려놓기 · 0.75~1 돌아오기 */
      dip: (sim.clock % DIP) / DIP,
    };
  }

  /** 통통한 팔: 어깨 → 팔꿈치 → 손 (굵은 소매 + 동그란 손) */
  private chubbyArm(sx: number, sy: number, ex: number, ey: number, hx: number, hy: number, sleeve: string) {
    this.line(sx, sy, ex, ey, 8, P.outline);
    this.line(ex, ey, hx, hy, 7, P.outline);
    this.line(sx, sy, ex, ey, 6, sleeve);
    this.line(ex, ey, hx, hy, 5, sleeve);
    this.ell(hx, hy, 3, 2, P.outline);
    this.ell(hx, hy, 2, 1, P.skin);
  }

  private drawImoArms(sim: Sim, L: Layout, x: number, y: number, skipLeft: boolean, skipRight: boolean) {
    const c = this.imoCook(sim);
    const sleeve = C.sleeve.base;
    const frontY = L.panY + 4; // 팬 앞줄 전 높이
    // 오른손: 뒤집개
    if (!skipRight) {
      const jx = CX + (c.flipCol - 1) * 14;
      const lift = c.flipT < 0.25 ? Math.round(Math.sin((c.flipT / 0.25) * Math.PI) * 3) : 0;
      const hx = jx + 6;
      const hy = frontY + 3 - lift;
      const sx = x + 44;
      const sy = y + 30;
      const ex = x + 50;
      const ey = y + 19;
      this.chubbyArm(sx, sy, ex, ey, hx, hy, sleeve);
      // 뒤집개: 손에서 전 밑으로
      this.line(hx - 1, hy - 1, jx + 2, frontY + 1 - lift, 1, P.chopstick);
      this.R(jx - 2, frontY + 1 - lift, 5, 2, P.steel);
    }
    // 왼손: 계란물 그릇 ↔ 팬 앞줄 왼쪽
    if (!skipLeft) {
      const bowl = { x: 16, y: L.panY + 1 };
      const pan = { x: CX - 14, y: frontY + 1 };
      let t: number;
      if (c.dip < 0.3) t = 0;
      else if (c.dip < 0.55) t = (c.dip - 0.3) / 0.25;
      else if (c.dip < 0.75) t = 1;
      else t = 1 - (c.dip - 0.75) / 0.25;
      const dipBob = c.dip < 0.3 ? Math.round(Math.abs(Math.sin(c.dip * 30)) * 2) : 0;
      const hx = bowl.x + (pan.x - bowl.x) * t;
      const hy = bowl.y + (pan.y - bowl.y) * t + dipBob - Math.round(Math.sin(t * Math.PI) * 4);
      const sx = x + 16;
      const sy = y + 30;
      const ex = x + 10;
      const ey = y + 19;
      this.chubbyArm(sx, sy, ex, ey, hx, hy, sleeve);
      // 젓가락으로 집은 계란옷 입은 전 (올려놓기 전까지)
      if (c.dip < 0.6) {
        this.line(hx, hy, hx + 4, hy - 3, 1, P.chopstick);
        this.jeon(1, hx + 4, hy - 1);
      }
    }
  }

  private drawSteam(sim: Sim, L: Layout, dt: number) {
    if (!sim.paused && Math.random() < dt * 6) this.steam.push({ x: CX - 20 + Math.random() * 40, y: L.panY - 8, life: 1, phase: Math.random() * 6 });
    for (const s of this.steam) {
      if (!sim.paused) {
        s.y -= dt * 9;
        s.life -= dt * 0.9;
        s.phase += dt * 4;
      }
      this.ctx.fillStyle = `rgba(255,255,255,${(Math.max(0, s.life) * 0.55).toFixed(2)})`;
      const x = Math.round(s.x + Math.sin(s.phase) * 1.5);
      this.ctx.fillRect(x, Math.round(s.y), 1, 2);
      this.ctx.fillRect(x + 1, Math.round(s.y) - 2, 1, 1);
    }
    this.steam = this.steam.filter((s) => s.life > 0);
  }

  private drawImo(sim: Sim, L: Layout) {
    const x = Math.round(sim.imo.x) - Math.floor(IMO_W / 2);
    const y = L.imoTop + (Math.floor(sim.clock * 2) % 2);
    this.ctx.fillStyle = 'rgba(60,40,30,0.22)';
    this.ctx.fillRect(x + 2, L.imoBottom - 1, IMO_W - 4, 2);
    const elbow = Math.floor(sim.clock / 0.65) % 3 === 0 ? 1 : 0;
    this.ctx.drawImage(this.imo[elbow], x, y);

    // 비어 있던 자리에 전을 담아 주는 팔 (그쪽 손은 잠시 요리를 멈춘다)
    const imo = sim.imo;
    const slot = sim.slots[imo.refillSlot];
    const refilling = imo.refillT > 0 && !!slot;
    const refillLeft = refilling && slot.x < sim.imo.x;
    this.drawImoArms(sim, L, x, y, refillLeft, refilling && !refillLeft);
    if (refilling) {
      const arm = slot.x < sim.imo.x ? IMO_ARMS.left : IMO_ARMS.right;
      const fx = x + arm.x;
      const fy = y + arm.y;
      const tx = slot.x;
      const ty = L.plateY - 3;
      const p = 1 - imo.refillT / BASKET.REFILL_ANIM;
      const reach = Math.sin(Math.min(1, p) * Math.PI);
      const hx = fx + (tx - fx) * reach;
      const hy = fy + (ty - fy) * reach;
      this.limb(fx, fy, hx, hy, 4, C.sleeve.base);
      if (p < 0.5) this.jeon(slot.type, hx, hy - 3);
    }
  }

  /**
   * 엄마 시야: 눈에서 퍼져 나오는 노란 빛.
   * 일반 감시 땐 이모 몸 뒤로 그림자가 생겨 숨을 자리가 보인다 (엄마가 기울면 그림자가 반대로 밀림).
   * 집중 감시 땐 그림자 없이 훑고, 빤히 볼 땐 아래 전체를 비춘다.
   * 아이 줄(kidRow)에서의 가로 범위가 logic.ts 판정과 정확히 같다.
   */
  private drawSight(sim: Sim, L: Layout, face: { x: number; top: number }) {
    if (sim.phase !== 'play') return;
    const st = sim.mom.state;
    const preview = st === 'glance';
    const focus = st === 'focusSweep' || st === 'focusStare';
    if (!preview && st !== 'look' && !focus) return;

    const { ctx, W } = this;
    const v = viewGeometry(sim);
    const ax = v.eyeX;
    const ay = face.top + MOM_FACE.eyeY;
    const kidRow = L.kidFeet - Math.round(KID_H / 2);
    const top = L.panY + 9;
    const bottom = L.kidFeet + 2;
    const imoX = Math.round(sim.imo.x) - Math.floor(IMO_W / 2);
    const imoY = L.imoTop;
    const imoMid = imoY + Math.round(IMO_H * 0.55);
    const imoHalf = 24;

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
      // 이모 그림자: 몸 중간에서 시작해 아이 줄에서 판정용 가림 범위가 된다
      let s0 = Infinity;
      let s1 = -Infinity;
      if (!focus && y >= imoMid) {
        const s = (y - imoMid) / (kidRow - imoMid);
        s0 = Math.round(sim.imo.x - imoHalf + (v.shieldC - VIEW.SHIELD_HALF - (sim.imo.x - imoHalf)) * s);
        s1 = Math.round(sim.imo.x + imoHalf + (v.shieldC + VIEW.SHIELD_HALF - (sim.imo.x + imoHalf)) * s);
      }
      // 이모 몸 위에는 빛을 칠하지 않는다
      const span = this.imoSpans[y - imoY];
      const b0 = span ? imoX + span[0] : Infinity;
      const b1 = span ? imoX + span[1] : -Infinity;
      for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
        if (x >= s0 && x <= s1) continue;
        if (x >= b0 && x <= b1) continue;
        const edge = x === x0 || x === x1 || x === s0 - 1 || x === s1 + 1;
        // 가장자리는 진하게, 안쪽은 가로줄 무늬로 살짝 반짝이게
        const a = edge ? alpha * 2.4 : (y + Math.floor(sim.clock * 6)) % 4 === 0 ? alpha * 1.5 : alpha;
        ctx.fillStyle = `rgba(${rgb},${Math.min(0.9, a).toFixed(2)})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  /** 키친타월을 깐 커다란 대나무 소쿠리에 세 가지 전이 섞여 담겨 있다 */
  private drawBasket(sim: Sim, L: Layout) {
    const { CX: cx, RX: rx, RY: ry } = BASKET;
    const cy = L.plateY;
    // 그림자 · 테두리 · 엮은 대나무
    this.ell(cx, cy + 3, rx, ry, 'rgba(60,40,30,0.25)');
    this.ell(cx, cy, rx + 1, ry + 1, P.outline);
    this.ell(cx, cy, rx, ry, P.basket);
    this.ctx.fillStyle = P.basketDark;
    for (let dy = -ry + 1; dy < ry; dy++) {
      const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy / (ry + 0.5)) ** 2)));
      for (let x = cx - hw + 1; x < cx + hw; x++) if ((x + dy * 2) % 4 === 0) this.ctx.fillRect(x, cy + dy, 1, 1);
    }
    // 안쪽 + 꽃무늬 키친타월 (가장자리 구김)
    this.ell(cx, cy - 1, rx - 4, ry - 3, P.basketDark);
    this.ell(cx, cy - 1, rx - 6, ry - 4, '#f8f3e8');
    this.ctx.fillStyle = '#e8dfcf';
    for (let x = cx - rx + 9; x < cx + rx - 8; x += 7) this.ctx.fillRect(x, cy - ry + 4 + ((x >> 3) % 2), 3, 1);
    this.ctx.fillStyle = '#f4b8c6';
    for (let x = cx - rx + 12; x < cx + rx - 10; x += 13) this.ctx.fillRect(x, cy + 2 + ((x >> 2) % 2), 1, 1);
    // 뒷줄 먼저 (원근)
    const order = sim.slots.map((_, i) => i).sort((a, b) => sim.slots[a].index - sim.slots[b].index);
    for (const i of order) {
      const s = sim.slots[i];
      if (s.has) this.jeon(s.type, s.x, cy + BASKET.ROWS[s.index]);
      else if (s.index === 1) this.R(s.x, cy + BASKET.ROWS[1] + 1, 1, 1, s.type === 0 ? P.ddang : s.type === 1 ? P.fish : P.crab); // 부스러기
    }
    // 앞쪽 테두리 (전 앞을 살짝 가려 깊이감)
    this.ctx.fillStyle = P.basket;
    for (let dy = ry - 3; dy <= ry - 1; dy++) {
      const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy / (ry + 0.5)) ** 2)));
      this.ctx.fillRect(cx - hw + 1, cy + dy, hw * 2 - 1, 1);
    }
    this.ctx.fillStyle = P.basketDark;
    for (let x = cx - rx + 4; x < cx + rx - 3; x += 3) this.ctx.fillRect(x, cy + ry - 2, 1, 1);
  }

  private drawKid(sim: Sim, L: Layout) {
    const k = sim.kid;
    let x = Math.round(k.x) - Math.floor(KID_W / 2);
    let y = L.kidFeet - KID_H;
    if (k.moving) y -= Math.floor(sim.clock * 16) % 2; // 종종걸음
    const startled = k.stun > KID.STUN - 0.8;
    if (startled) x += Math.floor(sim.clock * 30) % 2 ? 1 : -1;

    const cheeks: KidLook['cheeks'] = k.eat === 'chew' ? (Math.floor(sim.clock * 7) % 2 ? 2 : 1) : k.eat === 'swallow' ? 1 : 0;
    const reaching = k.eat === 'reach';
    const look: KidLook = { down: k.headDown, cheeks, arms: startled ? 'up' : reaching ? 'reach' : 'down' };

    this.ctx.fillStyle = 'rgba(60,40,30,0.25)';
    this.ctx.fillRect(x + 3, L.kidFeet - 1, KID_W - 6, 2);
    this.ctx.drawImage(this.kidSprite(look), x, y);

    if (reaching) {
      // 오른팔을 쭉 뻗어 접시의 전을 집는다
      const sx = x + KID_SHOULDER.x;
      const sy = y + KID_SHOULDER.y + (k.headDown ? 1 : 0);
      const slot = sim.slots[k.slot];
      const tx = slot ? slot.x : k.x + 2;
      const ty = slot ? L.plateY + BASKET.ROWS[slot.index] : L.plateY + 2;
      // 큰 머리를 피해 팔꿈치를 옆으로 빼서 뻗는다
      const ex = sx + 4;
      const ey = sy - 5;
      const ext = 0.3 + Math.min(1, k.reach) * 0.7;
      const hx = ex + (tx - ex) * ext;
      const hy = ey + (ty - ey) * ext;
      this.line(sx, sy, ex, ey, 5, P.outline);
      this.line(ex, ey, hx, hy, 5, P.outline);
      this.line(sx, sy, ex, ey, 3, C.jacket.base);
      this.limb(ex, ey, hx, hy, 3, C.jacket.base);
      C.saekdong.forEach((col, i) => {
        const t = 0.45 + i * 0.12;
        this.R(ex + (hx - ex) * t - 1, ey + (hy - ey) * t - 1, 3, 2, col);
      });
    }
    // 삼키는 순간: 꿀꺽
    if (k.eat === 'swallow') {
      this.R(x + 12, y + 20, 3, 1, P.white);
      this.R(x + 13, y + 21, 1, 1, P.white);
    }

    if (sim.phase !== 'play') return;
    const innocent = !k.headDown && !isMouthFull(sim) && k.stun === 0;
    // 들킴: 느낌표 + 땀방울
    if (k.stun > 0) {
      this.bubble(x + 13, y - 13, GLYPH_EX, P.red, P.white);
      this.sweat(x + 26, y + 1, sim.clock);
    } else if (sim.exposed) {
      // 엄마 시야에 드러나 있음: 식은땀
      this.sweat(x + 26, y + 1, sim.clock);
    }
    // 엄마가 보는 동안 고개 들고 모르는 척: 휘파람 음표
    if (innocent && isWatching(sim) && Math.floor(sim.clock * 2) % 2) this.glyph(GLYPH_NOTE, x + 22, y - 6, P.ink);
  }

  private sweat(x: number, y: number, clock: number) {
    const dy = Math.floor(clock * 4) % 3;
    this.R(x, y + dy, 1, 2, '#9fc6e8');
    this.R(x - 1, y + dy + 2, 3, 1, '#9fc6e8');
  }

  private drawSignals(sim: Sim, face: { x: number; top: number }) {
    const state = this.momState(sim);
    if (sim.phase !== 'play' && state !== 'angry') return;
    const cx = Math.round(face.x) + 14;
    const top = Math.max(1, face.top - 6);
    if (state === 'focusStop') this.bubble(cx, top, GLYPH_DOTS, P.white, P.ink);
    else if (state === 'focusSuspect') this.bubble(cx, top, GLYPH_Q, P.white, P.ink);
    else if (isFocus(state)) this.bubble(cx, top, GLYPH_EX, P.yellow, P.ink);
    else if (state === 'angry' && Math.floor(sim.clock * 6) % 2) {
      this.R(face.x - 12, face.top + 2, 2, 2, P.white);
      this.R(face.x + 11, face.top + 1, 2, 2, P.white);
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

