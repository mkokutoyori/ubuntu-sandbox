import {
  ADMIN_TRANSPORT_PROTOCOL, type AdminEndpoint, type AdminSession,
} from '../../../mgmt/AdminSessionTable';
export interface AdminSessionClock {
  readonly stamp: (at: number) => string;
  readonly now: () => number;
}

export type AdminProfileLookup = (username: string) => string;

const LIST_COLUMNS: ReadonlyArray<readonly [string, number]> = [
  ['username', 21], ['local', 15], ['device', 31], ['vdom', 9], ['profile', 22], ['remote', 23], ['started', 0],
];

function fixedColumns(cells: readonly string[]): string {
  return cells.map((cell, index) => (index === cells.length - 1 ? cell : `${cell.padEnd(LIST_COLUMNS[index][1] - 1)} `)).join('');
}

function endpoint(where: AdminEndpoint): string {
  return `${where.ip}:${where.port}`;
}

function device(session: AdminSession): string {
  if (session.transport === 'console') return 'N/A';
  const local = endpoint(session.local);
  return session.localInterface.length === 0
    ? local : `${session.localInterface}:${local}`;
}

export function renderAdminSessionList(
  sessions: readonly AdminSession[], clock: AdminSessionClock, profileOf: AdminProfileLookup,
): string {
  const rows = sessions.map(session => fixedColumns([
    session.username,
    ADMIN_TRANSPORT_PROTOCOL[session.transport],
    device(session),
    session.vdom,
    profileOf(session.username),
    endpoint(session.remote),
    clock.stamp(session.since),
  ]));
  return [fixedColumns(LIST_COLUMNS.map(([header]) => header)), ...rows].join('\n');
}

export function renderAdminSessionStatus(
  session: AdminSession | undefined, clock: AdminSessionClock, profileOf: AdminProfileLookup,
): string {
  if (!session) return 'No administrative session is open.';

  return [
    `username: ${session.username}`,
    `login local: ${ADMIN_TRANSPORT_PROTOCOL[session.transport]}`,
    `login device: ${device(session)}`,
    `login remote: ${endpoint(session.remote)}`,
    `login vdom: ${session.vdom}`,
    `login access profile: ${profileOf(session.username)}`,
    `login started: ${clock.stamp(session.since)}`,
    `current time: ${clock.stamp(clock.now())}`,
  ].join('\n');
}
