import type { AdministrativeRole } from '@/database/oracle/security/OracleSession';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import type { ClientNls } from '@/database/oracle/nls/ClientNls';
import type { DirectPathReply, DirectPathRequest } from '@/database/oracle/sqlloader/DirectPathLoad';
import type { DatabaseFileRequest, ShippedDatabaseFile } from '@/database/oracle/ShippedDatabaseFile';
import type { ReceivedRedo, StandbyContact, StandbyStatusRequest } from '@/database/oracle/dataguard/StandbyContact';
import type { MountedDatabaseDescription } from '@/adapters/OracleDatabaseDuplication';
import { NS_SDU_SIZE } from './NsPacket';
import { encodeDataPackets } from './NsStream';
import { decodeWireValue, encodeWireValue } from './OracleNetValue';
import type { DescribedObject } from '@/database/oracle/commands/DescribeObject';

const CORPS = { encode: new TextEncoder(), decode: new TextDecoder() };

export enum OracleNetCallId {
  Logon = 1,
  Execute = 2,
  Logoff = 3,
  ExecuteStatement = 4,
  /** LNS -> RFS : le primaire expedie un journal archive a la standby. */
  ShipRedo = 5,
  ShipDatafile = 6,
  Identify = 7,
  Describe = 8,
  DirectPath = 9,
  DatabaseFile = 10,
  StandbyStatus = 11,
  SessionKey = 12,
}

export enum OracleNetCallStatus {
  Ok = 0,
  Error = 1,
}

export interface OracleNetClientIdentity {
  readonly osUser: string;
  readonly osGroup: string;
  readonly hostname: string;
  readonly terminal: string;
  readonly program: string;
  readonly nls?: ClientNls;
  readonly pid?: number;
}

export function oracleNetClientIdentity(context: OsSecurityContext): OracleNetClientIdentity {
  return {
    osUser: context.osUser,
    osGroup: context.osGroup,
    hostname: context.hostname,
    terminal: context.terminal,
    program: context.program,
    ...(context.nls === undefined ? {} : { nls: context.nls }),
    ...(context.clientPid === undefined ? {} : { pid: context.clientPid }),
  };
}

export interface OracleNetSessionKeyRequest {
  readonly AUTH_SESSKEY: string;
}

export interface OracleNetLogonRequest {
  readonly username: string;
  readonly password: string;
  readonly privilege?: AdministrativeRole;
  readonly identity: OracleNetClientIdentity;
  readonly proxyUser?: string;
  readonly newPassword?: string;
}

export interface OracleNetBind {
  readonly name: string;
  readonly type: string;
  readonly value: unknown;
}

export interface OracleNetServerOutput {
  readonly limit?: number;
}

export interface OracleNetExecuteRequest {
  readonly sql: string;
  readonly cursorText?: string;
  readonly binds?: readonly OracleNetBind[];
  readonly serverOutput?: OracleNetServerOutput;
}

export interface OracleNetDescribeRequest {
  readonly objectName: string;
}

export interface OracleNetStatementRequest {
  readonly statement: unknown;
}

export interface OracleNetShipRedoRequest extends ReceivedRedo {
  readonly fromDbUniqueName: string;
}

export interface OracleNetColumn {
  readonly name: string;
  readonly dataType: string;
  readonly baseType?: string;
  readonly precision?: number;
  readonly scale?: number;
  readonly charSemantics?: boolean;
  readonly nullable?: boolean;
}

export interface OracleNetServerIdentity {
  readonly pid: number;
  readonly sid: number;
  readonly serial: number;
}

export interface OracleNetLogonGreeting {
  readonly previousLogon: string | null;
  readonly versionBanner: readonly string[];
  readonly server: OracleNetServerIdentity;
}

export interface OracleNetResult {
  readonly columns: OracleNetColumn[];
  readonly rows: unknown[][];
  readonly affectedRows?: number;
  readonly isQuery: boolean;
  readonly message?: string;
  readonly report?: readonly string[];
  readonly currentSchema?: string;
  readonly nlsLanguage?: string;
  readonly binds?: readonly OracleNetBind[];
  readonly logon?: OracleNetLogonGreeting;
  readonly sessionKey?: string;
  readonly described?: DescribedObject;
  readonly directPath?: DirectPathReply;
  readonly fileText?: string;
  readonly mountedDatabase?: MountedDatabaseDescription;
  readonly standby?: StandbyContact;
  readonly implicitResults?: readonly OracleNetResult[];
  readonly serverOutputLines?: readonly string[];
  readonly printedBefore?: readonly string[];
}

