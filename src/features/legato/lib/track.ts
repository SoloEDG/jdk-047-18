import type { Boundary, Grid, LegatoLog, TrackState, VoiceLine } from '../../../shared/types';
import { findGroups } from './groups';
import { assignRows } from './assign';
import { PITCH_SPAN, pitchFor, ringDelta, ringDist } from './pitch';
import { BREAK_COST, HARD_JUMP, MAX_LINES, PIN_JUMP } from '../model/defaults';

export interface TrackOptions {
  size: number;
  boundary: Boundary;
  maxGlide: number;
  roots: number[];
}
export interface TrackResult {
  state: TrackState;
  ended: VoiceLine[];
  log: LegatoLog[];
}
export function emptyTrack(): TrackState {
  return { lines: [], nextId: 1, groups: { groups: [], cellGroup: new Int32Array(0) }, grid: [] };
}
const BIG = 1e6;
const LOG_CAP = 24;
// 纯函数：由上一代声线状态与新一代网格推出持续声线，录制重放可逐代复算核对。
export function trackLines(state: TrackState, nextGrid: Grid, options: TrackOptions): TrackResult {
  const { size, boundary, maxGlide, roots } = options;
  const wrap = boundary === 'wrap';
  const found = findGroups(nextGrid, size, boundary);
  const groupOf = new Map(found.groups.map(group => [group.id, group]));
  const prevOf = new Map(state.groups.groups.map(group => [group.id, group]));
  // 存活格的血缘：下一代群体 ← 上一代群体（用于识别分裂与合并）。
  const survivorsOf = new Map<number, Set<number>>();
  const descendantsOf = new Map<number, Set<number>>();
  if (state.grid.length === nextGrid.length) {
    for (let index = 0; index < nextGrid.length; index++) {
      if (!nextGrid[index] || !state.grid[index]) continue;
      const prev = state.groups.cellGroup[index];
      const next = found.cellGroup[index];
      if (prev < 0 || next < 0) continue;
      let bag = survivorsOf.get(next);
      if (!bag) survivorsOf.set(next, bag = new Set());
      bag.add(prev);
      let kids = descendantsOf.get(prev);
      if (!kids) descendantsOf.set(prev, kids = new Set());
      kids.add(next);
    }
  }
  const linesByGroup = new Map<number, VoiceLine[]>();
  for (const line of state.lines) {
    const bag = linesByGroup.get(line.group) ?? [];
    bag.push(line);
    linesByGroup.set(line.group, bag);
  }
  // 槽位：合并群体可接多条声线（容量 = 各来源群体带入的声线数），普通群体一个槽位。
  const slots: number[] = [];
  for (const group of found.groups) {
    let capacity = 1;
    const contributors = survivorsOf.get(group.id);
    if (contributors) {
      let count = 0;
      for (const prev of contributors) count += linesByGroup.get(prev)?.length ?? 0;
      capacity = Math.max(1, count);
    }
    for (let k = 0; k < capacity; k++) slots.push(group.id);
  }
  const distTo = (line: VoiceLine, groupId: number): number => {
    const from = prevOf.get(line.group);
    const to = groupOf.get(groupId);
    if (!from || !to) return Infinity;
    return ringDist(from.cx, from.cy, to.cx, to.cy, size, wrap);
  };
  const glideTo = (line: VoiceLine, groupId: number): number => {
    const from = prevOf.get(line.group);
    const to = groupOf.get(groupId);
    if (!from || !to) return Infinity;
    return -ringDelta(from.cy, to.cy, size, wrap) * PITCH_SPAN / (size - 1);
  };
  const glideOk = (line: VoiceLine, groupId: number) => Math.abs(glideTo(line, groupId)) <= maxGlide + 1e-9;
  const nearestGroup = (line: VoiceLine): number => {
    let best = -1;
    let bestDist = Infinity;
    for (const group of found.groups) {
      const dist = distTo(line, group.id);
      if (dist < bestDist - 1e-9) { best = group.id; bestDist = dist; }
    }
    return best;
  };
  const panOf = (groupId: number): number => {
    const group = groupOf.get(groupId)!;
    return wrap ? (group.cx / size) * 2 - 1 : (group.cx / (size - 1)) * 2 - 1;
  };
  const ended: VoiceLine[] = [];
  const endLogs: LegatoLog[] = [];
  const breakLine = (line: VoiceLine, pinnedBreak: boolean, lostCompetition = false): VoiceLine => {
    const nearest = nearestGroup(line);
    let reason: string;
    if (lostCompetition) reason = '竞争落选';
    else if (nearest < 0) reason = '群体消失';
    else if (!glideOk(line, nearest)) reason = '滑音超限';
    else reason = pinnedBreak ? '钉住失联' : '距离过远';
    if (reason === '滑音超限') {
      const need = Math.abs(glideTo(line, nearest)).toFixed(1);
      endLogs.push({ kind: 'end', text: `断音：L${line.id} 的最近后继需滑音 ${need} 半音（上限 ${maxGlide}），声线结束并重新起音，不暗换群体续上` });
    } else if (reason === '竞争落选') {
      endLogs.push({ kind: 'end', text: `断音：L${line.id} 在联合分配中落选，槽位由更近的声线占用` });
    } else {
      endLogs.push({ kind: 'end', text: `断音：L${line.id} ${reason === '群体消失' ? '的群体消失' : reason === '钉住失联' ? '被钉住但硬跟随范围内无后继' : `无 ${BREAK_COST} 格内的后继`}，声线结束` });
    }
    return { ...line, reason };
  };
  const assignment = new Map<number, number>();
  const usedSlots = new Set<number>();
  const pinLogs: LegatoLog[] = [];
  // 钉住的声线先锁定最近合法后继，再从联合分配中移除。
  for (const line of state.lines.filter(value => value.pinned)) {
    let best = -1;
    let bestDist = Infinity;
    for (let slot = 0; slot < slots.length; slot++) {
      if (usedSlots.has(slot) || !glideOk(line, slots[slot])) continue;
      const dist = distTo(line, slots[slot]);
      if (dist < bestDist - 1e-9 || (Math.abs(dist - bestDist) <= 1e-9 && best >= 0 && slots[slot] < slots[best])) {
        best = slot;
        bestDist = dist;
      }
    }
    if (best >= 0 && bestDist <= PIN_JUMP) {
      assignment.set(line.id, best);
      usedSlots.add(best);
      pinLogs.push({ kind: 'pin', text: `钉住：L${line.id} 锁定跟随群体 #${slots[best]}（移动 ${bestDist.toFixed(1)} 格）` });
    } else {
      ended.push(breakLine(line, true));
    }
  }
  // 其余声线联合分配：总移动距离 + 断音代价最小；最近后继滑音超限者强制断音，不暗换群体。
  const rest = state.lines.filter(value => !value.pinned);
  const forced: VoiceLine[] = [];
  const pool: VoiceLine[] = [];
  for (const line of rest) {
    const nearest = nearestGroup(line);
    if (nearest >= 0 && !glideOk(line, nearest)) forced.push(line);
    else pool.push(line);
  }
  for (const line of forced) ended.push(breakLine(line, false));
  const freeSlots = slots.map((_, index) => index).filter(index => !usedSlots.has(index));
  const competition = new Map<number, number>();
  if (pool.length && freeSlots.length) {
    const cols = freeSlots.length + pool.length;
    const cost: number[][] = pool.map(line => {
      const row: number[] = [];
      for (let j = 0; j < cols; j++) {
        if (j >= freeSlots.length) { row.push(BREAK_COST); continue; }
        const groupId = slots[freeSlots[j]];
        const ok = glideOk(line, groupId);
        const dist = distTo(line, groupId);
        if (ok && dist <= BREAK_COST) competition.set(groupId, (competition.get(groupId) ?? 0) + 1);
        row.push(ok && dist <= HARD_JUMP ? dist : BIG);
      }
      return row;
    });
    const match = assignRows(cost);
    for (let i = 0; i < pool.length; i++) {
      const col = match[i];
      if (col >= 0 && col < freeSlots.length && cost[i][col] < BIG / 2) {
        assignment.set(pool[i].id, freeSlots[col]);
        usedSlots.add(freeSlots[col]);
      } else {
        const contested = cost[i].slice(0, freeSlots.length).some(value => value <= BREAK_COST);
        ended.push(breakLine(pool[i], false, contested));
      }
    }
  } else {
    for (const line of pool) ended.push(breakLine(line, false));
  }
  // 汇总分配结果，生成持续声线与解释。
  const linesOnGroup = new Map<number, number[]>();
  for (const [lineId, slot] of assignment) {
    const bag = linesOnGroup.get(slots[slot]) ?? [];
    bag.push(lineId);
    linesOnGroup.set(slots[slot], bag);
  }
  const continued: VoiceLine[] = [];
  const splitFrom = new Map<number, number[]>();
  for (const line of state.lines) {
    const slot = assignment.get(line.id);
    if (slot === undefined) continue;
    const groupId = slots[slot];
    const group = groupOf.get(groupId)!;
    const moved = distTo(line, groupId);
    const glide = glideTo(line, groupId);
    const merged = (linesOnGroup.get(groupId)?.length ?? 0) >= 2;
    const split = (descendantsOf.get(line.group)?.size ?? 0) >= 2;
    if (split) {
      const bag = splitFrom.get(line.group) ?? [];
      bag.push(line.id);
      splitFrom.set(line.group, bag);
    }
    continued.push({
      id: line.id, group: groupId, region: group.region,
      midi: line.midi + glide, pan: panOf(groupId), pinned: line.pinned, entry: 'continue',
      reason: line.pinned ? '钉住跟随' : merged ? '合并持续' : split ? '分裂跟随' : '持续',
      moved, glide,
    });
  }
  // 未占槽位的群体新起音（每个群体至多一条新声线，受声线池上限约束）。
  const created: VoiceLine[] = [];
  const infoLogs: LegatoLog[] = [];
  let nextId = state.nextId;
  const spawned = new Set<number>();
  for (let slot = 0; slot < slots.length; slot++) {
    if (usedSlots.has(slot)) continue;
    const groupId = slots[slot];
    if (spawned.has(groupId)) continue;
    spawned.add(groupId);
    const group = groupOf.get(groupId)!;
    if (continued.length + created.length >= MAX_LINES) {
      infoLogs.push({ kind: 'info', text: `声线池已满（${MAX_LINES} 条），群体 #${groupId} 未起音` });
      continue;
    }
    created.push({
      id: nextId++, group: groupId, region: group.region,
      midi: pitchFor(group.cy, size, roots[group.region] ?? 60), pan: panOf(groupId),
      pinned: false, entry: 'attack', reason: '新起音', moved: 0, glide: 0,
    });
  }
  const lines = [...continued, ...created].sort((a, b) => a.id - b.id);
  const mergeLogs: LegatoLog[] = [];
  for (const [groupId, ids] of linesOnGroup) {
    if (ids.length >= 2) mergeLogs.push({ kind: 'merge', text: `合并：${ids.map(id => `L${id}`).join('、')} 汇入群体 #${groupId}，各自保留声线` });
  }
  const splitLogs: LegatoLog[] = [];
  for (const [prev, ids] of splitFrom) {
    const targets = [...(descendantsOf.get(prev) ?? [])].sort((a, b) => a - b);
    splitLogs.push({ kind: 'split', text: `分裂：群体 #${prev} 分为 ${targets.map(id => `#${id}`).join('、')}，${ids.map(id => `L${id}`).join('、')} 各随一个后继` });
  }
  const crossLogs: LegatoLog[] = [];
  for (const [groupId, count] of competition) {
    if (count >= 2) crossLogs.push({ kind: 'cross', text: `交叉：群体 #${groupId} 有 ${count} 条候选声线，按总移动距离与断音代价联合分配，未各自就近重复占用` });
  }
  const seamLogs: LegatoLog[] = [];
  for (const line of lines) {
    const group = groupOf.get(line.group);
    if (group?.seam) seamLogs.push({ kind: 'seam', text: `跨接缝：群体 #${line.group} 跨越环绕接缝，L${line.id} 的距离与滑音按最短环绕路径连续计算` });
  }
  const touchLogs: LegatoLog[] = [];
  const lined = new Set(lines.map(line => line.group));
  for (const group of found.groups) {
    for (const other of group.touch) {
      if (other <= group.id || (!lined.has(group.id) && !lined.has(other))) continue;
      touchLogs.push({ kind: 'touch', text: `角触：群体 #${group.id} 与 #${other} 暂时仅角相触，不合并、互不断音` });
    }
  }
  const attackLogs: LegatoLog[] = created.length <= 6
    ? created.map(line => ({ kind: 'attack' as const, text: `起音：L${line.id} 自群体 #${line.group} 响起` }))
    : [{ kind: 'attack' as const, text: `起音：${created.length} 条新声线自新群体响起` }];
  const log = [...pinLogs, ...mergeLogs, ...splitLogs, ...crossLogs, ...seamLogs, ...touchLogs, ...endLogs, ...attackLogs, ...infoLogs];
  if (log.length > LOG_CAP) {
    const extra = log.length - LOG_CAP + 1;
    log.splice(LOG_CAP - 1, extra + 1, { kind: 'info', text: `…另有 ${extra} 条连奏说明从略` });
  }
  return { state: { lines, nextId, groups: found, grid: nextGrid }, ended, log };
}
// 连奏对应的规范摘要，重放时逐代复算比对，核对相同的连奏关系。
export function lineDigest(lines: VoiceLine[]): string {
  const text = lines.map(line => [
    line.id, line.group, line.region, line.midi.toFixed(4), line.pan.toFixed(4),
    line.pinned ? 1 : 0, line.entry, line.reason, line.moved.toFixed(4), line.glide.toFixed(4),
  ].join(',')).join('|');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
