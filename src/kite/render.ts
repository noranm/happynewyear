// 저해상도 캔버스(가로 LOGICAL_WIDTH px)에 도트로 그린 뒤 CSS로 확대한다.
// 그리기는 정수 좌표의 fillRect / drawImage라 픽셀 경계가 선명하게 유지된다.
// 배경은 레이어별 캔버스로 한 번만 그려 두고, 매 프레임엔 카메라 고도 × 패럴랙스 배율만큼 내려 그린다.

import { Camera, PARALLAX } from './camera';
import { zoneCenterNow } from './logic';
import { ghostScreenPos, type Ghost } from './multiplayer';
import {
  buildGhostKiteSprites,
  buildKidSprite,
  buildKiteSprite,
  buildPouchSprite,
  GHOST_COLORS,
  KID_HAND,
  PALETTE as P,
} from './sprites';

const POUCH_LIFE = 1.2;
import type { Sim } from './types';

export const LOGICAL_WIDTH = 144;

type RGB = readonly [number, number, number];

interface Flake { x: number; y: number; vy: number; size: number; phase: number }
interface Streak { x: number; y: number; len: number; life: number; dir: number; speed: number }
interface Cloud { x: number; y: number; w: number; speed: number }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number }

/** 화면 비율로 정한 레이아웃. 연의 위치(logic.ts)와 맞물린다. */
export function sceneLayout(W: number, H: number) {
  const feetY = Math.round(H * 0.93);
  return {
    feetY,
    kidX: Math.round(W * 0.2),
    gauge: {
      x: W - 24,
      y: Math.round(H * 0.14),
      w: 16,
      h: Math.round(H * 0.6),
    },
  };
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const rgb = (c: RGB) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** 고도별 하늘색 (위, 아래). 눈 오는 흐린 하늘 → 맑은 겨울 하늘 → 높고 짙은 하늘 */
const SKY_STOPS: ReadonlyArray<{ alt: number; top: RGB; bottom: RGB }> = [
  { alt: 0, top: [159, 178, 207], bottom: [223, 228, 236] },
  { alt: 1.2, top: [140, 168, 208], bottom: [214, 225, 240] },
  { alt: 2.1, top: [104, 150, 208], bottom: [184, 212, 240] },
  { alt: 3.2, top: [78, 120, 188], bottom: [168, 202, 236] },
];

function skyAt(alt: number): { top: RGB; bottom: RGB } {
  const s = SKY_STOPS;
  if (alt <= s[0].alt) return s[0];
  for (let i = 0; i < s.length - 1; i++) {
    if (alt <= s[i + 1].alt) {
      const t = (alt - s[i].alt) / (s[i + 1].alt - s[i].alt);
      return { top: mixRGB(s[i].top, s[i + 1].top, t), bottom: mixRGB(s[i].bottom, s[i + 1].bottom, t) };
    }
  }
  return s[s.length - 1];
}

type LayerName = 'peaks' | 'farRidge' | 'nearRidge' | 'valley' | 'backVillage' | 'front';

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private W = LOGICAL_WIDTH;
  private H = 256;
  private layers: Partial<Record<LayerName, HTMLCanvasElement>> = {};
  private kite = buildKiteSprite();
  private kid = buildKidSprite();
  private pouch = buildPouchSprite();
  private ghostKites = buildGhostKiteSprites();
  private pouches: Array<{ x: number; y: number; life: number }> = [];
  private flakes: Flake[] = [];
  private streaks: Streak[] = [];
  private clouds: Cloud[] = [];
  private sparks: Spark[] = [];
  private lastClock = 0;
  readonly camera = new Camera();

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** 컨테이너 비율에 맞춰 논리 해상도를 정한다 (가로 고정, 세로 가변) */
  resize(cssW: number, cssH: number) {
    const H = Math.max(200, Math.min(420, Math.round((LOGICAL_WIDTH * cssH) / Math.max(1, cssW))));
    if (H === this.H && this.layers.front) return;
    this.H = H;
    this.canvas.width = this.W;
    this.canvas.height = H;
    this.ctx.imageSmoothingEnabled = false;
    this.buildLayers();
    this.seedParticles();
  }

  /** 반짝임 효과 (화면 비율 좌표) */
  /** 복주머니가 연 옆에서 튀어 오르는 연출 (개수만큼, 살짝 엇갈리게) */
  pouchPop(fx: number, fy: number, count: number) {
    for (let i = 0; i < count; i++) {
      this.pouches.push({ x: fx * this.W + 8 + i * 6, y: fy * this.H - 4 - i * 2, life: POUCH_LIFE });
    }
  }

  burst(fx: number, fy: number, kind: 'good' | 'perfect' | 'combo') {
    const x = fx * this.W;
    const y = fy * this.H;
    const n = kind === 'good' ? 8 : kind === 'perfect' ? 14 : 20;
    const colors = [P.sparkle, P.snow, P.yellow];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const sp = 14 + Math.random() * (kind === 'combo' ? 34 : 22);
      this.sparks.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 6,
        life: 0.7 + Math.random() * 0.4,
        color: colors[i % colors.length],
        size: i % 4 === 0 ? 2 : 1,
      });
    }
  }

  private seedParticles() {
    const { W, H } = this;
    this.flakes = Array.from({ length: 70 }, (_, i) => ({
      x: hash(i) * W,
      y: hash(i + 99) * H,
      vy: 8 + hash(i + 7) * 14,
      size: hash(i + 3) > 0.82 ? 2 : 1,
      phase: hash(i + 5) * Math.PI * 2,
    }));
    this.clouds = Array.from({ length: 7 }, (_, i) => ({
      x: hash(i + 40) * (W + 40) - 20,
      y: (i / 7) * (H + 40) - 20,
      w: 14 + Math.round(hash(i + 50) * 18),
      speed: 1.5 + hash(i + 60) * 3,
    }));
    this.streaks = [];
    this.sparks = [];
  }

  // ───────── 배경 레이어 (정적, 크기가 바뀔 때만 다시 그림) ─────────

  private newLayer(): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = this.W;
    c.height = this.H;
    return [c, c.getContext('2d')!];
  }

  private buildLayers() {
    const { W, H } = this;
    const { feetY } = sceneLayout(W, H);

    // 높은 산봉우리
    const [peaks, pg] = this.newLayer();
    this.peaks(pg);
    // 먼 산 능선 / 가까운 산 능선
    const [farRidge, fg] = this.newLayer();
    this.ridge(fg, Math.round(H * 0.6), 9, 0.07, 1.3, P.mountainFar);
    const [nearRidge, ng] = this.newLayer();
    this.ridge(ng, Math.round(H * 0.68), 6, 0.11, 4.1, P.mountainNear);

    // 멀리 보이는 마을 전체 (작은 지붕들이 산기슭에 모여 있음)
    const [valley, vg] = this.newLayer();
    this.valleyVillage(vg);

    // 뒷줄 한옥
    const [back, bg] = this.newLayer();
    const backBase = Math.round(H * 0.79);
    this.pine(bg, 8, backBase + 1, 16);
    this.hanok(bg, 34, backBase, 30, 10, 7, 3);
    this.hanok(bg, 100, backBase - 2, 36, 11, 8, 8);
    this.pine(bg, 134, backBase, 20);

    // 앞: 돌담, 큰 한옥, 마당
    const [front, g] = this.newLayer();
    const wallTop = Math.round(H * 0.84);
    this.stoneWall(g, 0, wallTop, W, feetY - 6 - wallTop);
    this.hanok(g, 104, feetY - 5, 44, 16, 10, 21);
    g.fillStyle = P.snow;
    g.fillRect(0, feetY - 6, W, H - feetY + 6);
    g.fillStyle = P.snowShade;
    for (let x = 0; x < W; x++) {
      if (hash(x + 500) > 0.55) g.fillRect(x, feetY - 6, 1, 1);
      if (hash(x + 900) > 0.93) g.fillRect(x, feetY + 2 + Math.round(hash(x) * (H - feetY - 3)), 2, 1);
    }
    for (let i = 0; i < 5; i++) g.fillRect(4 + i * 7, feetY + 3 + (i % 2) * 2, 2, 1);

    this.layers = { peaks, farRidge, nearRidge, valley, backVillage: back, front };
  }

  private peaks(g: CanvasRenderingContext2D) {
    const { W, H } = this;
    const tops = [
      { x: 18, y: H * 0.4, s: 0.95 },
      { x: 66, y: H * 0.33, s: 0.8 },
      { x: 118, y: H * 0.42, s: 1.05 },
    ];
    for (let x = 0; x < W; x++) {
      let y = H;
      let snowLine = 0;
      for (const p of tops) {
        const py = p.y + Math.abs(x - p.x) * p.s + (hash(x * 3 + p.x) > 0.7 ? 1 : 0);
        if (py < y) {
          y = py;
          snowLine = p.y + 10 + Math.round(hash(x + p.x) * 4);
        }
      }
      y = Math.round(y);
      g.fillStyle = x % 7 < 3 ? P.peakShade : P.peak;
      g.fillRect(x, y, 1, H - y);
      if (y < snowLine) {
        g.fillStyle = P.snow;
        g.fillRect(x, y, 1, Math.round(snowLine - y));
        g.fillStyle = P.snowShade;
        g.fillRect(x, Math.round(snowLine), 1, 1);
      }
    }
  }

  private ridge(g: CanvasRenderingContext2D, baseY: number, amp: number, freq: number, seed: number, color: string) {
    for (let x = 0; x < this.W; x++) {
      const y = Math.round(baseY - amp * (0.6 * Math.sin(x * freq + seed) + 0.4 * Math.sin(x * freq * 2.3 + seed * 2)) - amp);
      g.fillStyle = color;
      g.fillRect(x, y, 1, this.H - y);
      g.fillStyle = P.snow;
      g.fillRect(x, y, 1, hash(x + seed) > 0.5 ? 2 : 1);
    }
  }

  private valleyVillage(g: CanvasRenderingContext2D) {
    const { W, H } = this;
    const hillY = (x: number) => Math.round(H * 0.67 + Math.sin(x * 0.05 + 1) * 4);
    for (let x = 0; x < W; x++) {
      const y = hillY(x);
      g.fillStyle = P.valleyHill;
      g.fillRect(x, y, 1, H - y);
      g.fillStyle = P.snow;
      g.fillRect(x, y, 1, 1);
    }
    // 작은 지붕들
    for (let i = 0; i < 16; i++) {
      const cx = Math.round(6 + hash(i + 300) * (W - 12));
      const base = hillY(cx) + 3 + Math.round(hash(i + 310) * Math.max(4, H * 0.12));
      const w = 7 + Math.round(hash(i + 320) * 4);
      g.fillStyle = P.wall;
      g.fillRect(cx - (w >> 1) + 1, base - 2, w - 2, 2);
      g.fillStyle = P.tile;
      g.fillRect(cx - (w >> 1), base - 4, w, 2);
      g.fillStyle = P.tileEdge;
      g.fillRect(cx - (w >> 1) - 1, base - 3, 1, 1);
      g.fillRect(cx + (w >> 1), base - 3, 1, 1);
      g.fillStyle = P.snow;
      g.fillRect(cx - (w >> 1) + 1, base - 5, w - 2, 1);
    }
    // 작은 소나무 점
    for (let i = 0; i < 10; i++) {
      const x = Math.round(hash(i + 400) * W);
      const y = hillY(x) + 2 + Math.round(hash(i + 410) * H * 0.1);
      g.fillStyle = P.pineDark;
      g.fillRect(x, y - 3, 1, 3);
      g.fillRect(x - 1, y - 1, 3, 1);
    }
  }

  private pine(g: CanvasRenderingContext2D, cx: number, baseY: number, h: number) {
    g.fillStyle = P.woodDark;
    g.fillRect(cx, baseY - 4, 2, 4);
    for (let i = 0; i < 3; i++) {
      const tierBottom = baseY - 3 - i * Math.round(h / 4);
      const half = 7 - i * 2;
      for (let r = 0; r < 6; r++) {
        const w = Math.max(1, Math.round(half * (r / 5)));
        g.fillStyle = r % 2 ? P.pine : P.pineDark;
        g.fillRect(cx + 1 - w, tierBottom - 6 + r, w * 2, 1);
      }
      g.fillStyle = P.snow;
      g.fillRect(cx + 1 - half + 2, tierBottom - 2, half * 2 - 4, 1);
      g.fillRect(cx, tierBottom - 6, 2, 1);
    }
  }

  private stoneWall(g: CanvasRenderingContext2D, x: number, top: number, w: number, h: number) {
    g.fillStyle = P.stone;
    g.fillRect(x, top, w, h);
    g.fillStyle = P.stoneDark;
    for (let row = 0; row * 3 < h; row++) {
      const y = top + 2 + row * 3;
      g.fillRect(x, y, w, 1);
      for (let sx = (row % 2) * 3; sx < w; sx += 6) g.fillRect(x + sx, y - 2, 1, 2);
    }
    // 기와 갓 + 눈
    g.fillStyle = P.tileEdge;
    g.fillRect(x, top - 1, w, 1);
    g.fillStyle = P.tile;
    g.fillRect(x, top - 3, w, 2);
    g.fillStyle = P.snow;
    for (let sx = 0; sx < w; sx++) g.fillRect(x + sx, top - 4 - (hash(sx + 77) > 0.6 ? 1 : 0), 1, 2);
  }

  /** 눈 덮인 기와지붕 한옥. 처마 끝이 살짝 들린 곡선을 열 단위로 그린다. */
  private hanok(g: CanvasRenderingContext2D, cx: number, baseY: number, wallW: number, wallH: number, roofH: number, seed: number) {
    const x0 = Math.round(cx - wallW / 2);
    const wallTop = baseY - wallH;

    g.fillStyle = P.wall;
    g.fillRect(x0, wallTop, wallW, wallH);
    g.fillStyle = P.wallShade;
    g.fillRect(x0, wallTop, wallW, 2);
    // 창호
    for (let px = x0 + 2; px + 6 <= x0 + wallW - 2; px += 8) {
      g.fillStyle = P.lattice;
      g.fillRect(px + 1, wallTop + 3, 5, wallH - 7);
      g.fillStyle = P.wall;
      for (let ly = wallTop + 4; ly < baseY - 4; ly += 2) g.fillRect(px + 2, ly, 3, 1);
    }
    // 기둥·보
    g.fillStyle = P.wood;
    for (let px = x0; px <= x0 + wallW - 1; px += 8) g.fillRect(px, wallTop, 1, wallH - 2);
    g.fillRect(x0 + wallW - 1, wallTop, 1, wallH - 2);
    g.fillStyle = P.woodDark;
    g.fillRect(x0, wallTop, wallW, 1);
    // 기단
    g.fillStyle = P.stone;
    g.fillRect(x0 - 2, baseY - 2, wallW + 4, 2);
    g.fillStyle = P.stoneDark;
    g.fillRect(x0 - 2, baseY - 2, wallW + 4, 1);

    // 지붕
    const half = Math.round(wallW / 2) + 7;
    const ridgeHalf = Math.round(wallW / 2) - 5;
    const eaveY = wallTop;
    const ridgeY = eaveY - roofH;
    for (let dx = -half; dx <= half; dx++) {
      const ax = Math.abs(dx);
      const topY = Math.round(ridgeY + Math.max(0, ax - ridgeHalf) * ((roofH - 3) / (half - ridgeHalf)));
      const bottomY = Math.round(eaveY + 1 - 3 * Math.pow(ax / half, 4));
      if (bottomY <= topY) continue;
      const x = cx + dx;
      g.fillStyle = (dx + seed) % 3 === 0 ? P.tileDark : P.tile;
      g.fillRect(x, topY, 1, bottomY - topY);
      g.fillStyle = P.tileEdge;
      g.fillRect(x, bottomY - 1, 1, 1);
      // 쌓인 눈
      const snowH = 2 + (hash(dx + seed * 13) > 0.6 ? 1 : 0);
      g.fillStyle = P.snow;
      g.fillRect(x, topY - 1, 1, snowH);
      g.fillStyle = P.snowShade;
      g.fillRect(x, topY - 1 + snowH, 1, 1);
      // 고드름
      if (hash(dx + seed * 7) > 0.84 && ax < half - 2) {
        g.fillStyle = P.snowShade;
        g.fillRect(x, bottomY, 1, 1 + (hash(dx + seed) > 0.5 ? 1 : 0));
      }
    }
    // 용마루 (양 끝이 들림)
    g.fillStyle = P.tileEdge;
    g.fillRect(cx - ridgeHalf - 1, ridgeY - 2, ridgeHalf * 2 + 3, 2);
    g.fillRect(cx - ridgeHalf - 2, ridgeY - 3, 2, 2);
    g.fillRect(cx + ridgeHalf + 1, ridgeY - 3, 2, 2);
    g.fillStyle = P.snow;
    g.fillRect(cx - ridgeHalf, ridgeY - 3, ridgeHalf * 2 + 1, 1);
  }

  // ───────── 프레임 그리기 ─────────

  draw(sim: Sim, ghosts: readonly Ghost[] = []) {
    const { ctx, W, H } = this;
    if (!this.layers.front) return;
    const dt = Math.max(0, Math.min(0.05, sim.clock - this.lastClock));
    this.lastClock = sim.clock;
    this.camera.update(sim, dt);
    const alt = this.camera.alt;
    const offset = (f: number) => Math.round(alt * H * f);
    const L = sceneLayout(W, H);

    this.drawSky(alt);
    this.drawSun(alt, sim.clock);
    this.drawCirrus(alt);
    // 구름 바다는 산봉우리 뒤 → 봉우리가 구름 위로 솟아 보인다
    this.drawCloudSea(alt);
    this.drawLayer('peaks', offset(PARALLAX.peaks));
    this.drawLayer('farRidge', offset(PARALLAX.farRidge));
    this.drawLayer('nearRidge', offset(PARALLAX.nearRidge));
    this.drawLayer('valley', offset(PARALLAX.valley));
    this.drawDriftClouds(dt, alt, sim);
    this.drawLayer('backVillage', offset(PARALLAX.backVillage));
    const frontOff = offset(PARALLAX.front);
    this.drawLayer('front', frontOff);

    const kidTop = L.feetY - this.kid.height + frontOff;
    if (kidTop < H) ctx.drawImage(this.kid, L.kidX, kidTop);
    const hand = { x: L.kidX + KID_HAND.x, y: kidTop + KID_HAND.y };

    const kx = Math.round(sim.kite.x * W);
    const ky = Math.round(sim.kite.y * H);
    // 다른 사람 연은 내 연 뒤에
    const flying = sim.phase === 'step2' || sim.phase === 'crash' || sim.phase === 'launch';
    if (ghosts.length && flying) this.drawGhosts(ghosts, alt);

    this.drawString(sim, hand, kx, ky);
    this.drawRibbons(sim, kx, ky);
    this.drawKite(kx, ky, sim.kite.rot);

    this.drawSnow(dt, sim, alt);
    this.drawWind(dt, sim);
    this.drawSparks(dt, sim.paused);
    this.drawPouches(dt, sim.paused);
    if (sim.phase === 'step2' || sim.phase === 'crash' || sim.phase === 'result') this.drawGauge(sim, L.gauge);
  }

  private drawLayer(name: LayerName, off: number) {
    const layer = this.layers[name];
    if (layer && off < this.H) this.ctx.drawImage(layer, 0, off);
  }

  private drawSky(alt: number) {
    const { ctx, W, H } = this;
    const { top, bottom } = skyAt(alt);
    const bands = 8;
    for (let i = 0; i < bands; i++) {
      const y0 = Math.floor((i / bands) * H * 0.85);
      const y1 = i === bands - 1 ? H : Math.floor(((i + 1) / bands) * H * 0.85);
      ctx.fillStyle = rgb(mixRGB(top, bottom, i / (bands - 1)));
      ctx.fillRect(0, y0, W, y1 - y0);
      // 띠 경계를 체크무늬로 디더링
      if (i < bands - 1) {
        ctx.fillStyle = rgb(mixRGB(top, bottom, (i + 1) / (bands - 1)));
        for (let x = 0; x < W; x += 2) ctx.fillRect(x + (y1 % 2), y1 - 1, 1, 1);
      }
    }
  }

  /** 120초 이후: 높은 하늘의 해와 햇살 */
  private drawSun(alt: number, clock: number) {
    const a = clamp01((alt - 2.2) / 0.6);
    if (a <= 0) return;
    const { ctx, W, H } = this;
    const sx = Math.round(W * 0.2);
    const sy = Math.round(H * 0.1 + (1 - a) * 18);
    ctx.globalAlpha = a;
    // 햇살 줄기
    ctx.fillStyle = P.sunLight;
    for (let i = 0; i < 3; i++) {
      for (let y = sy; y < H * 0.7; y += 2) {
        const x = Math.round(sx + (y - sy) * (0.5 + i * 0.35) + i * 6);
        ctx.fillRect(x, y, 3, 2);
      }
    }
    // 광선 (깜빡임)
    const pulse = Math.floor(clock * 2) % 2;
    ctx.fillStyle = P.sunRim;
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const len = 3 + ((i + pulse) % 2) * 2;
      for (let r = 10; r < 10 + len; r++) ctx.fillRect(Math.round(sx + Math.cos(ang) * r), Math.round(sy + Math.sin(ang) * r), 1, 1);
    }
    // 원반
    for (let dy = -7; dy <= 7; dy++) {
      const hw = Math.round(Math.sqrt(49 - dy * dy));
      ctx.fillStyle = P.sunRim;
      ctx.fillRect(sx - hw, sy + dy, hw * 2 + 1, 1);
      if (Math.abs(dy) < 6) {
        const iw = Math.round(Math.sqrt(36 - dy * dy));
        ctx.fillStyle = P.sunCore;
        ctx.fillRect(sx - iw, sy + dy, iw * 2 + 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  private puff(x: number, y: number, w: number, warm: boolean) {
    const { ctx } = this;
    ctx.fillStyle = P.cloudShade;
    ctx.fillRect(x + 1, y + 3, w - 2, 2);
    ctx.fillStyle = P.cloud;
    ctx.fillRect(x, y + 1, w, 3);
    ctx.fillRect(x + 3, y - 1, Math.round(w * 0.45), 2);
    ctx.fillRect(x + Math.round(w * 0.5), y - 2, Math.round(w * 0.3), 3);
    if (warm) {
      ctx.fillStyle = P.cloudWarm;
      ctx.fillRect(x + 3, y - 1, Math.round(w * 0.45), 1);
      ctx.fillRect(x + Math.round(w * 0.5), y - 2, Math.round(w * 0.3), 1);
    }
  }

  /** 60~90초: 산봉우리 사이로 깔리는 구름 바다 */
  private drawCloudSea(alt: number) {
    const { ctx, W, H } = this;
    const baseY = Math.round(H * 0.55 + (alt - 1.6) * H * PARALLAX.cloudSea);
    if (baseY < -40 || baseY > H + 40) return;
    for (let i = 0; i < 14; i++) {
      const x = Math.round(hash(i + 700) * (W + 20)) - 20;
      const y = baseY + Math.round(hash(i + 710) * 18) - 6;
      this.puff(x, y, 18 + Math.round(hash(i + 720) * 20), false);
    }
    // 구름층 두께: 위에 있을 땐 얇은 띠, 내려다볼수록 화면 아래를 채운다
    const thickness = Math.max(20, Math.round((baseY + 30) * 1.6));
    ctx.fillStyle = P.cloud;
    ctx.fillRect(0, baseY + 10, W, thickness);
    ctx.fillStyle = P.cloudShade;
    for (let x = 0; x < W; x += 3) ctx.fillRect(x + (x % 2), baseY + 10 + thickness, 2, 1);
  }

  /** 120초 이후: 햇살 받은 높은 구름 */
  private drawCirrus(alt: number) {
    const { ctx, W, H } = this;
    const baseY = Math.round(H * 0.3 + (alt - 2.9) * H * PARALLAX.cirrus);
    if (baseY < -30 || baseY > H + 30) return;
    for (let i = 0; i < 6; i++) {
      const x = Math.round(hash(i + 800) * W) - 10;
      const y = baseY + Math.round(hash(i + 810) * 40) - 20;
      const w = 20 + Math.round(hash(i + 820) * 24);
      ctx.fillStyle = P.cloud;
      ctx.fillRect(x, y, w, 1);
      ctx.fillRect(x + 4, y - 1, w - 10, 1);
      ctx.fillStyle = P.cloudWarm;
      ctx.fillRect(x + 6, y - 1, Math.round(w * 0.3), 1);
    }
  }

  private drawDriftClouds(dt: number, alt: number, sim: Sim) {
    const { W, H } = this;
    const span = H + 60;
    const warm = alt > 2.4;
    for (const c of this.clouds) {
      if (!sim.paused) c.x += (c.speed + sim.windStrength * 10) * dt;
      if (c.x > W + 30) c.x = -c.w - 10;
      if (c.x < -c.w - 30) c.x = W + 10;
      // 하늘로 올라갈수록 구름이 아래로 지나간다
      let y = c.y + alt * H * PARALLAX.driftClouds;
      y = ((((y + 30) % span) + span) % span) - 30;
      this.puff(Math.round(c.x), Math.round(y), c.w, warm);
    }
  }

  private drawKite(x: number, y: number, rot: number) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    // 회전 각을 16단계로 끊어 도트 느낌을 유지
    const step = Math.PI / 16;
    ctx.rotate(Math.round(rot / step) * step);
    ctx.drawImage(this.kite, -6, -7);
    ctx.restore();
  }

  private drawRibbons(sim: Sim, x: number, y: number) {
    const { ctx } = this;
    const rot = sim.kite.rot;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const len = 9 + Math.round(sim.windStrength * 4);
    const flutter = 9 + sim.windStrength * 10;
    const corners: Array<[number, number, string]> = [
      [-6, 7, P.blue],
      [6, 7, P.yellow],
    ];
    for (const [lx, ly, color] of corners) {
      const ox = x + lx * cos - ly * sin;
      const oy = y + lx * sin + ly * cos;
      ctx.fillStyle = color;
      for (let i = 1; i <= len; i++) {
        const wave = Math.sin(sim.clock * flutter + i * 0.9 + lx) * i * (0.18 + sim.windStrength * 0.12);
        ctx.fillRect(Math.round(ox - sim.windStrength * i * 0.8 + wave), Math.round(oy + i * (1 - sim.windStrength * 0.3)), 1, 1);
      }
    }
  }

  private drawString(sim: Sim, hand: { x: number; y: number }, kx: number, ky: number) {
    const { ctx, H } = this;
    const ax = kx;
    const ay = ky + 3;
    // 아이가 화면 아래로 사라지면 연줄은 화면 아래 끝에서 시작
    let hx = hand.x;
    let hy = hand.y;
    const limit = H + 8;
    if (hy > limit) {
      const t = (limit - ay) / (hy - ay);
      hx = ax + (hx - ax) * t;
      hy = limit;
    }
    let sag = 4 + (1 - sim.balance) * 12 - sim.windStrength * 3;
    if (sim.phase === 'crash' || sim.phase === 'result') sag = 10 + Math.min(1, sim.phaseTime) * 24;
    if (sim.phase === 'idle' || sim.phase === 'countdown' || sim.phase === 'drop' || sim.phase === 'fail') sag = 3;
    const mx = (hx + ax) / 2 + sim.windStrength * 6;
    const my = (hy + ay) / 2 + sag;
    const dist = Math.hypot(ax - hx, ay - hy);
    const n = Math.max(2, Math.ceil(dist * 1.2));
    // 센 바람엔 줄이 떨린다
    const ripple = sim.windStrength > 0.5 ? (sim.windStrength - 0.5) * 3 : 0;
    ctx.fillStyle = P.string;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const u = 1 - t;
      const wob = ripple * Math.sin(t * 18 - sim.clock * 20) * Math.sin(t * Math.PI);
      const x = u * u * hx + 2 * u * t * mx + t * t * ax + wob;
      const y = u * u * hy + 2 * u * t * my + t * t * ay;
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
  }

  private drawSnow(dt: number, sim: Sim, alt: number) {
    const { ctx, W, H } = this;
    // 높이 올라갈수록 눈발이 옅어진다
    const visible = Math.round(this.flakes.length * (1 - clamp01((alt - 1.6) / 1.6) * 0.65));
    const vx = 6 + sim.windStrength * 40;
    for (let i = 0; i < visible; i++) {
      const f = this.flakes[i];
      if (!sim.paused) {
        f.phase += dt * 1.5;
        f.y += (f.vy + sim.windStrength * 10) * dt;
        f.x += (vx + Math.sin(f.phase) * 4) * dt;
        if (f.y > H) { f.y = -2; f.x = Math.random() * W; }
        if (f.x > W + 2) f.x = -2;
        if (f.x < -2) f.x = W + 2;
      }
      ctx.fillStyle = f.size > 1 ? P.snow : 'rgba(245,247,251,0.85)';
      ctx.fillRect(Math.round(f.x), Math.round(f.y), f.size, f.size);
      // 센 바람에선 눈이 비스듬한 줄로 보인다
      if (sim.windStrength > 0.6 && f.size > 1) ctx.fillRect(Math.round(f.x - Math.sign(vx)), Math.round(f.y), 1, 1);
    }
  }

  /** 바람 세기를 보여주는 짧은 픽셀 줄무늬 (방향은 늘 같다). 바람 이벤트 경고 중엔 미리 늘어난다. */
  private drawWind(dt: number, sim: Sim) {
    const { ctx, W, H } = this;
    const ev = sim.windEvent;
    let strength = sim.windStrength;
    const dir = 1;
    if (ev.stage === 'warning') strength = Math.max(strength, 0.3 + (1 - ev.timer / 2) * 0.4);
    if (!sim.paused && Math.random() < (0.8 + strength * 9) * dt) {
      this.streaks.push({
        x: dir > 0 ? -10 : W + 10,
        y: 6 + Math.random() * H * 0.6,
        len: 3 + Math.round(Math.random() * 5 + strength * 6),
        life: 1,
        dir,
        speed: 50 + strength * 90,
      });
    }
    for (const s of this.streaks) {
      if (!sim.paused) {
        s.x += s.dir * s.speed * dt;
        s.life -= dt * 0.7;
      }
      ctx.fillStyle = `rgba(255,255,255,${(0.55 * Math.max(0, s.life)).toFixed(2)})`;
      const x = Math.round(s.x);
      const y = Math.round(s.y + Math.sin(s.x * 0.15) * 1.5);
      ctx.fillRect(x, y, s.len, 1);
      ctx.fillRect(x + s.dir * 2, y - 1, Math.max(1, s.len - 3), 1);
    }
    this.streaks = this.streaks.filter((s) => s.life > 0 && s.x > -30 && s.x < W + 30);
  }

  private drawSparks(dt: number, paused: boolean) {
    const { ctx } = this;
    for (const s of this.sparks) {
      if (!paused) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= 1 - 2.5 * dt;
        s.vy = s.vy * (1 - 2.5 * dt) + 10 * dt;
        s.life -= dt;
      }
      if (s.life <= 0) continue;
      ctx.fillStyle = s.color;
      const x = Math.round(s.x);
      const y = Math.round(s.y);
      if (s.size > 1 && s.life > 0.4) {
        // 십자 반짝이
        ctx.fillRect(x - 1, y, 3, 1);
        ctx.fillRect(x, y - 1, 1, 3);
      } else {
        ctx.fillRect(x, y, 1, 1);
      }
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
  }

  private drawGauge(sim: Sim, r: { x: number; y: number; w: number; h: number }) {
    const { ctx } = this;
    const appear = sim.phase === 'step2' ? Math.min(1, sim.phaseTime / 0.35) : 1;
    const slide = Math.round(Math.pow(1 - appear, 3) * 34);
    const x = r.x + slide;
    const { y, w, h } = r;
    const toY = (v: number) => y + h - Math.round(v * h);

    // 나무 틀
    ctx.fillStyle = P.gaugeFrame;
    ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    ctx.fillStyle = P.gaugeFrameLight;
    ctx.fillRect(x - 2, y - 2, w + 4, 1);
    ctx.fillRect(x - 2, y - 2, 1, h + 4);
    ctx.fillStyle = P.gaugeTrack;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = P.gaugeTrackLine;
    for (let ly = y + 4; ly < y + h; ly += 6) ctx.fillRect(x + 1, ly, w - 2, 1);

    // 바람 종류에 따라 막대·구간 색과 떨림이 바뀐다
    //   돌풍: 초록 구간이 빨갛게 + 떨림 / 강풍: 내 막대가 빨갛게 + 떨림
    //   순풍: 내 막대가 연두색 / 역풍: 내 막대가 검게 + 가운데 무게추
    const ev = sim.windEvent;
    const wind = ev.stage === 'active' ? ev.kind : 'normal';
    // 떨림: 아주 빠르게 1px씩 좌우·상하로 흔들린다
    const tremble = (seed: number) => {
      const f = Math.floor(sim.clock * 28 + seed);
      return { dx: f % 2 === 0 ? 1 : -1, dy: f % 3 === 0 ? 1 : 0 };
    };

    // 목표 구간
    const z = sim.zone;
    const zc = zoneCenterNow(z); // 돌풍 흔들림 포함
    const gust = wind === 'gust';
    const zt = gust ? tremble(0) : { dx: 0, dy: 0 };
    const zTop = toY(zc + z.size / 2) + zt.dy;
    const zBot = toY(zc - z.size / 2) + zt.dy;
    const hot = sim.overlap > 0;
    ctx.fillStyle = gust ? (hot ? P.zoneGustHot : P.zoneGust) : hot ? P.zoneHot : P.zone;
    ctx.fillRect(x + 1 + zt.dx, zTop, w - 2, zBot - zTop);
    ctx.fillStyle = 'rgba(52,64,90,0.35)';
    for (let ly = zTop + 2; ly < zBot - 1; ly += 3) ctx.fillRect(x + 3 + zt.dx, ly, w - 6, 1);

    // 플레이어 바 (바람 색이 우선, 바람이 없을 때 PERFECT 이상이면 금빛)
    const b = sim.bar;
    const bt = wind === 'strong' ? tremble(1) : { dx: 0, dy: 0 };
    const bTop = toY(b.pos + b.size) + bt.dy;
    const bBot = toY(b.pos) + bt.dy;
    const bx0 = x + bt.dx;
    const golden = sim.combo.tier === 'perfect' || sim.combo.tier === 'combo';
    const look =
      wind === 'strong'
        ? { edge: P.barStrongEdge, fill: P.barStrong }
        : wind === 'tailwind'
          ? { edge: P.barTailEdge, fill: P.barTail }
          : wind === 'headwind'
            ? { edge: P.barHeadEdge, fill: P.barHead }
            : { edge: P.barEdge, fill: golden && Math.floor(sim.clock * 6) % 2 === 0 ? P.barHot : P.bar };
    ctx.fillStyle = look.edge;
    ctx.fillRect(bx0 + 2, bTop, w - 4, bBot - bTop);
    ctx.fillStyle = look.fill;
    ctx.fillRect(bx0 + 3, bTop + 1, w - 6, bBot - bTop - 2);
    const mid = Math.round((bTop + bBot) / 2);
    const cx0 = bx0 + Math.round(w / 2);
    if (wind === 'headwind') {
      // 무게추: 위에 고리, 아래로 넓어지는 몸통
      ctx.fillStyle = P.weightRing;
      ctx.fillRect(cx0 - 1, mid - 4, 2, 1);
      ctx.fillRect(cx0 - 2, mid - 3, 1, 1);
      ctx.fillRect(cx0 + 1, mid - 3, 1, 1);
      ctx.fillStyle = P.weight;
      ctx.fillRect(cx0 - 1, mid - 2, 2, 1);
      ctx.fillRect(cx0 - 2, mid - 1, 4, 1);
      ctx.fillRect(cx0 - 3, mid, 6, 2);
      ctx.fillStyle = P.weightRing;
      ctx.fillRect(cx0 - 3, mid + 2, 6, 1);
    } else {
      ctx.fillStyle = wind === 'strong' ? P.barStrongEdge : P.red;
      ctx.fillRect(cx0 - 2, mid - 2, 4, 4);
      ctx.fillStyle = look.fill;
      ctx.fillRect(cx0 - 1, mid - 1, 2, 2);
    }

    // 균형 게이지 (왼쪽 얇은 막대)
    const bx = x - 8;
    ctx.fillStyle = P.gaugeFrame;
    ctx.fillRect(bx - 1, y - 2, 5, h + 4);
    ctx.fillStyle = P.gaugeTrack;
    ctx.fillRect(bx, y, 3, h);
    const bal = sim.balance;
    const blink = bal < 0.25 && Math.floor(sim.clock * 6) % 2 === 0;
    ctx.fillStyle = bal > 0.5 ? P.good : bal > 0.25 ? P.warn : blink ? P.snow : P.bad;
    const bh = Math.round(bal * h);
    ctx.fillRect(bx, y + h - bh, 3, bh);
  }

  /** 다른 사람 연: 자리별 색, 조금 작게·옅게. 고도 차가 크면 화면 끝에 화살표로 표시. */
  private drawGhosts(ghosts: readonly Ghost[], myAlt: number) {
    const { ctx, W, H } = this;
    for (const g of ghosts) {
      const pos = ghostScreenPos(g, myAlt);
      const x = Math.round(pos.x * W);
      const y = Math.round(pos.y * H);
      // 연줄: 화면 아래로 곧게
      ctx.fillStyle = 'rgba(90,78,72,0.45)';
      for (let yy = y + 4; yy < H; yy += 2) ctx.fillRect(Math.round(x - (yy - y) * 0.15), yy, 1, 1);
      ctx.globalAlpha = g.kite.ph === 'c' ? 0.45 : 0.8;
      ctx.save();
      ctx.translate(x, y);
      const step = Math.PI / 16;
      ctx.rotate(Math.round(g.kite.r / step) * step);
      ctx.drawImage(this.ghostKites[g.slot % this.ghostKites.length], -6, -7);
      ctx.restore();
      ctx.globalAlpha = 1;
      if (pos.edge) {
        // 화면 밖: 위(더 높이 나는 중) / 아래(더 낮게)
        const dir = pos.edge === 'top' ? -1 : 1;
        const ay = pos.edge === 'top' ? y - 10 : y + 10;
        ctx.fillStyle = GHOST_COLORS[g.slot % GHOST_COLORS.length];
        ctx.fillRect(x - 2, ay, 5, 1);
        ctx.fillRect(x - 1, ay + dir, 3, 1);
        ctx.fillRect(x, ay + dir * 2, 1, 1);
      }
    }
  }

  /** 복주머니가 연에서 톡 튀어 올라 사라진다 */
  private drawPouches(dt: number, paused: boolean) {
    const { ctx } = this;
    for (const p of this.pouches) {
      if (!paused) p.life -= dt;
      const t = 1 - Math.max(0, p.life) / POUCH_LIFE;
      const y = Math.round(p.y - 18 * (1 - Math.pow(1 - t, 2)));
      if (p.life < 0.3 && Math.floor(p.life * 20) % 2 === 0) continue; // 사라지기 전 깜빡
      ctx.drawImage(this.pouch, Math.round(p.x) - 3, y - 3);
    }
    this.pouches = this.pouches.filter((p) => p.life > 0);
  }
}
