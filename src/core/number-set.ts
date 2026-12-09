import type { RangeMember } from "#types/value";

interface Interval {
  min: number;
  max: number;
}

/**
 * Normalizes random values into the public shape: a scalar for one exact value,
 * `[[min, max]]` for one continuous interval, otherwise a union of values and intervals.
 */
export function rangeSet(...members: [RangeMember, ...RangeMember[]]): number | RangeMember[] {
  const intervals = members.map(toInterval).toSorted((a, b) => a.min - b.min || a.max - b.max);
  const merged: Interval[] = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval.min <= last.max) {
      last.max = Math.max(last.max, interval.max);
    } else {
      merged.push({ ...interval });
    }
  }

  const [only] = merged;
  if (merged.length === 1 && only) {
    return only.min === only.max ? only.min : [[only.min, only.max]];
  }
  return merged.map(interval => (interval.min === interval.max ? interval.min : [interval.min, interval.max]));
}

function toInterval(member: RangeMember): Interval {
  const [min, max] = typeof member === "number" ? [member, member] : member;
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new Error(`Range bounds must be finite numbers, got ${JSON.stringify(member)}`);
  }
  if (min > max) {
    throw new Error(`Range minimum ${min} must not exceed maximum ${max}`);
  }
  return { min, max };
}
