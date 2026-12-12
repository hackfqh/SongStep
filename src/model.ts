import type { Song } from "./lyrics";
export interface Marker { time: number; label: string }
export type Engine = "fast" | "small" | "full";
export const engines: { id: Engine; label: string; detail: string }[] = [
  { id: "fast", label: "快速分析", detail: "本地节奏算法 · 固定速度网格" },
  { id: "small", label: "小模型", detail: "Beat This! small0 · 逐拍识别" },
  { id: "full", label: "主模型", detail: "Beat This! final0 · 逐拍识别" },
];
export function engineLabel(engine: Engine): string { return engines.find(e => e.id === engine)?.label || "快速分析"; }
export interface BeatGrid { beats: number[]; downbeats: number[] }
export interface Detection { engine: Engine; bpm: number; offset: number; grid: BeatGrid | null; elapsedSeconds: number; cached: boolean }
export interface MixSettings {enabled:boolean;backingVolume:number;vocalVolume:number;backingMuted:boolean;vocalMuted:boolean}
export interface Project {
  sourceKind?:"backing"|"original";
  separationEngine?:"melband"|"bsroformer";
  separation?:{engine:string;cached:boolean;inferenceSeconds:number;outputGain:number}|null;
  mix:MixSettings;
  song?: Song | null;
  engine: Engine;
  grid: BeatGrid | null;
  detection: Detection | null;
  version: number;
  source: string;
  duration: number;
  bpm: number;
  offset: number;
  loopStart: number;
  loopEnd: number;
  loopEnabled: boolean;
  metronome: boolean;
  countIn: boolean;
  countEachLoop: boolean;
  volume: number;
  clickVolume: number;
  markers: Marker[];
}
export interface Analysis { bpm: number; offset: number; confidence: number; waveform: [number, number][] }
export interface Session { project: Project; analysis: Analysis; projectPath: string | null; referenceWaves?: Record<string, [number,number][]>; warnings?: string[] }
export interface Playback { position: number; playing: boolean; countRemaining: number; track?: string; error?: string }
export const colors = {
  bg: "#101416", panel: "#181e21", elevated: "#232c30", line: "#344044",
  text: "#ecf2ec", muted: "#95a4a5", green: "#c6f484", amber: "#f3c985", red: "#ffb0a8",
};
export function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)); }
export function clock(seconds: number): string {
  const value = Math.max(0, seconds);
  return `${Math.floor(value / 60).toString().padStart(2, "0")}:${Math.floor(value % 60).toString().padStart(2, "0")}.${Math.floor(value % 1 * 10)}`;
}
export function upperBound(points: number[], time: number): number {
  let low = 0, high = points.length;
  while (low < high) { const mid = (low + high) >>> 1; if (points[mid] <= time) low = mid + 1; else high = mid; }
  return low;
}
export function beatAt(p: Project, seconds: number): number {
  if (!p.grid) return (seconds - p.offset) * p.bpm / 60;
  const beats = p.grid.beats;
  const i = clamp(upperBound(beats, seconds) - 1, 0, beats.length - 2);
  return i + (seconds - beats[i]) / (beats[i + 1] - beats[i]);
}
export function timeAtBeat(p: Project, beat: number): number {
  if (!p.grid) return p.offset + beat * 60 / p.bpm;
  const beats = p.grid.beats;
  const i = clamp(Math.floor(beat), 0, beats.length - 2);
  return beats[i] + (beat - i) * (beats[i + 1] - beats[i]);
}
export function adjacentBeat(p: Project, seconds: number, direction: number): number {
  const beat = beatAt(p, seconds);
  const next = direction > 0 ? Math.floor(beat + 0.000001) + 1 : Math.ceil(beat - 0.000001) - 1;
  return clamp(timeAtBeat(p, next), 0, p.duration);
}
export function beatNumber(p: Project, seconds: number): number {
  if (!p.grid) { const beat = Math.floor(beatAt(p, seconds) + 0.001); return beat < 0 ? -1 : beat % 4; }
  const grid = p.grid;
  const bar = upperBound(grid.downbeats, seconds + 0.000001);
  if (!bar) return -1;
  const index = upperBound(grid.beats, seconds + 0.000001) - 1;
  const first = upperBound(grid.beats, grid.downbeats[bar - 1]) - 1;
  const value = index - first;
  return value >= 0 && value < 4 ? value : -1;
}
export function snap(p: Project, seconds: number, division = 1): number {
  if (p.grid && division === 0.25 && p.grid.downbeats.length) {
    const points = p.grid.downbeats;
    const i = upperBound(points, seconds);
    const before = points[Math.max(0, i - 1)], after = points[Math.min(points.length - 1, i)];
    return Math.abs(seconds - before) <= Math.abs(seconds - after) ? before : after;
  }
  return clamp(timeAtBeat(p, Math.round(beatAt(p, seconds) * division) / division), 0, p.duration);
}
export function barAt(p: Project, seconds: number): string {
  if (p.grid) {
    if (!p.grid.downbeats.length) return "小节起点待确认";
    const bar = upperBound(p.grid.downbeats, seconds + 0.000001);
    if (!bar) return "前奏";
    const first = upperBound(p.grid.beats, p.grid.downbeats[bar - 1]) - 1;
    const next = p.grid.downbeats[bar];
    const irregular = next !== undefined && upperBound(p.grid.beats, next) - 1 - first !== 4;
    return irregular || beatNumber(p, seconds) < 0 ? `第 ${bar} 小节 · 拍数待确认` : `第 ${bar} 小节`;
  }
  const beat = beatAt(p, seconds);
  return beat < -0.001 ? "前奏" : `第 ${Math.floor(Math.max(0, beat) / 4) + 1} 小节`;
}
export function calibrate(p: Project, patch: Partial<Project>): Partial<Project> {
  if (p.grid && patch.grid === undefined) {
    if (patch.bpm !== undefined && patch.bpm !== p.bpm) return { ...patch, grid: null };
    if (patch.offset !== undefined && patch.offset !== p.offset) {
      const delta = patch.offset - p.offset;
      const beats = p.grid.beats.map(t => Number((t + delta).toFixed(9))).filter(t => t >= 0 && t <= p.duration);
      const downbeats = p.grid.downbeats.map(t => Number((t + delta).toFixed(9))).filter(t => t >= 0 && t <= p.duration);
      return { ...patch, grid: beats.length >= 2 ? { beats, downbeats } : null };
    }
  }
  return patch;
}
export function anchorDownbeat(p: Project, seconds: number): Partial<Project> {
  if (!p.grid) return { offset: seconds };
  const index = clamp(Math.round(beatAt(p, seconds)), 0, p.grid.beats.length - 1);
  const downbeats = p.grid.beats.filter((_, i) => i >= index && (i - index) % 4 === 0);
  return { offset: p.grid.beats[index], grid: { ...p.grid, downbeats } };
}
export function filename(path: string): string { return path.split(/[\\/]/).pop() || path; }
