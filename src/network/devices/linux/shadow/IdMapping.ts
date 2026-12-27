import { strtolWhole } from '@/network/core/CRuntime';
import type { SubordinateRange } from './AccountRecords';
import { runTool, type AccountSession, type ShadowToolHost, type ShadowToolResult } from './AccountSession';

const EXIT_FAILURE = 1;
const UINT_MAX = 0xffffffff;
const PID_MAX = 0x7fffffff;

export type IdMapProgram = 'newuidmap' | 'newgidmap';

interface MapRange { readonly upper: number; readonly lower: number; readonly count: number }

const kindOf = (program: IdMapProgram): 'uid' | 'gid' => (program === 'newuidmap' ? 'uid' : 'gid');

export const idMapUsage = (program: IdMapProgram): string => {
  const kind = kindOf(program);
  return `usage: ${program} <pid> <${kind}> <lower${kind}> <count> [ <${kind}> <lower${kind}> <count> ] ... \n`;
};

function mapRanges(session: AccountSession, words: readonly string[], usage: () => never): MapRange[] {
  const ranges = Math.floor((words.length + 2) / 3);
  if (ranges * 3 > words.length) {
    session.warn(`ranges: ${ranges} argc: ${words.length}`);
    session.complain(`Not enough arguments to form ${ranges} mappings`);
    usage();
  }
  return Array.from({ length: ranges }, (_, index) => {
    const [upper, lower, count] = words.slice(index * 3, index * 3 + 3).map((word) => strtolWhole(word, 0) ?? usage());
    const fits = [upper, lower, count].every((value) => value >= 0 && value <= UINT_MAX);
    if (!fits || lower + count > UINT_MAX || upper + count > UINT_MAX) session.fail(EXIT_FAILURE, 'subuid overflow detected.');
    return { upper, lower, count };
  });
}

function grantedTo(session: AccountSession, kind: 'uid' | 'gid', owner: { readonly name: string; readonly uid: number }): (first: number, count: number) => boolean {
  const { records } = kind === 'uid' ? session.subuid : session.subgid;
  const names = new Set([String(owner.uid), ...session.passwd.records.filter(({ uid }) => uid === owner.uid).map(({ name }) => name)]);
  const holding = (id: number): SubordinateRange | undefined => {
    const holds = (range: SubordinateRange): boolean => id >= range.start && id < range.start + range.count;
    return records.find((range) => range.name === owner.name && holds(range)) ?? records.find((range) => names.has(range.name) && holds(range));
  };
  return (first, count) => {
    const end = first + count;
    let start = first;
    for (let range = holding(start); range !== undefined; range = holding(start)) {
      start = range.start + range.count;
      if (start >= end) return true;
    }
    return false;
  };
}

function writeMapping(session: AccountSession, kind: 'uid' | 'gid', mayDropGroups: boolean): never {
  if (kind === 'gid' && mayDropGroups) session.fail(EXIT_FAILURE, 'failed to setgroups deny\n policy: Operation not permitted');
  return session.fail(EXIT_FAILURE, `write to ${kind}_map failed: Operation not permitted`);
}

export function runIdMap(program: IdMapProgram, host: ShadowToolHost, args: readonly string[]): ShadowToolResult {
  return runTool(program, host, (session) => {
    const kind = kindOf(program);
    const usage = (): never => session.usage(EXIT_FAILURE, idMapUsage(program));
    const target = strtolWhole(args[0] ?? '', 0);
    if (target === null || target < 1 || target > PID_MAX) return usage();
    const owner = host.vfs.resolveInode(`/proc/${target}`);
    if (owner === null) return session.fail(EXIT_FAILURE, `Could not open proc directory for target ${target}`);
    const caller = host.caller();
    const account = session.passwd.records.find(({ uid }) => uid === caller.uid);
    if (account === undefined) {
      session.log(`Cannot determine the user name of the caller (UID ${caller.uid})`, 'warning');
      return session.fail(EXIT_FAILURE, 'Cannot determine your user name.');
    }
    if (caller.gid !== account.gid || account.uid !== owner.uid || account.gid !== owner.gid) {
      session.fail(EXIT_FAILURE, `Target ${kind === 'uid' ? 'process ' : ''}${target} is owned by a different user: `
        + `uid:${caller.uid} pw_uid:${account.uid} st_uid:${owner.uid}, gid:${caller.gid} pw_gid:${account.gid} st_gid:${owner.gid}`);
    }
    const ranges = mapRanges(session, args.slice(1), usage);
    const granted = grantedTo(session, kind, account);
    let allowsSetgroups = false;
    for (const { upper, lower, count } of ranges) {
      const delegated = count > 0 && granted(lower, count);
      allowsSetgroups ||= delegated;
      if (delegated || (count === 1 && lower === account[kind])) continue;
      session.fail(EXIT_FAILURE, `${kind} range [${upper}-${upper + count}) -> [${lower}-${lower + count}) not allowed`);
    }
    writeMapping(session, kind, !allowsSetgroups);
  });
}
