import type { Rhythm, SustainUpdate, Voice, VoiceLine } from '../../../shared/types';
export interface SustainPlan {
  updates: SustainUpdate[];
  audible: Set<number>;
}
// 把连奏声线翻译成发声指令：节奏关门即释放，再开门从当代位置重新起音；
// 持续声线滑行到新音高，新起音与重新开门都重新触发音头。
export function sustainUpdates(
  lines: VoiceLine[],
  ended: VoiceLine[],
  voices: Voice[],
  rhythm: Rhythm,
  generation: number,
  previouslyAudible: Set<number>,
  glideSeconds: number,
): SustainPlan {
  const updates: SustainUpdate[] = [];
  const audible = new Set<number>();
  for (const line of ended) updates.push({ id: line.id, action: 'release' });
  const step = generation % 16;
  for (const line of lines) {
    const voice = voices[line.region];
    const open = Boolean(voice) && !voice.muted && Boolean(rhythm.gates[line.region]?.[step]);
    if (!open) {
      if (previouslyAudible.has(line.id)) updates.push({ id: line.id, action: 'release' });
      continue;
    }
    audible.add(line.id);
    updates.push({
      id: line.id,
      action: line.entry === 'attack' || !previouslyAudible.has(line.id) ? 'attack' : 'glide',
      instrument: voice.birth,
      midi: line.midi,
      pan: line.pan,
      gain: voice.gain,
      time: glideSeconds,
    });
  }
  return { updates, audible };
}
