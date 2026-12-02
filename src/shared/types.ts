export type Grid = number[];
export type Boundary = 'wrap' | 'wall';
export interface Rule { birth: number[]; survive: number[]; boundary: Boundary }
export type Instrument = 'bell' | 'pluck' | 'bass' | 'drum';
export type EventKind = 'birth' | 'death';
export interface CellEvent { index: number; x: number; y: number; kind: EventKind }
export interface Voice {
  name: string;
  birth: Instrument;
  death: Instrument;
  root: number;
  gain: number;
  muted: boolean;
}
export interface Rhythm { bpm: number; gates: boolean[][] }
export interface LegatoSettings { maxGlide: number }
export interface BandDocument {
  size: number;
  seed: Grid;
  rule: Rule;
  voices: Voice[];
  rhythm: Rhythm;
  legato: LegatoSettings;
}
export interface Note {
  index: number;
  region: number;
  kind: EventKind;
  instrument: Instrument;
  midi: number;
  pan: number;
  gain: number;
  duration: number;
}
export interface PerformanceFrame {
  generation: number;
  input: Grid;
  rule: Rule;
  voices: Voice[];
  rhythm: Rhythm;
  outputHash: string;
  legato?: FrameLegato;
}
export interface Performance {
  version: 1;
  id: string;
  name: string;
  created: string;
  size: number;
  frames: PerformanceFrame[];
}
export interface Evolution {
  grid: Grid;
  events: CellEvent[];
}
export interface CellGroup {
  id: number;
  size: number;
  cx: number;
  cy: number;
  region: number;
  seam: boolean;
  touch: number[];
}
export interface GroupResult {
  groups: CellGroup[];
  cellGroup: Int32Array;
}
export type LineEntry = 'attack' | 'continue';
export interface VoiceLine {
  id: number;
  group: number;
  region: number;
  midi: number;
  pan: number;
  pinned: boolean;
  entry: LineEntry;
  reason: string;
  moved: number;
  glide: number;
}
export interface TrackState {
  lines: VoiceLine[];
  nextId: number;
  groups: GroupResult;
  grid: Grid;
}
export type LegatoLogKind = 'attack' | 'end' | 'merge' | 'split' | 'cross' | 'touch' | 'seam' | 'pin' | 'info';
export interface LegatoLog { kind: LegatoLogKind; text: string }
export interface LegatoView { groups: CellGroup[]; lines: VoiceLine[]; log: LegatoLog[] }
export interface FrameLegato {
  maxGlide: number;
  nextId: number;
  pins: number[];
  lines: VoiceLine[];
}
export interface SustainUpdate {
  id: number;
  action: 'attack' | 'glide' | 'release';
  instrument?: Instrument;
  midi?: number;
  pan?: number;
  gain?: number;
  time?: number;
}
