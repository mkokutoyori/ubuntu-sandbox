import { verifyCrypt } from '@/crypto/passwords';
import type { GroupRecord } from './AccountRecords';
import { AccountSession, runTool, type ShadowToolHost, type ShadowToolResult, type ToolInput } from './AccountSession';

const EXIT_FAILURE = 1;

export type GroupShellProgram = 'newgrp' | 'sg';

const USAGES: Readonly<Record<GroupShellProgram, string>> = {
  newgrp: 'Usage: newgrp [-] [group]\n', sg: 'Usage: sg group [[-c] command]\n',
};

export interface GroupShell {
  readonly user: string;
  readonly former: string;
  readonly group: string;
  readonly gid: number;
  readonly login: boolean;
  readonly command: string | null;
  readonly logged: boolean;
}

export interface GroupShellCaller { readonly gid: number; readonly groups: readonly number[] }

function requested(session: AccountSession, words: readonly string[], ownGid: number): { group: string; command: string | null } {
  const program = session.program as GroupShellProgram;
  const refuse = (): never => session.usage(EXIT_FAILURE, USAGES[program]);
  if (program === 'sg') {
    if (words.length === 0 || words[0].startsWith('-')) refuse();
    const command = words.length > 2 && words[1] === '-c' ? words[2] : words[1];
    return { group: words[0], command: command ?? null };
  }
  if (words[0]?.startsWith('-')) refuse();
  if (words.length > 0) return { group: words[0], command: null };
  const primary = session.group.records.find(({ gid }) => gid === ownGid);
  if (primary !== undefined) return { group: primary.name, command: null };
  session.log(`GID '${ownGid}' does not exist`, 'err');
  return session.fail(EXIT_FAILURE, `GID '${ownGid}' does not exist`);
}

function admit(session: AccountSession, group: GroupRecord, user: { name: string; gid: number }): void {
  const secret = session.gshadow.locate(group.name);
  const passwd = secret?.passwd ?? group.passwd;
  const members = secret?.members ?? group.members;
  const own = session.shadow.locate(user.name)?.passwd ?? session.passwd.locate(user.name)?.passwd ?? '';
  const needsPassword = (group.gid !== user.gid && !members.includes(user.name)) || (own === '' && passwd !== '');
  if (!needsPassword || session.host.caller().uid === 0) return;
  const answer = session.ask('Password: ', true);
  if (answer === null) session.fail(EXIT_FAILURE);
  if (passwd !== '' && verifyCrypt(passwd, answer)) return;
  session.log(`Invalid password for group '${group.name}' from '${user.name}'`);
  session.warn('Invalid password.');
  session.fail(EXIT_FAILURE);
}

export function openGroupShell(
  program: GroupShellProgram, host: ShadowToolHost, caller: GroupShellCaller, args: readonly string[], input: ToolInput,
): { readonly result: ShadowToolResult; readonly shell: GroupShell | null } {
  let shell: GroupShell | null = null;
  const result = runTool(program, host, (session) => {
    const { uid, name } = host.caller();
    const user = session.passwd.locate(name) ?? session.passwd.records.find((record) => record.uid === uid);
    if (user === undefined) {
      session.log(`Cannot determine the user name of the caller (UID ${uid})`, 'warning');
      return session.fail(EXIT_FAILURE, 'Cannot determine your user name.');
    }
    const login = args[0] === '-' || args[0] === '-l';
    const { group: wanted, command } = requested(session, login ? args.slice(1) : args, user.gid);
    const named = session.group.locate(wanted);
    if (named === undefined) return session.fail(EXIT_FAILURE, `group '${wanted}' does not exist`);
    if (!caller.groups.includes(named.gid)) {
      const twin = named.members.includes(user.name) ? named : session.group.records.find(({ gid, members }) => gid === named.gid && members.includes(user.name));
      admit(session, twin ?? named, user);
    }
    const former = session.group.records.find(({ gid }) => gid === caller.gid)?.name ?? String(caller.gid);
    shell = { user: user.name, former, group: wanted, gid: named.gid, login, command, logged: session.flag('SYSLOG_SG_ENAB') };
    return undefined;
  }, input);
  return { result, shell };
}
