import { useEffect, useRef, useState } from 'react';
import type { Performance, Grid, BandDocument, TrackState } from '../shared/types';
import { frameDocument } from '../shared/copy';
import { gridHash } from '../shared/grid';
import { RulesPanel } from '../features/rules';
import { GridPanel, evolve, makePattern, paintLine } from '../features/grid';
import type { PatternName } from '../features/grid';
import { MappingPanel, createAudioEngine, mapEvents } from '../features/mapping';
import { RhythmPanel, gateNotes, stepDuration } from '../features/rhythm';
import { RecordingPanel, appendFrame, createTake, exportPerformance, MAX_FRAMES } from '../features/recording';
import { LegatoPanel, emptyTrack, lineDigest, sustainUpdates, trackLines, MAX_PINS } from '../features/legato';
import { useBand } from './useBand';
import { useArchive } from './useArchive';
import { useTransport } from './useTransport';
import { TransportBar } from './TransportBar';
const emptyLegatoView = { groups: [], lines: [], log: [] };
export function App() {
  const band = useBand();
  const archive = useArchive();
  const engine = useRef<ReturnType<typeof createAudioEngine> | null>(null);
  engine.current ??= createAudioEngine();
  const [sound, setSound] = useState(false);
  const audible = useRef(false);
  const [busy, setBusy] = useState(false);
  const operation = useRef(0);
  const [recording, setRecording] = useState(false);
  const take = useRef<Performance | null>(null);
  const [frameCount, setFrameCount] = useState(0);
  const [replaying, setReplaying] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const replay = useRef<{ take: Performance; index: number; saved: { document: BandDocument; grid: Grid; generation: number } } | null>(null);
  const randomSeed = useRef(47);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const liveTrack = useRef<TrackState>(emptyTrack());
  const replayTrack = useRef<TrackState>(emptyTrack());
  const pins = useRef<Set<number>>(new Set());
  const audibleLines = useRef<Set<number>>(new Set());
  const [legatoOn, setLegatoOn] = useState(true);
  const [shortOn, setShortOn] = useState(true);
  const legatoOnRef = useRef(true);
  const shortOnRef = useRef(true);
  useEffect(() => () => { engine.current?.dispose(); }, []);
  function clearTrack() {
    liveTrack.current = emptyTrack();
    replayTrack.current = emptyTrack();
    pins.current = new Set();
    audibleLines.current = new Set();
    band.setLegato(emptyLegatoView);
  }
  function finishRecording() {
    if (take.current?.frames.length) archive.store(take.current);
    else archive.setStatus('录制尚未包含演化，可单步或开始演奏。');
    take.current = null;
    setRecording(false);
  }
  function endReplay() {
    const active = replay.current;
    if (active) band.restore(active.saved);
    replay.current = null;
    replayTrack.current = emptyTrack();
    audibleLines.current = new Set();
    setReplaying(false);
    band.setLegato({ groups: liveTrack.current.groups.groups, lines: liveTrack.current.lines, log: [] });
    archive.setStatus('重放结束，已回到演出前的工作区。');
  }
  function publish(document: BandDocument, input: Grid, generation: number, holder: { current: TrackState }, framePins: Set<number> | null) {
    const output = evolve(input, document.size, document.rule);
    const notes = gateNotes(mapEvents(output.events, document.voices, document.size), document.rhythm, generation);
    const applied = framePins ?? pins.current;
    holder.current = { ...holder.current, lines: holder.current.lines.map(line => line.pinned === applied.has(line.id) ? line : { ...line, pinned: applied.has(line.id) }) };
    const tracked = trackLines(holder.current, output.grid, { size: document.size, boundary: document.rule.boundary, maxGlide: document.legato.maxGlide, roots: document.voices.map(voice => voice.root) });
    holder.current = tracked.state;
    if (!framePins) pins.current = new Set([...pins.current].filter(id => tracked.state.lines.some(line => line.id === id)));
    const sustain = sustainUpdates(tracked.state.lines, tracked.ended, document.voices, document.rhythm, generation, audibleLines.current, stepDuration(document.rhythm) / 1000);
    audibleLines.current = legatoOnRef.current ? sustain.audible : new Set();
    band.updateGrid(output.grid, generation + 1);
    band.setEvents(output.events);
    band.setNotes(notes);
    band.setLegato({ groups: tracked.state.groups.groups, lines: tracked.state.lines, log: tracked.log });
    if (audible.current) {
      if (shortOnRef.current) engine.current?.play(notes);
      if (legatoOnRef.current) engine.current?.sustain(sustain.updates);
    }
    return { output, tracked, pinsUsed: applied };
  }
  function tick(): number | null {
    const active = replay.current;
    if (active) {
      const frame = active.take.frames[active.index];
      if (!frame) { endReplay(); return null; }
      const document = frameDocument(frame, active.take.size);
      const verified = evolve(frame.input, document.size, document.rule);
      if (gridHash(verified.grid) !== frame.outputHash) {
        endReplay(); archive.setStatus('录制校验失败，已恢复工作区。'); return null;
      }
      const { tracked } = publish(document, frame.input, frame.generation, replayTrack, frame.legato ? new Set(frame.legato.pins) : new Set());
      if (frame.legato && lineDigest(tracked.state.lines) !== lineDigest(frame.legato.lines)) {
        endReplay(); archive.setStatus('录制连奏校验失败，已恢复工作区。'); return null;
      }
      active.index++;
      setReplayIndex(active.index);
      return stepDuration(frame.rhythm);
    }
    const { document, grid, generation } = band.current.current;
    const { output, tracked, pinsUsed } = publish(document, grid, generation, liveTrack, null);
    if (take.current) {
      take.current = appendFrame(take.current, document, grid, generation, output.grid, tracked, pinsUsed);
      setFrameCount(take.current.frames.length);
      if (take.current.frames.length === MAX_FRAMES) finishRecording();
    }
    return stepDuration(document.rhythm);
  }
  const transport = useTransport(tick, () => engine.current?.stop());
  async function enableSound(): Promise<boolean> {
    try { await engine.current?.unlock(); return true; }
    catch { archive.setStatus('浏览器未能启动声音，可继续无声演化。'); return false; }
  }
  async function play() {
    if (transport.running) { transport.stop(); return; }
    const token = ++operation.current;
    setBusy(true);
    if (soundRef.current) audible.current = await enableSound();
    if (token === operation.current) transport.start();
    setBusy(false);
  }
  function reset() {
    operation.current++;
    transport.stop();
    if (replay.current) endReplay();
    else { band.updateGrid([...band.current.current.document.seed], 0); band.setEvents([]); band.setNotes([]); }
    clearTrack();
  }
  function pattern(name: PatternName) {
    transport.stop();
    const document = band.current.current.document;
    const grid = makePattern(name, document.size, randomSeed.current++);
    band.updateDocument({ ...document, seed: [...grid] });
    band.updateGrid(grid, 0); band.setEvents([]); band.setNotes([]);
    clearTrack();
  }
  function paint(from: number, to: number, value: number) {
    const document = band.current.current.document;
    const grid = paintLine(band.current.current.grid, document.size, from, to, value);
    band.updateGrid(grid);
    if (band.current.current.generation === 0) band.updateDocument({ ...document, seed: [...grid] });
  }
  function beginReplay(selected: Performance) {
    transport.stop();
    replayTrack.current = emptyTrack();
    replay.current = { take: selected, index: 0, saved: structuredClone(band.current.current) };
    setReplaying(true); setReplayIndex(0); transport.start();
  }
  function togglePin(id: number) {
    if (replay.current) return;
    const next = new Set(pins.current);
    if (next.has(id)) next.delete(id);
    else {
      if (next.size >= MAX_PINS) { archive.setStatus(`最多钉住 ${MAX_PINS} 条声线。`); return; }
      next.add(id);
    }
    pins.current = next;
    liveTrack.current = { ...liveTrack.current, lines: liveTrack.current.lines.map(line => line.id === id ? { ...line, pinned: next.has(id) } : line) };
    band.setLegato(view => ({ ...view, lines: view.lines.map(line => line.id === id ? { ...line, pinned: next.has(id) } : line) }));
  }
  function toggleLegato() {
    const next = !legatoOnRef.current;
    legatoOnRef.current = next;
    setLegatoOn(next);
    if (!next) { engine.current?.stopSustained(); audibleLines.current = new Set(); }
  }
  function toggleShort() {
    const next = !shortOnRef.current;
    shortOnRef.current = next;
    setShortOn(next);
  }
  return <main>
    <header className="page-header"><div className="brand-mark" aria-hidden="true"><span/><span/><span/><span/></div><div className="brand"><span className="eyebrow">CELLULAR BAND</span><h1>细胞自动机乐队</h1></div><p>让规则生长，让变化发声。</p><span className="studio-label">演奏工作台</span></header>
    <TransportBar running={transport.running} replaying={replaying} generation={band.generation} sound={sound} busy={busy} onPlay={() => { void play(); }} onStep={() => { tick(); }} onReset={reset} onSound={() => {
      const next = !sound;
      soundRef.current = next;
      setSound(next);
      if (!next) { audible.current = false; engine.current?.stop(); }
      else { void enableSound().then(ok => { if (soundRef.current) audible.current = ok; }); }
    }}/>
    <div className="workspace"><GridPanel grid={band.grid} size={band.document.size} generation={band.generation} events={band.events} lines={band.legato.lines} groups={band.legato.groups} disabled={replaying} onPaint={paint} onPattern={pattern}/><aside><RulesPanel rule={band.document.rule} disabled={replaying} onChange={rule => band.updateDocument({ ...band.current.current.document, rule })}/><MappingPanel voices={band.document.voices} notes={band.notes} disabled={replaying} onChange={voices => band.updateDocument({ ...band.current.current.document, voices })}/><LegatoPanel lines={band.legato.lines} groups={band.legato.groups} log={band.legato.log} maxGlide={band.document.legato.maxGlide} legatoOn={legatoOn} shortOn={shortOn} disabled={replaying} onMaxGlide={maxGlide => band.updateDocument({ ...band.current.current.document, legato: { maxGlide } })} onToggleLegato={toggleLegato} onToggleShort={toggleShort} onPin={togglePin}/></aside></div>
    <RhythmPanel rhythm={band.document.rhythm} voices={band.document.voices} generation={band.generation} disabled={replaying} onChange={rhythm => band.updateDocument({ ...band.current.current.document, rhythm })}/>
    <RecordingPanel takes={archive.takes} recording={recording} frameCount={frameCount} replaying={replaying} replayIndex={replayIndex} status={archive.status} onRecord={() => {
      if (take.current) finishRecording();
      else { take.current = createTake(band.document.size); setRecording(true); setFrameCount(0); archive.setStatus('录制中，演奏或单步以写入每一代。'); }
    }} onReplay={beginReplay} onExport={exportPerformance} onDelete={archive.remove} onImport={archive.importTake}/>
    <footer className="page-footer"><span>出生与消亡，都是一次演奏。</span><span className="mono">BAND / JDK–047</span></footer>
  </main>;
}
