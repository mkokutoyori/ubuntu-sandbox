import type { HostCapableDevice } from '@/network';
import { executeOverOracleNet, logonOverOracleNet } from '@/network/oracle-net/OracleNetSqlClient';
import { OracleNetCallStatus, type OracleNetClientIdentity } from '@/network/oracle-net/wire/OracleNetCall';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { createSQLPlusSession, getOracleDatabase } from '../database';
import { resolveOracleConnectTarget } from '../oracleNet';

export interface RemoteLogon {
  readonly username: string;
  readonly password: string;
  readonly identity: OracleNetClientIdentity;
}

export type RemoteOutcome = { readonly ok: true; readonly outputs: string[] } | { readonly ok: false; readonly error: string };

const BROKER_IDENTITY: OracleNetClientIdentity = { osUser: 'oracle', osGroup: 'dba', hostname: 'primary', terminal: 'unknown', program: 'dgmgrl' };
const BROKER_LOGON: RemoteLogon = { username: 'SYS', password: 'oracle', identity: BROKER_IDENTITY };
const INSTANCE_UNAVAILABLE = /^\s*ORA-(01034|01033|01090|03113)\b/;

export function remoteExecute(localDevice: HostCapableDevice, identifier: string, statements: readonly string[], logon: RemoteLogon = BROKER_LOGON): RemoteOutcome {
  const resolved = resolveOracleConnectTarget(localDevice, identifier, getOracleDatabase);
  if (resolved.ok === false) return { ok: false, error: resolved.error };
  if (resolved.remote === false) {
    resolved.session?.close();
    if (resolved.db.instance.state === 'SHUTDOWN') return { ok: false, error: ORACLE_ERRORS.ORA_01034 };
    const own = createSQLPlusSession(localDevice.getId(), ['/', 'as', 'sysdba'], { ...BROKER_IDENTITY, isDbaGroup: true });
    const outputs = statements.map((sql) => own.session.processLine(`${sql};`).output.join('\n'));
    own.session.disconnect();
    const unavailable = [...own.loginOutput, ...outputs].find((line) => INSTANCE_UNAVAILABLE.test(line));
    return unavailable === undefined ? { ok: true, outputs } : { ok: false, error: unavailable.trim() };
  }
  const session = resolved.session as never;
  const entry = logonOverOracleNet(session, { username: logon.username, password: logon.password, privilege: 'SYSDBA', identity: logon.identity });
  if (entry.status === OracleNetCallStatus.Error) {
    resolved.session.close();
    return { ok: false, error: entry.error };
  }
  const outputs: string[] = [];
  for (const sql of statements) {
    const answer = executeOverOracleNet(session, sql);
    if (answer.status === OracleNetCallStatus.Error) {
      resolved.session.close();
      return { ok: false, error: answer.error };
    }
    outputs.push(answer.result?.message ?? '');
  }
  resolved.session.close();
  return { ok: true, outputs };
}
