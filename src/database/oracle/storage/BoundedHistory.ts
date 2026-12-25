export function dropOldestBeyond<T>(entries: T[], limit: number): void {
  const excess = entries.length - limit;
  if (excess === 1) entries.shift();
  else if (excess > 1) entries.splice(0, excess);
}
