// Small helpers over arrays that several modules use.

/** `items` in runs of at most `size`, in order: a query's bound parameters and a statement's rows have limits */
export function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    result.push(items.slice(start, start + size));
  }
  return result;
}
