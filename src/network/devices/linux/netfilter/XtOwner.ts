export interface PacketOwner {
  readonly uid: number;
  readonly gid: number;
  readonly supplementaryGids: readonly number[];
}

export interface OwnerIds {
  readonly uidOf: (name: string) => number | null;
  readonly gidOf: (name: string) => number | null;
}

type Options = ReadonlyMap<string, string>;

const LARGEST_ID = 2 ** 32 - 2;
const DECIDING_OPTIONS = ['--uid-owner', '--gid-owner', '--socket-exists'];

export function ownerRangeText(option: string, text: string, ids: OwnerIds | null): string | null {
  const named = option === '--uid-owner' ? ids?.uidOf(text) : ids?.gidOf(text);
  if (named !== undefined && named !== null) return String(named);
  const range = /^(\d+)(?:[-:](\d+))?$/.exec(text);
  if (range === null) return null;
  const [from, to] = [Number(range[1]), Number(range[2] ?? range[1])];
  if (from > LARGEST_ID || to > LARGEST_ID) return null;
  return from === to ? String(from) : `${from}-${to}`;
}

export function ownerMatchProblem(options: Options): string | null {
  const names = [...options.keys()];
  if (options.has('--suppl-groups') && (!options.has('--gid-owner') || names.indexOf('--gid-owner') > names.indexOf('--suppl-groups'))) {
    return 'owner: Bad value for "--suppl-groups" option: "you need to use --gid-owner first"';
  }
  if (!DECIDING_OPTIONS.some((name) => options.has(name))) return 'owner: At least one of --uid-owner, --gid-owner or --socket-exists is required';
  return null;
}

export const isEmptyOwnerRange = (options: Options): boolean => ['--uid-owner', '--gid-owner'].some((name) => {
  const [from, to] = (options.get(name) ?? '0').split('-').map(Number);
  return to !== undefined && to < from;
});

function inRange(id: number, text: string): boolean {
  const [from, to = from] = text.split('-').map(Number);
  return id >= from && id <= to;
}

export function ownerMatches(owner: PacketOwner | null, options: Options, negated: ReadonlySet<string>): boolean {
  if (owner === null) return DECIDING_OPTIONS.every((name) => options.has(name) === negated.has(name)) && !options.has('--suppl-groups');
  if (negated.has('--socket-exists')) return false;
  const uid = options.get('--uid-owner');
  if (uid !== undefined && inRange(owner.uid, uid) === negated.has('--uid-owner')) return false;
  const gid = options.get('--gid-owner');
  if (gid === undefined) return true;
  const gids = [owner.gid, ...(options.has('--suppl-groups') ? owner.supplementaryGids : [])];
  return gids.some((id) => inRange(id, gid)) !== negated.has('--gid-owner');
}
