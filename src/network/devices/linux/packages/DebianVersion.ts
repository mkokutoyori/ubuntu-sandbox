export interface DebianVersion {
  readonly epoch: number;
  readonly upstream: string;
  readonly revision: string;
}

export interface DebianVersionParse {
  readonly version: DebianVersion | null;
  readonly problem?: { readonly severity: 'error' | 'warning'; readonly text: string };
}

const VERSION_CHARACTERS = /^[0-9A-Za-z.+~:-]*$/;
const REVISION_CHARACTERS = /^[0-9A-Za-z.+~]*$/;

function refused(text: string): DebianVersionParse {
  return { version: null, problem: { severity: 'error', text } };
}

export function parseDebianVersionReporting(text: string): DebianVersionParse {
  const trimmed = text.replace(/^[ \t]+|[ \t]+$/g, '');
  if (trimmed === '') return refused('version string is empty');
  if (/[ \t]/.test(trimmed)) return refused('version string has embedded spaces');
  const colon = trimmed.indexOf(':');
  let epoch = 0;
  let rest = trimmed;
  if (colon >= 0) {
    const epochMatch = /^[ \t]*[+-]?\d+/.exec(trimmed);
    if (epochMatch === null) return refused('epoch in version is empty');
    if (epochMatch[0].length !== colon) return refused('epoch in version is not number');
    epoch = Number(epochMatch[0]);
    if (epoch < 0) return refused('epoch in version is negative');
    if (epoch > 2_147_483_647) return refused('epoch in version is too big');
    if (colon === trimmed.length - 1) return refused('nothing after colon in version number');
    rest = trimmed.slice(colon + 1);
  }
  const hyphen = rest.lastIndexOf('-');
  const upstream = hyphen >= 0 ? rest.slice(0, hyphen) : rest;
  const revision = hyphen >= 0 ? rest.slice(hyphen + 1) : '';
  if (hyphen >= 0 && revision === '') return refused('revision number is empty');
  if (upstream === '') return refused('version number is empty');
  const version = { epoch, upstream, revision };
  const warn = (problem: string): DebianVersionParse => ({ version, problem: { severity: 'warning', text: problem } });
  if (!/^\d/.test(upstream)) return warn('version number does not start with digit');
  if (!VERSION_CHARACTERS.test(upstream)) return warn('invalid character in version number');
  if (!REVISION_CHARACTERS.test(revision)) return warn('invalid character in revision number');
  return { version };
}

export function parseDebianVersion(text: string): DebianVersion | null {
  const parsed = parseDebianVersionReporting(text);
  return parsed.problem === undefined ? parsed.version : null;
}

function isDigit(c: string): boolean {
  return c >= '0' && c <= '9';
}

function order(c: string): number {
  if (c === '') return 0;
  if (isDigit(c)) return 0;
  if (/[A-Za-z]/.test(c)) return c.charCodeAt(0);
  if (c === '~') return -1;
  return c.charCodeAt(0) + 256;
}

function verrevcmp(left: string, right: string): number {
  let a = 0;
  let b = 0;
  while (a < left.length || b < right.length) {
    let firstDiff = 0;
    while ((a < left.length && !isDigit(left[a])) || (b < right.length && !isDigit(right[b]))) {
      const ac = order(left[a] ?? '');
      const bc = order(right[b] ?? '');
      if (ac !== bc) return ac - bc;
      a++;
      b++;
    }
    while (left[a] === '0') a++;
    while (right[b] === '0') b++;
    while (a < left.length && b < right.length && isDigit(left[a]) && isDigit(right[b])) {
      if (firstDiff === 0) firstDiff = left.charCodeAt(a) - right.charCodeAt(b);
      a++;
      b++;
    }
    if (a < left.length && isDigit(left[a])) return 1;
    if (b < right.length && isDigit(right[b])) return -1;
    if (firstDiff !== 0) return firstDiff;
  }
  return 0;
}

export function compareParsedDebianVersions(a: DebianVersion, b: DebianVersion): number {
  if (a.epoch !== b.epoch) return a.epoch > b.epoch ? 1 : -1;
  return verrevcmp(a.upstream, b.upstream) || verrevcmp(a.revision, b.revision);
}

export function compareDebianVersions(left: string, right: string): number {
  const a = parseDebianVersion(left);
  const b = parseDebianVersion(right);
  if (a === null || b === null) throw new Error(`invalid Debian version: ${a === null ? left : right}`);
  return compareParsedDebianVersions(a, b);
}
