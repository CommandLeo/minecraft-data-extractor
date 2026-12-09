/** A value that may vary by state or variant; keys are `name=value` conditions. */
export type ConditionalValue<T> = T | { [condition: string]: ConditionalValue<T> };

/** Inclusive `[min, max]` pair. */
export type NumberRange = [number, number];

/** One outcome of a random roll: an exact number or a continuous `[min, max]` interval. */
export type RangeMember = number | NumberRange;

/** A fixed number, or the outcomes of a random roll. An array is always a union. */
export type NumericSet = number | RangeMember[];

/** A fixed number, a numeric set, or a condition map of those. */
export type RangeValue = ConditionalValue<NumericSet>;