export type OracleNetRequest =
  | { readonly call: OracleNetCallId.Logon; readonly body: OracleNetLogonRequest }
  | { readonly call: OracleNetCallId.SessionKey; readonly body: OracleNetSessionKeyRequest }
  | { readonly call: OracleNetCallId.Execute; readonly body: OracleNetExecuteRequest }
  | { readonly call: OracleNetCallId.ExecuteStatement; readonly body: OracleNetStatementRequest }
  | { readonly call: OracleNetCallId.ShipRedo; readonly body: OracleNetShipRedoRequest }
  | { readonly call: OracleNetCallId.StandbyStatus; readonly body: StandbyStatusRequest }
  | { readonly call: OracleNetCallId.ShipDatafile; readonly body: ShippedDatabaseFile }
  | { readonly call: OracleNetCallId.Identify; readonly body: Record<string, never> }
  | { readonly call: OracleNetCallId.Describe; readonly body: OracleNetDescribeRequest }
  | { readonly call: OracleNetCallId.DirectPath; readonly body: DirectPathRequest }
  | { readonly call: OracleNetCallId.DatabaseFile; readonly body: DatabaseFileRequest }
  | { readonly call: OracleNetCallId.Logoff; readonly body: Record<string, never> };

export type OracleNetResponse =
  | { readonly status: OracleNetCallStatus.Ok; readonly result: OracleNetResult | null }
  | { readonly status: OracleNetCallStatus.Error; readonly error: string; readonly position?: number; readonly parse?: boolean; readonly printedBefore?: readonly string[]; readonly fetchedBefore?: OracleNetResult };

export function encodeRequest(request: OracleNetRequest): Uint8Array {
  const body = CORPS.encode.encode(encodeWireValue(request.body));
  const out = new Uint8Array(1 + body.length);
  out[0] = request.call;
  out.set(body, 1);
  return out;
}

export function decodeRequest(payload: Uint8Array): OracleNetRequest | null {
  if (payload.length < 1) return null;
  const call = payload[0] as OracleNetCallId;
  let body: unknown;
  try {
    body = decodeWireValue(CORPS.decode.decode(payload.subarray(1)) || '{}');
  } catch {
    return null;
  }
  if (call === OracleNetCallId.Logon) {
    return { call, body: body as OracleNetLogonRequest };
  }
  if (call === OracleNetCallId.SessionKey) {
    return { call, body: body as OracleNetSessionKeyRequest };
  }
  if (call === OracleNetCallId.Execute) {
    return { call, body: body as OracleNetExecuteRequest };
  }
  if (call === OracleNetCallId.ExecuteStatement) {
    return { call, body: body as OracleNetStatementRequest };
  }
  if (call === OracleNetCallId.ShipRedo) {
    return { call, body: body as OracleNetShipRedoRequest };
  }
  if (call === OracleNetCallId.StandbyStatus) {
    return { call, body: body as StandbyStatusRequest };
  }
  if (call === OracleNetCallId.ShipDatafile) {
    return { call, body: body as ShippedDatabaseFile };
  }
  if (call === OracleNetCallId.Identify) {
    return { call, body: {} };
  }
  if (call === OracleNetCallId.Describe) {
    return { call, body: body as OracleNetDescribeRequest };
  }
  if (call === OracleNetCallId.DirectPath) {
    return { call, body: body as DirectPathRequest };
  }
  if (call === OracleNetCallId.DatabaseFile) {
    return { call, body: body as DatabaseFileRequest };
  }
  if (call === OracleNetCallId.Logoff) {
    return { call, body: {} };
  }
  return null;
}

export function encodeResponse(response: OracleNetResponse): Uint8Array {
  const payload = response.status === OracleNetCallStatus.Ok
    ? encodeWireValue(response.result)
    : JSON.stringify({ error: response.error, position: response.position, parse: response.parse, printedBefore: response.printedBefore, fetchedBefore: response.fetchedBefore });
  const body = CORPS.encode.encode(payload);
  const out = new Uint8Array(1 + body.length);
  out[0] = response.status;
  out.set(body, 1);
  return out;
}

export interface OracleNetTraffic {
  readonly received: number;
  readonly sent: number;
}

function packetBytes(payload: Uint8Array): number {
  return encodeDataPackets(payload, NS_SDU_SIZE).reduce((sum, packet) => sum + packet.length, 0);
}

export function oracleNetTraffic(request: Uint8Array, response: Uint8Array): OracleNetTraffic {
  return { received: packetBytes(request), sent: packetBytes(response) };
}

export function decodeResponse(payload: Uint8Array): OracleNetResponse | null {
  if (payload.length < 1) return null;
  const status = payload[0] as OracleNetCallStatus;
  let parsed: unknown;
  try {
    parsed = decodeWireValue(CORPS.decode.decode(payload.subarray(1)) || 'null');
  } catch {
    return null;
  }
  if (status === OracleNetCallStatus.Ok) {
    return { status, result: parsed as OracleNetResult | null };
  }
  if (status === OracleNetCallStatus.Error) {
    const failure = parsed as { error?: string; position?: unknown; parse?: unknown; printedBefore?: unknown; fetchedBefore?: OracleNetResult } | null;
    return {
      status,
      error: failure?.error ?? 'ORA-03113: end-of-file on communication channel',
      ...(typeof failure?.position === 'number' ? { position: failure.position } : {}),
      ...(failure?.parse === true ? { parse: true } : {}),
      ...(Array.isArray(failure?.printedBefore) ? { printedBefore: failure.printedBefore.map(String) } : {}),
      ...(failure?.fetchedBefore === undefined ? {} : { fetchedBefore: failure.fetchedBefore }),
    };
  }
  return null;
}
