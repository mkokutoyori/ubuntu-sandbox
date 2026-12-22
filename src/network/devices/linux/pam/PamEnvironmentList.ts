export function environmentEntries(list: readonly string[]): Array<[string, string]> {
  return list.flatMap((assignment): Array<[string, string]> => {
    const equals = assignment.indexOf('=');
    return equals > 0 ? [[assignment.slice(0, equals), assignment.slice(equals + 1)]] : [];
  });
}
