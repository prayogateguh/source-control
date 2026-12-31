const LEAST_SLIDER = 16, LEAST_MARK = 3;

const clamp = (n, low, high) => Math.min(Math.max(n, low), Math.max(low, high));

export function miniText(lines, counts, starts, rows, tab = 4, from = 0, to = rows) {
  const out = new Array(to - from).fill("");
  let first = 0;
  counts.forEach((count, i) => {
    for (let n = Math.max(0, from - starts[i]); n < count && starts[i] + n < to; n++) out[starts[i] + n - from] = lines[first + n].replaceAll("\t", " ".repeat(tab));
    first += count;
  });
  return out.join("\n");
}

export function tilesOf({ from, to }, rows, size, spare = 0) {
  const first = Math.floor(from / size), last = Math.max(first + 1, Math.ceil(to / size)), most = Math.ceil(rows / size), out = [];
  for (let i = Math.max(0, first - spare); i < Math.min(most, last + spare); i++) out.push(i);
  return out;
}

export function miniView({ rows, row, mini, content, view, top }) {
  const most = Math.max(0, content - view), at = clamp(top, 0, most), scale = mini / row;
  const whole = content * scale, slider = Math.min(view, Math.max(LEAST_SLIDER, view * scale));
  const travel = most ? Math.min(view, whole) - slider : 0;
  const shift = most && whole > view ? (at / most) * (whole - view) : 0;
  const from = Math.max(0, Math.floor(shift / mini)), to = Math.min(rows, Math.ceil((shift + view) / mini));
  return { shift, slider, top: most ? (at / most) * Math.max(0, travel) : 0, travel: Math.max(0, travel), most, from, to };
}

export const dragTo = (map, top, moved) => (map.travel ? clamp(top + (moved / map.travel) * map.most, 0, map.most) : 0);

export const jumpTo = (map, y, { row, mini, view }) => clamp(((y + map.shift) / mini) * row - view / 2, 0, map.most);

export function changedRows(blocks) {
  const added = [], removed = [];
  for (const { hunk, leftRow, rightRow } of blocks) {
    if (hunk.bn) added.push({ row: rightRow, count: hunk.bn });
    if (hunk.an) removed.push({ row: leftRow, count: hunk.an });
  }
  return { added, removed };
}

export function goneRows(blocks) {
  return blocks.filter((b) => b.rightGap).map((b) => ({ row: b.rightRow + b.hunk.bn, count: b.rightGap }));
}

export function rulerMarks(ranges, row, content, view) {
  const scale = view / Math.max(content, view), out = [];
  for (const { row: first, count } of ranges) {
    const height = Math.max(LEAST_MARK, count * row * scale), top = clamp(first * row * scale, 0, view - height), last = out.at(-1);
    if (last && top <= last.top + last.height) last.height = Math.max(last.height, top + height - last.top);
    else out.push({ top, height });
  }
  return out;
}
