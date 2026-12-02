import type { Boundary, CellGroup, Grid, GroupResult } from '../../../shared/types';
import { regionAt } from '../../../shared/grid';
const ORTHOGONAL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
// 按共边（四邻）连通把活格组成群体；环绕边界下邻居跨接缝回绕。
// 质心在环绕边界取圆环均值，仅角相触的群体不合并，但记录 touch 供界面解释。
export function findGroups(grid: Grid, size: number, boundary: Boundary): GroupResult {
  const wrap = boundary === 'wrap';
  const cellGroup = new Int32Array(grid.length).fill(-1);
  const groups: CellGroup[] = [];
  const touches: Set<number>[] = [];
  for (let start = 0; start < grid.length; start++) {
    if (!grid[start] || cellGroup[start] !== -1) continue;
    const id = groups.length;
    const stack = [start];
    cellGroup[start] = id;
    let count = 0;
    let minX = size, maxX = -1, minY = size, maxY = -1;
    let sumX = 0, sumY = 0, sinX = 0, cosX = 0, sinY = 0, cosY = 0;
    while (stack.length) {
      const cell = stack.pop()!;
      count++;
      const x = cell % size;
      const y = Math.floor(cell / size);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      sumX += x; sumY += y;
      const angleX = (x / size) * Math.PI * 2;
      const angleY = (y / size) * Math.PI * 2;
      sinX += Math.sin(angleX); cosX += Math.cos(angleX);
      sinY += Math.sin(angleY); cosY += Math.cos(angleY);
      for (const [dx, dy] of ORTHOGONAL) {
        let nx = x + dx;
        let ny = y + dy;
        if (wrap) { nx = (nx + size) % size; ny = (ny + size) % size; }
        else if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
        const next = ny * size + nx;
        if (grid[next] && cellGroup[next] === -1) { cellGroup[next] = id; stack.push(next); }
      }
    }
    let cx: number;
    let cy: number;
    if (wrap) {
      cx = (Math.atan2(sinX / count, cosX / count) / (Math.PI * 2)) * size;
      cy = (Math.atan2(sinY / count, cosY / count) / (Math.PI * 2)) * size;
      if (cx < 0) cx += size;
      if (cy < 0) cy += size;
    } else {
      cx = sumX / count;
      cy = sumY / count;
    }
    const seam = wrap && (maxX - minX > size / 2 || maxY - minY > size / 2);
    groups.push({ id, size: count, cx, cy, region: regionAt(cx, cy, size), seam, touch: [] });
    touches.push(new Set());
  }
  for (let index = 0; index < grid.length; index++) {
    if (!grid[index]) continue;
    const a = cellGroup[index];
    const x = index % size;
    const y = Math.floor(index / size);
    for (const [dx, dy] of DIAGONAL) {
      let nx = x + dx;
      let ny = y + dy;
      if (wrap) { nx = (nx + size) % size; ny = (ny + size) % size; }
      else if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const b = cellGroup[ny * size + nx];
      if (b >= 0 && b !== a) { touches[a].add(b); touches[b].add(a); }
    }
  }
  groups.forEach((group, index) => { group.touch = [...touches[index]].sort((p, q) => p - q); });
  return { groups, cellGroup };
}
