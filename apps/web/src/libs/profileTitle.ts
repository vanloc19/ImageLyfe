/** Route params arrive URL-encoded; show the readable handle in titles. */
export function decodeHandle(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
