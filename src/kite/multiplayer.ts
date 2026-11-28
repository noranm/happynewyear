// 함께 날리기: 지금 같은 페이지를 열어 둔 사람들의 연을 최대 4개까지 보여 준다.
// Claude Artifact의 `room` 기능(실시간 presence)을 쓴다. 저장하지 않고, 지금 접속한 사람만 보인다.
// 개발 서버처럼 room이 없는 곳에서는 조용히 혼자 모드로 동작한다.

import { MULTI } from './constants';
import type { Phase } from './types';

/** 다른 사람에게 보내는 내 연 상태 (작게, 숫자만) */
export interface KitePresence {
  /** 단계: 'f' 비행 중, 'c' 추락 중 */
  ph: 'f' | 'c';
  /** 화면 비율 좌표·회전 */
  x: number;
  y: number;
  r: number;
  /** 고도 */
  a: number;
  /** 비행 시간(초) */
  t: number;
}

export interface Ghost {
  peer: string;
  /** 화면 자리 0~3 (색·가로 위치) */
  slot: number;
  name: string;
  kite: KitePresence;
}

// ── room / user 기능의 쓰는 부분만 최소로 적은 타입 ──
interface RoomPeer {
  peer: string;
  by: string | null;
  sameTab: boolean;
  kind: 'viewer' | 'agent';
  presence: Readonly<Record<string, unknown>>;
}
interface NamedRoom {
  presence(patch: Record<string, unknown>): Promise<void>;
  peers(): readonly RoomPeer[];
  onPeers(handler: (c: { joined: readonly RoomPeer[] }) => void, onError?: (e: { code: string }) => void): () => void;
  leave(): Promise<void>;
}
interface RoomNs {
  join(name: string): Promise<NamedRoom>;
}
interface UserNs {
  profiles(ids: readonly string[]): Promise<Record<string, { name: string }>>;
}
type ClaudeGlobal = { use?: (name: string) => Promise<unknown> };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const round = (v: number) => Math.round(v * 1000) / 1000;

/** 다른 사람이 보낸 값은 믿지 않는다: 숫자 범위를 확인하고 아니면 버린다 */
function readKite(p: Readonly<Record<string, unknown>>): KitePresence | null {
  const k = p.kite as Record<string, unknown> | null | undefined;
  if (!k || typeof k !== 'object') return null;
  const { ph, x, y, r, a, t } = k;
  if ((ph !== 'f' && ph !== 'c') || !isNum(x) || !isNum(y) || !isNum(r) || !isNum(a) || !isNum(t)) return null;
  return {
    ph,
    x: Math.max(-0.2, Math.min(1.2, x)),
    y: Math.max(-0.5, Math.min(1.5, y)),
    r: Math.max(-20, Math.min(20, r)),
    a: Math.max(0, Math.min(10, a)),
    t: Math.max(0, Math.min(36000, t)),
  };
}

export function presenceFor(phase: Phase, kite: { x: number; y: number; rot: number }, altitude: number, flightTime: number): KitePresence | null {
  if (phase !== 'step2' && phase !== 'crash') return null;
  return { ph: phase === 'step2' ? 'f' : 'c', x: round(kite.x), y: round(kite.y), r: round(kite.rot), a: round(altitude), t: Math.floor(flightTime * 10) / 10 };
}

export class SkyRoom {
  private room: NamedRoom | null = null;
  private user: UserNs | null = null;
  private names = new Map<string, string>();
  private slots = new Map<string, number>();
  private lastSent = '';
  private disposed = false;
  /** 개발용: room 없이 다른 사람 연을 흉내 낸다 */
  fakeGhosts: Ghost[] | null = null;

  async connect() {
    try {
      const claude = (window as unknown as { claude?: ClaudeGlobal }).claude;
      if (!claude?.use) return;
      const lobby = (await claude.use('room')) as RoomNs | null;
      if (!lobby || this.disposed) return;
      this.user = (await claude.use('user')) as UserNs | null;
      const room = await lobby.join(MULTI.ROOM_NAME);
      if (this.disposed) {
        void room.leave();
        return;
      }
      this.room = room;
      room.onPeers(
        (change) => {
          if (change.joined.length) void this.resolveNames();
        },
        () => {
          this.room = null;
        },
      );
    } catch {
      this.room = null; // 연결이 안 되면 혼자 날린다
    }
  }

  private async resolveNames() {
    const room = this.room;
    if (!room || !this.user) return;
    const ids = [...new Set(room.peers().map((p) => p.by).filter((b): b is string => !!b))];
    if (!ids.length) return;
    try {
      const profiles = await this.user.profiles(ids);
      for (const id of ids) this.names.set(id, profiles[id]?.name || '');
    } catch {
      /* 이름 없이 표시 */
    }
  }

  /** 내 연 상태 보내기 (null = 지금 날지 않음). 바뀐 경우에만 보낸다. */
  publish(state: KitePresence | null) {
    if (!this.room) return;
    const key = JSON.stringify(state);
    if (key === this.lastSent) return;
    this.lastSent = key;
    this.room.presence({ kite: state }).catch(() => {});
  }

  /** 지금 날고 있는 다른 사람 연 (최대 MULTI.MAX_OTHERS). 자리는 사람마다 유지된다. */
  others(): Ghost[] {
    if (this.fakeGhosts) return this.fakeGhosts;
    const room = this.room;
    if (!room) return [];
    const flying: Array<{ p: RoomPeer; kite: KitePresence }> = [];
    for (const p of room.peers()) {
      if (p.sameTab || p.kind !== 'viewer') continue;
      const kite = readKite(p.presence);
      if (kite) flying.push({ p, kite });
    }
    // 떠난 사람 자리 비우기
    const here = new Set(flying.map((f) => f.p.peer));
    for (const peer of [...this.slots.keys()]) if (!here.has(peer)) this.slots.delete(peer);

    const out: Ghost[] = [];
    for (const { p, kite } of flying) {
      let slot = this.slots.get(p.peer);
      if (slot === undefined) {
        const used = new Set(this.slots.values());
        const free = [0, 1, 2, 3].find((s) => !used.has(s));
        if (free === undefined) continue; // 4명이 이미 자리를 차지함
        slot = free;
        this.slots.set(p.peer, slot);
      }
      const name = (p.by && this.names.get(p.by)) || `친구 ${slot + 1}`;
      out.push({ peer: p.peer, slot, name, kite });
      if (out.length >= MULTI.MAX_OTHERS) break;
    }
    return out;
  }

  dispose() {
    this.disposed = true;
    const room = this.room;
    this.room = null;
    if (room) {
      room.presence({ kite: null }).catch(() => {});
      room.leave().catch(() => {});
    }
  }
}

/** 다른 사람 연을 내 화면 어디에 그릴지 (화면 비율). 고도 차만큼 위아래로 벌어진다. */
export function ghostScreenPos(g: Ghost, myAlt: number): { x: number; y: number; edge: 'top' | 'bottom' | null } {
  const lane = MULTI.LANES[g.slot] ?? 0.2;
  const x = lane + (g.kite.x - 0.42) * 0.5;
  const y = g.kite.y - (g.kite.a - myAlt) * MULTI.ALT_TO_SCREEN;
  if (y < 0.06) return { x, y: 0.06, edge: 'top' };
  if (y > 0.86) return { x, y: 0.86, edge: 'bottom' };
  return { x, y, edge: null };
}
