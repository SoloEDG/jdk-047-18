export const PITCH_SPAN = 24;
// 音高随群体实际位置变化：越靠上越高，纵向跨两个八度。
export function pitchFor(cy: number, size: number, root: number): number {
  return root + ((size - 1 - cy) / (size - 1)) * PITCH_SPAN;
}
// 环绕边界取圆环上的最短有向距离，跨接缝的位移不会被算成绕远路。
export function ringDelta(from: number, to: number, size: number, wrap: boolean): number {
  let delta = to - from;
  if (wrap) {
    if (delta > size / 2) delta -= size;
    else if (delta < -size / 2) delta += size;
  }
  return delta;
}
export function ringDist(ax: number, ay: number, bx: number, by: number, size: number, wrap: boolean): number {
  return Math.hypot(ringDelta(ax, bx, size, wrap), ringDelta(ay, by, size, wrap));
}
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function midiName(midi: number): string {
  const rounded = Math.round(midi);
  const cents = Math.round((midi - rounded) * 100);
  const name = NAMES[((rounded % 12) + 12) % 12] + (Math.floor(rounded / 12) - 1);
  return cents === 0 ? name : `${name}${cents > 0 ? '+' : ''}${cents}¢`;
}
