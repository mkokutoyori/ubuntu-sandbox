import type { AdministrativeRole } from '@/database/oracle/security/OracleSession';
import type { DatabaseFileRequest, ShippedDatabaseFile } from '@/database/oracle/ShippedDatabaseFile';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { lostContactError, oracleErrorText } from '@/database/oracle/security/SessionTermination';
import type { StandbyStatusRequest } from '@/database/oracle/dataguard/StandbyContact';
import { LogonSecret } from './wire/LogonSecret';
import type { OracleNetSession } from './OracleNetClient';
import {
  OracleNetCallId, OracleNetCallStatus, encodeRequest, decodeResponse,
  type OracleNetClientIdentity, type OracleNetRequest, type OracleNetResponse, type OracleNetShipRedoRequest,
} from './wire/OracleNetCall';

function channelLost(session: OracleNetSession | null): OracleNetResponse {
  const server = session?.server ?? null;
  const error = server === null ? ORACLE_ERRORS.ORA_03113 : oracleErrorText(lostContactError({ ...server, overNetwork: true }));
  return { status: OracleNetCallStatus.Error, error };
}

/**
 * One request, one reply, over a session that is really open — the only
 * writing of this exchange. Every client of a remote database goes
 * through it, so a closed channel answers the same ORA- code whoever
 * asked.
 */
export function callOverOracleNet(
  session: OracleNetSession | null, request: OracleNetRequest,
): OracleNetResponse {
  if (request.call !== OracleNetCallId.Logon) return exchange(session, request);
  const secret = new LogonSecret();
  const greeted = exchange(session, { call: OracleNetCallId.SessionKey, body: { AUTH_SESSKEY: secret.publicKey } });
  if (greeted.status === OracleNetCallStatus.Error) return greeted;
  const serverKey = greeted.result?.sessionKey ?? '';
  const { password, newPassword } = request.body;
  const hidden = secret.hide(password, serverKey);
  const hiddenNew = newPassword === undefined ? undefined : secret.hide(newPassword, serverKey);
  if (hidden === null || hiddenNew === null) return channelLost(session);
  return exchange(session, { call: request.call, body: { ...request.body, password: hidden, ...(hiddenNew === undefined ? {} : { newPassword: hiddenNew }) } });
}

function exchange(session: OracleNetSession | null, request: OracleNetRequest): OracleNetResponse {
  if (!session || !session.isOpen()) return channelLost(session);
  const answer = session.call(encodeRequest(request));
  const response = answer ? decodeResponse(answer) : null;
  if (response?.status === OracleNetCallStatus.Ok && response.result?.logon !== undefined) session.server = response.result.logon.server;
  return response ?? channelLost(session);
}

export function logonOverOracleNet(
  session: OracleNetSession | null,
  credentials: {
    username: string; password: string; privilege?: AdministrativeRole;
    identity: OracleNetClientIdentity;
  },
): OracleNetResponse {
  return callOverOracleNet(session, {
    call: OracleNetCallId.Logon,
    body: {
      username: credentials.username,
      password: credentials.password,
      privilege: credentials.privilege,
      identity: credentials.identity,
    },
  });
}

export interface OracleNetPeerIdentity {
  readonly instanceName: string;
  readonly deviceId: string;
}

export function identifyOverOracleNet(session: OracleNetSession | null): OracleNetPeerIdentity | null {
  const answer = callOverOracleNet(session, { call: OracleNetCallId.Identify, body: {} });
  if (answer.status !== OracleNetCallStatus.Ok || !answer.result) return null;
  const row = answer.result.rows[0];
  if (!row) return null;
  return { instanceName: String(row[0]), deviceId: String(row[1]) };
}

export function executeOverOracleNet(
  session: OracleNetSession | null, sql: string,
): OracleNetResponse {
  return callOverOracleNet(session, {
    call: OracleNetCallId.Execute,
    body: { sql },
  });
}

export function shipRedoOverOracleNet(
  session: OracleNetSession | null,
  journal: OracleNetShipRedoRequest,
): OracleNetResponse {
  return callOverOracleNet(session, { call: OracleNetCallId.ShipRedo, body: journal });
}

export function standbyStatusOverOracleNet(session: OracleNetSession | null, request: StandbyStatusRequest): OracleNetResponse {
  return callOverOracleNet(session, { call: OracleNetCallId.StandbyStatus, body: request });
}

export function shipDatafileOverOracleNet(session: OracleNetSession | null, file: ShippedDatabaseFile): OracleNetResponse {
  return callOverOracleNet(session, { call: OracleNetCallId.ShipDatafile, body: file });
}

export function databaseFileOverOracleNet(session: OracleNetSession | null, request: DatabaseFileRequest): OracleNetResponse {
  return callOverOracleNet(session, { call: OracleNetCallId.DatabaseFile, body: request });
}
