export interface AdduserSystemRanges {
  readonly firstSystemUid: number;
  readonly lastSystemUid: number;
  readonly firstSystemGid: number;
  readonly lastSystemGid: number;
}

const PRESEED: AdduserSystemRanges = { firstSystemUid: 100, lastSystemUid: 999, firstSystemGid: 100, lastSystemGid: 999 };

export function readAdduserConf(text: string | null): Map<string, string> {
  const values = new Map<string, string>();
  if (text === null) return values;
  for (const line of text.split('\n')) {
    if (line.startsWith('#') || /^\s*$/.test(line)) continue;
    const match = /^\s*([_a-zA-Z0-9]+)\s*=\s*(.*)/.exec(line);
    if (match === null) continue;
    values.set(match[1].toLowerCase(), match[2].replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1'));
  }
  return values;
}

export function adduserSystemRanges(text: string | null): AdduserSystemRanges {
  const values = readAdduserConf(text);
  const number = (key: string, fallback: number): number => {
    const value = Number.parseInt(values.get(key) ?? '', 10);
    return Number.isNaN(value) ? fallback : value;
  };
  return {
    firstSystemUid: number('first_system_uid', PRESEED.firstSystemUid),
    lastSystemUid: number('last_system_uid', PRESEED.lastSystemUid),
    firstSystemGid: number('first_system_gid', PRESEED.firstSystemGid),
    lastSystemGid: number('last_system_gid', PRESEED.lastSystemGid),
  };
}
