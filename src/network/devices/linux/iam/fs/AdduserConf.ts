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

export interface AdduserRanges {
  readonly firstUid: number;
  readonly lastUid: number;
  readonly firstGid: number;
  readonly lastGid: number;
}

function numberReader(text: string | null): (key: string, fallback: number) => number {
  const values = readAdduserConf(text);
  return (key, fallback) => {
    const value = Number.parseInt(values.get(key) ?? '', 10);
    return Number.isNaN(value) ? fallback : value;
  };
}

export function adduserRanges(text: string | null): AdduserRanges {
  const number = numberReader(text);
  return {
    firstUid: number('first_uid', 1000), lastUid: number('last_uid', 59999), firstGid: number('first_gid', 1000), lastGid: number('last_gid', 59999),
  };
}

export function adduserSystemRanges(text: string | null): AdduserSystemRanges {
  const number = numberReader(text);
  return {
    firstSystemUid: number('first_system_uid', PRESEED.firstSystemUid),
    lastSystemUid: number('last_system_uid', PRESEED.lastSystemUid),
    firstSystemGid: number('first_system_gid', PRESEED.firstSystemGid),
    lastSystemGid: number('last_system_gid', PRESEED.lastSystemGid),
  };
}

export function adduserDirectoryMode(text: string | null, makeGroupAlso: boolean): number {
  const values = readAdduserConf(text);
  const setgid = makeGroupAlso && /yes/i.test(values.get('setgid_home') ?? '');
  const configured = values.get('dir_mode');
  if (configured === undefined || !/[0-7]{3}/.test(configured)) return setgid ? 0o2755 : 0o755;
  if (setgid && (configured.length === 3 || /^[0-1|4-5][0-7]{3}$/.test(configured))) {
    return Number.parseInt(String(Number.parseInt(configured, 10) + 2000), 8);
  }
  return Number.parseInt(configured, 8);
}
