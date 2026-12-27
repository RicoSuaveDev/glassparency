/**
 * Glassparency devtools — tuning and debugging ("glassparency/devtools").
 * Live overrides of a group's settings, forced hover / pressed states, the
 * raw config blocks, the settings schema and render counters. Not needed to
 * use the glass, so it isn't part of the main entry any more.
 */
import type { GlassGroup, GlassGroupName, GlassProps } from './index';

export declare function isGlassColor(value: unknown): boolean;
export declare const GLASS_SCHEMA: Record<string, { type: string; label: string; section: string; min?: number; max?: number; step?: number; values?: string[] }>;
export declare const GLASS_STATE_KEYS: Array<'hover' | 'pressed' | 'disabled'>;
export declare function glassGroupNames(): string[];
export declare function rawGlassGroup(group: GlassGroupName): GlassGroup;
export declare function rawGlassThemeGroup(group: GlassGroupName): GlassGroup;
export declare function rawGlassDefaults(): GlassGroup;
export declare function setGlassOverride(group: GlassGroupName, props: GlassGroup): void;
export declare function clearGlassOverride(group: GlassGroupName): void;
export declare function getGlassOverride(group: GlassGroupName): GlassGroup;
export declare function setGlassStateOverride(group: GlassGroupName, state: 'hover' | 'pressed' | 'disabled', props: GlassProps): void;
export declare function setGlassForcedState(group: GlassGroupName, state: 'hover' | 'pressed' | 'disabled' | null): void;
export declare function subscribeGlassConfig(fn: (version: number) => void): () => void;
export declare function glassLiveCount(): number;
/** An element's glass group, how it is drawn right now, and its per-element props (null: no glass). */
export declare function getGlassInfo(el: Element | null | undefined): { group: GlassGroupName; renderer: 'live' | 'tint' | 'webgl' | 'css'; props: GlassProps } | null;
export declare const glassStats: {
  frames: number;
  lastFrameMs: number;
  snapshots: number;
  lastSnapshotMs: number;
  lastSnapshotAt: number;
  /** Floating canvases: frames that re-used the "everything below" cache / that redrew it. */
  belowHits: number;
  belowMisses: number;
  /** Canvas mode: last frame's element-position sync and drawing (ms). */
  canvasSyncMs: number;
  canvasPaintMs: number;
};
/**
 * Test the WebGL context-loss recovery: loses every glass canvas's WebGL
 * context (WEBGL_lose_context), then restores it after `restoreAfter` ms
 * (default 1000; null = never — the provider then tries a fresh context
 * itself). Resolves with how many canvases were lost.
 */
export declare function loseGlassContext(opts?: { restoreAfter?: number | null }): Promise<number>;

/** One phase's numbers over the engine frames of a summary (ms per engine frame). */
export interface GlassPerfStat { n: number; avg: number; p50: number; p95: number; max: number; sum: number }
export type GlassPerfPhase = 'measure' | 'paint' | 'mirror' | 'upload' | 'draw' | 'copy' | 'frame';
export interface GlassPerfSummary {
  /** Engine frames recorded. */
  frames: number;
  phases: Record<GlassPerfPhase, GlassPerfStat>;
  /** GPU ms per engine frame; null where the browser has no EXT_disjoint_timer_query_webgl2. */
  gpu: GlassPerfStat | null;
  views: number;
  skipped: number;
  uploads: number;
  texels: number;
  /** Page pictures (wall-clock ms each). */
  snapshots: GlassPerfStat;
  /** Main-thread tasks over 50 ms (Long Animation Frames / Long Tasks, where available). */
  long: GlassPerfStat;
}
/**
 * 2.1: the engine's frame-phase timers (off until started) and an on-page HUD.
 * `measure` layout reads · `paint` the 2D picture of what is behind the glass · `mirror` the rim's
 * picture of the surroundings · `upload` canvas -> texture · `draw` GL calls · `copy` GL canvas ->
 * the glass's own canvas (waits for the GPU, so queued GPU time shows up here) · `frame` the lot.
 */
export declare const glassPerf: {
  start(): void;
  stop(): void;
  reset(): void;
  /** @param since performance.now() ms; 0 = everything recorded */
  summary(since?: number): GlassPerfSummary;
  readonly data: { frames: object[]; snapshots: { at: number; ms: number }[]; long: { at: number; ms: number }[]; renderer: string; gpuTimer: boolean };
  readonly recording: boolean;
  frameMeter(): { start(): void; stop(): void; reset(): void; since(t: number): number[] };
  showHud(opts?: { corner?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left' }): void;
  hideHud(): void;
};
