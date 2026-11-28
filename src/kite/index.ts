// 한옥마을 메인 프로젝트에서 가져다 쓰는 진입점
export { default as KiteGame } from './KiteGame';
export type { KiteGameProps, KiteGameResult } from './KiteGame';
export type { KiteStats, GameOutcome } from './stats';
export { LocalStorageStatsRepository, MemoryStatsRepository, type KiteStatsRepository } from './storage';
export { TITLES, titleFor } from './titles';
export * as KITE_CONSTANTS from './constants';
