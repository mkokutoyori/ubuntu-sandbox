import type { AdministrativeRole } from '@/database/oracle/security/OracleSession';
import type { DatabaseFileRequest, ShippedDatabaseFile } from '@/database/oracle/ShippedDatabaseFile';
import type { StandbyStatusRequest } from '@/database/oracle/dataguard/StandbyContact';
import type { OracleNetSession } from './OracleNetClient';
import {
  OracleNetCallId, OracleNetCallStatus, encodeRequest, decodeResponse,
  type OracleNetClientIdentity, type OracleNetRequest, type OracleNetResponse, type OracleNetShipRedoRequest,
} from './wire/OracleNetCall';

const CHANNEL_LOST: OracleNetResponse = {
  status: OracleNetCallStatus.Error,
  error: 'ORA-03113: end-of-file on communication channel',
};

/**
 * One request, one reply, over a session that is really open — the only
 * writing of this exchange. Every client of a remote database goes
 * through it, so a closed channel answers the same ORA- code whoever
 * asked.
 */
export function callOverOracleNet(
  session: OracleNetSession | null, request: OracleNetRequest,
): OracleNetResponse {
  if (!session || !session.isOpen()) return CHANNEL_LOST;
  const answer = session.call(encodeRequest(request));
  return (answer ? decodeResponse(answer) : null) ?? CHANNEL_LOST;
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
