export const ROW = 26;
const EXTRA = 30, NEAR = 10, UNKNOWN = 1200;

export const LEAST = 84;

export function shareOf(y, height) {
  if (!(height > 2 * LEAST)) return 0.5;
  return Math.min(height - LEAST, Math.max(LEAST, height - y)) / height;
}

export function savedShare(text) {
  const share = Number(text);
  return share > 0 && share < 1 ? share : 0.5;
}

export function rowsInView(count, offset, height, extra = EXTRA) {
  const shown = Math.ceil((height > 0 ? height : UNKNOWN) / ROW) + 1;
  const first = Math.max(0, Math.min(Math.floor(offset / ROW), count - shown));
  return { start: Math.max(0, first - extra), end: Math.min(count, first + shown + extra) };
}

export function covers(drawn, count, offset, height) {
  const near = rowsInView(count, offset, height, NEAR);
  return drawn.start <= near.start && drawn.end >= near.end;
}
