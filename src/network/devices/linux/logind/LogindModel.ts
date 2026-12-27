import { sessionScopeOf } from './SessionScope';
import type { SshSessionTable } from '../network/SshSessionTable';
import type { SshSession } from '../network/SshSession';
import type { UtmpSync, UtmpRecord } from '../network/UtmpSync';

export const LINGER_DIRECTORY = '/var/lib/systemd/linger';

export interface LogindSession {
  readonly id: string;
  readonly uid: number;
  readonly user: string;
  readonly seat: string;
  readonly vtnr: number;
  readonly tty: string;
  readonly leader: number;
  readonly sshdPid: number;
  readonly loginAtMs: number;
  readonly remote: boolean;
  readonly remoteHost: string;
  readonly service: string;
  readonly scope: string;
  readonly type: string;
  readonly sessionClass: string;
  readonly state: 'active' | 'online' | 'closing';
}

export interface LogindUser {
  readonly uid: number;
  readonly gid: number;
  readonly name: string;
  readonly sessions: readonly LogindSession[];
  readonly lingering: boolean;
  readonly sinceMs: number;
  readonly display: string;
  readonly state: 'active' | 'online' | 'lingering' | 'closing';
}

export interface LogindSeat {
  readonly id: string;
  readonly sessions: readonly LogindSession[];
  readonly activeSession: string;
}

export interface LogindSessionSources {
  readonly table: SshSessionTable;
  readonly utmp: UtmpSync | null;
}

function synthSession(record: UtmpRecord): SshSession {
  return {
    user: record.user, tty: record.tty, fromIp: record.fromIp, fromHost: record.fromHost ?? '',
    loginAt: new Date(record.loginAt),
    lastActivityAt: new Date(record.loginAt),
    shellPid: record.shellPid ?? 0, sshdPid: record.sshdPid ?? 0,
    uid: record.uid ?? 0,
  } as unknown as SshSession;
}

export function liveSshSessions(sources: LogindSessionSources): SshSession[] {
  if (!sources.utmp) return sources.table.list();
  const byKey = new Map<string, SshSession>();
  for (const session of sources.table.list()) byKey.set(`${session.tty}@${session.user}`, session);
  const sessions: SshSession[] = [];
  for (const record of sources.utmp.readUtmp()) {
    if (record.user === 'reboot') continue;
    sessions.push(byKey.get(`${record.tty}@${record.user}`) ?? synthSession(record));
  }
  sessions.push(...sources.table.list().filter((session) => !session.onTerminal));
  return sessions;
}

export function loginctlSessionId(session: SshSession, index: number): string {
  return session.auditId > 0 ? String(session.auditId) : String(index + 1);
}

function virtualConsoleNumber(tty: string): number {
  const match = /^tty(\d+)$/.exec(tty);
  return match === null ? 0 : Number(match[1]);
}

export const comesFromTheNetwork = (origin: string): boolean => origin !== '' && origin !== ':0';

export function logindSessions(sources: LogindSessionSources): LogindSession[] {
  return liveSshSessions(sources).map((session, index) => {
    const id = loginctlSessionId(session, index);
    const tty = session.onTerminal === false ? '' : session.tty;
    const onSeat = tty !== '' && !tty.startsWith('pts/');
    const remote = comesFromTheNetwork(session.fromIp);
    return {
      id,
      uid: session.uid,
      user: session.user,
      seat: onSeat ? 'seat0' : '',
      vtnr: onSeat ? virtualConsoleNumber(tty) : 0,
      tty,
      leader: (session.transport === 'console' && session.sshdPid !== 0 ? session.sshdPid : session.shellPid) ?? session.sshdPid ?? 0,
      sshdPid: session.sshdPid ?? 0,
      loginAtMs: session.loginAt.getTime(),
      remote,
      remoteHost: remote ? session.fromIp : '',
      service: remote ? 'sshd' : 'login',
      scope: sessionScopeOf(id),
      type: 'tty',
      sessionClass: 'user',
      state: 'active',
    };
  });
}

export interface LogindAccount {
  readonly uid: number;
  readonly gid: number;
  readonly name: string;
}

export function logindUsers(
  sessions: readonly LogindSession[],
  lingering: ReadonlySet<string>,
  account: (name: string) => LogindAccount | null,
  lingerSinceMs: (name: string) => number,
): LogindUser[] {
  const names = new Map<number, string>();
  for (const session of sessions) names.set(session.uid, session.user);
  for (const name of lingering) {
    const known = account(name);
    if (known !== null && !names.has(known.uid)) names.set(known.uid, name);
  }
  const users: LogindUser[] = [];
  for (const [uid, name] of names) {
    const own = sessions.filter((session) => session.uid === uid);
    const known = account(name);
    const lingers = lingering.has(name);
    const since = own.length > 0 ? Math.min(...own.map((session) => session.loginAtMs)) : lingerSinceMs(name);
    const state = own.length === 0 ? 'lingering' : own.some((session) => session.state === 'active') ? 'active' : 'online';
    users.push({
      uid, gid: known?.gid ?? uid, name, sessions: own, lingering: lingers, sinceMs: since,
      display: own.find((session) => session.sessionClass === 'user')?.id ?? '', state,
    });
  }
  return users.sort((a, b) => a.uid - b.uid);
}

export function logindSeats(sessions: readonly LogindSession[]): LogindSeat[] {
  const onSeat = sessions.filter((session) => session.seat === 'seat0');
  const active = onSeat.find((session) => session.state === 'active');
  return [{ id: 'seat0', sessions: onSeat, activeSession: active?.id ?? '' }];
}
