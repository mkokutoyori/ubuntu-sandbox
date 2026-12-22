import {
  CONSOLE_SESSION_ID, LISTENER_SESSION_ID, SERVICES_SESSION_ID, type RdpSessionTable,
} from './server/rdp/RdpSession';
import { ZonedDate } from '@/network/core/time/ZonedDate';
import { formatDotNetDate } from '@/powershell/runtime/dotnetDateFormat';

export interface RdpCommandContext {
  readonly sessions: RdpSessionTable;
  readonly console: { readonly userName: string; readonly logonTimeMs: number };
  readonly currentSessionId: number;
  readonly administrator: boolean;
  readonly listening: boolean;
  readonly nowMs: number;
  readonly timezone: string;
  logoff(sessionId: number): void;
  disconnect(sessionId: number): void;
}

export interface RdpCommandResult {
  readonly output: string;
  readonly exitCode: number;
}

interface SessionRow {
  readonly sessionId: number;
  readonly sessionName: string | null;
  readonly userName: string | null;
  readonly state: 'Active' | 'Conn' | 'Disc' | 'Listen';
  readonly type: string;
  readonly logonTimeMs: number | null;
  readonly lastInputMs: number | null;
}

const QWINSTA_HEADER = ' SESSIONNAME       USERNAME                 ID  STATE   TYPE        DEVICE';
const QUSER_HEADER = ' USERNAME              SESSIONNAME        ID  STATE   IDLE TIME  LOGON TIME';
const STATE_NAMES = { Active: 'Active', Connected: 'Conn', Disconnected: 'Disc' } as const;
const MINUTE_MS = 60_000;

function sessionRows(ctx: RdpCommandContext): SessionRow[] {
  const remote: SessionRow[] = ctx.sessions.list().map((session) => ({
    sessionId: session.sessionId,
    sessionName: session.sessionName,
    userName: session.userName,
    state: STATE_NAMES[session.state],
    type: session.state === 'Disconnected' ? '' : 'rdpwd',
    logonTimeMs: session.logonTimeMs,
    lastInputMs: session.lastInputMs,
  }));
  return [
    { sessionId: SERVICES_SESSION_ID, sessionName: 'services', userName: null, state: 'Disc', type: '', logonTimeMs: null, lastInputMs: null },
    {
      sessionId: CONSOLE_SESSION_ID, sessionName: 'console', userName: ctx.console.userName, state: 'Active', type: '',
      logonTimeMs: ctx.console.logonTimeMs, lastInputMs: null,
    },
    ...remote,
    ...(ctx.listening
      ? [{ sessionId: LISTENER_SESSION_ID, sessionName: 'rdp-tcp', userName: null, state: 'Listen' as const, type: '', logonTimeMs: null, lastInputMs: null }]
      : []),
  ];
}

function marker(ctx: RdpCommandContext, row: SessionRow): string {
  return row.sessionId === ctx.currentSessionId ? '>' : ' ';
}

export function cmdQuerySession(ctx: RdpCommandContext): RdpCommandResult {
  const lines = sessionRows(ctx).map((row) => (
    marker(ctx, row) + (row.sessionName ?? '').padEnd(18) + (row.userName ?? '').padEnd(20) + String(row.sessionId).padStart(7)
    + '  ' + row.state.padEnd(8) + row.type
  ).trimEnd());
  return { output: [QWINSTA_HEADER, ...lines].join('\n'), exitCode: 0 };
}

function idleTime(row: SessionRow, nowMs: number): string {
  if (row.sessionId === CONSOLE_SESSION_ID || row.lastInputMs === null) return 'none';
  const minutes = Math.max(0, Math.floor((nowMs - row.lastInputMs) / MINUTE_MS));
  if (minutes === 0) return '.';
  if (minutes < 60) return String(minutes);
  const hours = Math.floor(minutes / 60);
  const clock = `${hours % 24}:${String(minutes % 60).padStart(2, '0')}`;
  return hours < 24 ? clock : `${Math.floor(hours / 24)}+${String(hours % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function matches(row: SessionRow, filter: string): boolean {
  const wanted = filter.toLowerCase();
  return String(row.sessionId) === filter
    || (row.userName ?? '').toLowerCase() === wanted
    || (row.sessionName ?? '').toLowerCase() === wanted;
}

export function cmdQueryUser(ctx: RdpCommandContext, args: readonly string[]): RdpCommandResult {
  const filter = args.find((arg) => !arg.startsWith('/'));
  const users = sessionRows(ctx).filter((row) => row.userName !== null && row.state !== 'Listen');
  const shown = filter === undefined ? users : users.filter((row) => matches(row, filter));
  if (shown.length === 0) return { output: `No User exists for ${filter ?? '*'}`, exitCode: 1 };
  const lines = shown.map((row) => {
    const logon = row.logonTimeMs === null ? '' : formatDotNetDate(ZonedDate.in(row.logonTimeMs, ctx.timezone), 'M/d/yyyy h:mm tt');
    return marker(ctx, row) + (row.userName ?? '').toLowerCase().padEnd(22) + (row.sessionName ?? '').padEnd(17)
      + String(row.sessionId).padStart(4) + '  ' + row.state.padEnd(6) + idleTime(row, ctx.nowMs).padStart(10) + '   ' + logon;
  });
  return { output: [QUSER_HEADER, ...lines].join('\n'), exitCode: 0 };
}

function targetOf(ctx: RdpCommandContext, args: readonly string[]): SessionRow | null | undefined {
  const named = args.find((arg) => !arg.startsWith('/'));
  const rows = sessionRows(ctx).filter((row) => row.state !== 'Listen');
  if (named === undefined) return rows.find((row) => row.sessionId === ctx.currentSessionId) ?? null;
  if (/^\d+$/.test(named)) return rows.find((row) => row.sessionId === Number(named)) ?? null;
  return rows.find((row) => (row.sessionName ?? '').toLowerCase() === named.toLowerCase());
}

function mayTouch(ctx: RdpCommandContext, row: SessionRow): boolean {
  if (row.sessionId === CONSOLE_SESSION_ID || row.sessionId === SERVICES_SESSION_ID) return false;
  return row.sessionId === ctx.currentSessionId || ctx.administrator;
}

export function cmdLogoff(ctx: RdpCommandContext, args: readonly string[]): RdpCommandResult {
  const named = args.find((arg) => !arg.startsWith('/'));
  if (named === undefined && ctx.currentSessionId === CONSOLE_SESSION_ID) {
    return { output: 'Usage: logoff <sessionid> [/server:servername] [/v]', exitCode: 1 };
  }
  const target = targetOf(ctx, args);
  if (!target) return { output: `No session exists for ID ${named ?? ''}.`, exitCode: 1 };
  if (!mayTouch(ctx, target)) {
    return {
      output: `Could not logoff session ID ${target.sessionId} from session ${target.sessionName ?? ''}, Error code 5\nError [5]: Access is denied.`,
      exitCode: 1,
    };
  }
  ctx.logoff(target.sessionId);
  return { output: '', exitCode: 0 };
}

export function cmdTsdiscon(ctx: RdpCommandContext, args: readonly string[]): RdpCommandResult {
  const target = targetOf(ctx, args);
  if (!target) return { output: '', exitCode: 1 };
  if (!mayTouch(ctx, target)) return { output: 'Error [5]: Access is denied.', exitCode: 1 };
  if (target.state === 'Active' || target.state === 'Conn') ctx.disconnect(target.sessionId);
  return { output: '', exitCode: 0 };
}
