import type { CellGroup, LegatoLog, VoiceLine } from '../../../shared/types';
import { midiName } from '../lib/pitch';
import { MAX_PINS } from '../model/defaults';
interface Props {
  lines: VoiceLine[];
  groups: CellGroup[];
  log: LegatoLog[];
  maxGlide: number;
  legatoOn: boolean;
  shortOn: boolean;
  disabled: boolean;
  onMaxGlide: (value: number) => void;
  onToggleLegato: () => void;
  onToggleShort: () => void;
  onPin: (id: number) => void;
}
export function LegatoPanel({ lines, groups, log, maxGlide, legatoOn, shortOn, disabled, onMaxGlide, onToggleLegato, onToggleShort, onPin }: Props) {
  const groupOf = new Map(groups.map(group => [group.id, group]));
  const pinnedCount = lines.filter(line => line.pinned).length;
  return <section className="panel legato-panel" aria-label="连奏声线">
    <div className="section-heading">
      <div><h2>连奏声线</h2><p className="hint">共边连通成群 · 声线跨代跟随</p></div>
      <div className="audition-toggles" role="group" aria-label="试听分层">
        <button aria-pressed={shortOn} onClick={onToggleShort}>短音</button>
        <button aria-pressed={legatoOn} onClick={onToggleLegato}>连奏</button>
      </div>
    </div>
    <label className="glide-label">最大滑音
      <input aria-label="最大滑音范围" type="range" min="1" max="24" step="1" value={maxGlide} disabled={disabled} onChange={event => onMaxGlide(Number(event.target.value))}/>
      <span className="mono">{maxGlide} 半音</span>
    </label>
    {lines.length === 0
      ? <p className="empty-lines">暂无连奏声线，群体出现后自动起音。</p>
      : <ul className="line-list">
        {lines.map(line => {
          const group = groupOf.get(line.group);
          return <li key={line.id} className={`line-row region-${line.region}`}>
            <i className="voice-dot"/>
            <span className="line-id">L{line.id}</span>
            <span className="line-reason">{line.reason}</span>
            <span className="line-target">群体 #{line.group}{group ? ` · ${group.size} 格` : ''}{group?.seam ? ' · 跨接缝' : ''}</span>
            <span className="mono">{midiName(line.midi)}</span>
            <span className="line-move">{line.entry === 'attack' ? '起音' : `移 ${line.moved.toFixed(1)} · 滑 ${line.glide >= 0 ? '+' : ''}${line.glide.toFixed(1)}`}</span>
            <button aria-label={`${line.pinned ? '放开' : '钉住'}声线 L${line.id}`} aria-pressed={line.pinned} disabled={disabled || (!line.pinned && pinnedCount >= MAX_PINS)} onClick={() => onPin(line.id)}>{line.pinned ? '放开' : '钉住'}</button>
          </li>;
        })}
      </ul>}
    {log.length > 0 && <ul className="log-list" aria-label="本代连奏说明">
      {log.map((entry, index) => <li key={index} className={`log-${entry.kind}`}>{entry.text}</li>)}
    </ul>}
    <p className="hint">仅角相触不合并 · 跨接缝按环绕最短距离 · 滑音超限即断音重新起音 · 节奏关门释放，开门自当代位置起音 · 至多钉住 {MAX_PINS} 条</p>
  </section>;
}
