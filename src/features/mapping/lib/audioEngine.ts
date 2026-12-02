import type { Instrument, Note, SustainUpdate } from '../../../shared/types';
export interface AudioEngine {
  unlock: () => Promise<void>;
  play: (notes: Note[]) => void;
  sustain: (updates: SustainUpdate[]) => void;
  stopSustained: () => void;
  stop: () => void;
  dispose: () => void;
}
interface Held {
  source: OscillatorNode;
  gain: GainNode;
  pan: StereoPannerNode;
  instrument: Instrument;
}
function wave(instrument: Instrument): OscillatorType {
  return instrument === 'bell' ? 'sine' : instrument === 'pluck' ? 'triangle' : instrument === 'bass' ? 'sawtooth' : 'square';
}
export function createAudioEngine(): AudioEngine {
  let context: AudioContext | null = null;
  const sources = new Set<OscillatorNode>();
  const held = new Map<number, Held>();
  function release(id: number, when: number) {
    const line = held.get(id);
    if (!line || !context) return;
    held.delete(id);
    line.gain.gain.setTargetAtTime(0, when, 0.045);
    try { line.source.stop(when + 0.35); } catch { /* 已结束的音源无需再次停止。 */ }
  }
  function stopSustained() {
    if (!context) return;
    const now = context.currentTime;
    for (const id of [...held.keys()]) release(id, now);
  }
  function stop() {
    for (const source of sources) {
      try { source.stop(); } catch { /* 已结束的音源无需再次停止。 */ }
      source.disconnect();
    }
    sources.clear();
    stopSustained();
  }
  return {
    async unlock() {
      context ??= new AudioContext();
      if (context.state !== 'running') await context.resume();
    },
    play(notes) {
      if (!context || context.state !== 'running') return;
      const now = context.currentTime + 0.008;
      for (const note of notes) {
        const source = context.createOscillator();
        const gain = context.createGain();
        const pan = context.createStereoPanner();
        const hz = 440 * 2 ** ((note.midi - 69) / 12);
        source.type = wave(note.instrument);
        source.frequency.setValueAtTime(note.instrument === 'drum' ? 150 : hz, now);
        if (note.instrument === 'drum') source.frequency.exponentialRampToValueAtTime(45, now + note.duration);
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(note.gain * 0.055, now + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + note.duration);
        pan.pan.value = note.pan;
        source.connect(gain).connect(pan).connect(context.destination);
        sources.add(source);
        source.onended = () => { sources.delete(source); source.disconnect(); gain.disconnect(); pan.disconnect(); };
        source.start(now);
        source.stop(now + note.duration + 0.025);
      }
    },
    sustain(updates) {
      if (!context || context.state !== 'running') return;
      const now = context.currentTime + 0.01;
      for (const update of updates) {
        if (update.action === 'release') { release(update.id, now); continue; }
        const instrument = update.instrument ?? 'bell';
        const hz = 440 * 2 ** (((update.midi ?? 69) - 69) / 12);
        const level = (update.gain ?? 0.5) * 0.045;
        const existing = held.get(update.id);
        if (existing && update.action === 'glide' && existing.instrument === instrument) {
          if (instrument !== 'drum') existing.source.frequency.setTargetAtTime(hz, now, Math.max(0.02, (update.time ?? 0.2) / 4));
          existing.pan.pan.setTargetAtTime(update.pan ?? 0, now, 0.05);
          existing.gain.gain.setTargetAtTime(level, now, 0.05);
          continue;
        }
        if (existing) release(update.id, now);
        const source = context.createOscillator();
        const gain = context.createGain();
        const pan = context.createStereoPanner();
        source.type = wave(instrument);
        source.frequency.setValueAtTime(instrument === 'drum' ? 90 : hz, now);
        pan.pan.value = update.pan ?? 0;
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(level, now + 0.02);
        source.connect(gain).connect(pan).connect(context.destination);
        source.start(now);
        held.set(update.id, { source, gain, pan, instrument });
      }
    },
    stopSustained,
    stop,
    dispose() { stop(); void context?.close(); context = null; },
  };
}
