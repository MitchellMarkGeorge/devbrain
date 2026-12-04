/**
 * The id of the drawn row that holds focus now, from a list's map of its drawn rows by id; none
 * while focus is outside them. A list reads it rather than its focused-row state when a key
 * arrives, as the key can come before that state, set as the row took focus, has rendered.
 */
export function rowWithFocus(
  rows: ReadonlyMap<string, Element>,
  focused: Element | null = document.activeElement,
): string | undefined {
  if (!focused) return undefined;
  for (const [id, row] of rows) if (row.contains(focused)) return id;
  return undefined;
}
