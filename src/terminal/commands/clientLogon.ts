import type { HostCapableDevice } from '@/network';
import type { SQLPlusSession } from '@/database/oracle/commands/SQLPlusSession';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import { createSQLPlusSession } from './database';

export type ClientLogon =
  | { readonly ok: true; readonly session: SQLPlusSession; readonly serverBanner: string }
  | { readonly ok: false; readonly messages: readonly string[] };

export const NETWORK_ERROR = /^(?:ORA|TNS)-12\d{3}/;
const SESSION_LINE = /^(?:ERROR:|Process ID: |Session ID: |)$|^(?:Process|Session) ID: /;
const STARTS_MESSAGE = /^(?:[A-Z]+\d*-\d+:|Additional information:|Linux-)/;

function unwrapped(lines: readonly string[]): string[] {
  return lines.reduce<string[]>((messages, line) => (
    STARTS_MESSAGE.test(line) || messages.length === 0 ? [...messages, line] : [...messages.slice(0, -1), `${messages[messages.length - 1]} ${line}`]), []);
}

export function openClientSession(device: HostCapableDevice, words: readonly string[], caller: OsSecurityContext | undefined): ClientLogon {
  const { session, loginOutput } = createSQLPlusSession(device.getId(), [...words], caller, { silent: false });
  if (!session.isConnected()) return { ok: false, messages: unwrapped(loginOutput.filter(line => !SESSION_LINE.test(line))) };
  const connected = loginOutput.indexOf('Connected to:');
  if (connected === -1) {
    session.disconnect();
    return { ok: false, messages: session.instanceDownLines() };
  }
  return { ok: true, session, serverBanner: loginOutput[connected + 1] };
}
