/**
 * Every frame of a binary search, computed from the array and target so the
 * picture and its explanation can never disagree. The model only supplies inputs.
 */
export interface SearchFrame {
  low: number;
  high: number;
  /** Index being compared in this frame, or null before the first comparison / after the end. */
  mid: number | null;
  status: 'start' | 'compare' | 'found' | 'not-found';
  /** How the comparison went, for colouring: target vs a[mid]. */
  outcome: 'less' | 'greater' | 'equal' | null;
  /** Indices this comparison rules out (shown before the range shrinks), inclusive. */
  discard: [number, number] | null;
  message: string;
}

const span = (a: number, b: number) => (a === b ? `index ${a}` : `indices ${a}–${b}`);
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(4))));

export function binarySearchFrames(array: number[], target: number): SearchFrame[] {
  const t = fmt(target);
  const frames: SearchFrame[] = [
    {
      low: 0,
      high: array.length - 1,
      mid: null,
      status: 'start',
      outcome: null,
      discard: null,
      message: `Looking for **${t}** in a sorted array of ${array.length}. The search range starts as the whole array: low = 0, high = ${array.length - 1}.`
    }
  ];
  let low = 0;
  let high = array.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const value = array[mid] as number;
    const pick = `mid = ⌊(${low} + ${high}) / 2⌋ = ${mid}, and a[${mid}] = ${fmt(value)}.`;
    if (value === target) {
      frames.push({ low, high, mid, status: 'found', outcome: 'equal', discard: null, message: `${pick} That equals ${t}: **found at index ${mid}** after ${frames.length} comparison${frames.length === 1 ? '' : 's'}.` });
      return frames;
    }
    if (value < target) {
      frames.push({ low, high, mid, status: 'compare', outcome: 'greater', discard: [low, mid], message: `${pick} ${fmt(value)} < ${t}, so ${t} can only be to the right. Rule out ${span(low, mid)} and move low to ${mid + 1}.` });
      low = mid + 1;
    } else {
      frames.push({ low, high, mid, status: 'compare', outcome: 'less', discard: [mid, high], message: `${pick} ${fmt(value)} > ${t}, so ${t} can only be to the left. Rule out ${span(mid, high)} and move high to ${mid - 1}.` });
      high = mid - 1;
    }
  }
  const comparisons = frames.length - 1;
  frames.push({
    low,
    high,
    mid: null,
    status: 'not-found',
    outcome: null,
    discard: null,
    message: `low (${low}) is now past high (${high}), so the range is empty: **${t} is not in the array**. That took ${comparisons} comparison${comparisons === 1 ? '' : 's'}.`
  });
  return frames;
}

/** Whether index i is still inside the live search range of a frame. */
export function inRange(frame: SearchFrame, i: number): boolean {
  if (frame.status === 'not-found') return false;
  if (frame.status === 'found') return i === frame.mid;
  return i >= frame.low && i <= frame.high;
}
