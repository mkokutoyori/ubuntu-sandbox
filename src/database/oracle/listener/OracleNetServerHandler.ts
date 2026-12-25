import { rowsBeforeFailure } from '../../engine/executor/FetchedBeforeFailure';
import { printedLinesOfFailure } from '../plsql/DbmsOutputBuffer';
import type { OracleDatabase, SessionEnding } from '../OracleDatabase';
import type { OracleExecutor } from '../OracleExecutor';
import type { OracleNetCallContext, OracleNetCallHandler, OracleNetPeer } from '@/network/oracle-net/OracleNetService';
import {
  OracleNetCallId, OracleNetCallStatus, decodeRequest, encodeResponse, oracleNetTraffic,
  type OracleNetLogonRequest, type OracleNetRequest, type OracleNetServerIdentity, type OracleNetShipRedoRequest,
} from '@/network/oracle-net/wire/OracleNetCall';
import { LogonSecret } from '@/network/oracle-net/wire/LogonSecret';
import type { DatabaseFileRequest, ShippedDatabaseFile } from '../ShippedDatabaseFile';
import { configurationsDisagree, dataGuardMembers, type StandbyStatusRequest } from '../dataguard/StandbyContact';
import type { OsSecurityContext } from '../security/types';
import type { ResultSet } from '../../engine/executor/ResultSet';
import { bindMapOf, oracleNetResultOf, wireBindsOf } from './OracleNetResultSet';
import { ORACLE_ERRORS } from '../OracleConfig';
import { locateStatementError } from '../commands/ErrorPosition';
import { relationCatalogOf } from '../commands/RelationColumns';
import type { DirectPathRequest } from '../sqlloader/DirectPathLoad';
import { describeObject } from '../commands/DescribeObject';

interface ServerSession {
  readonly sid: number;
  readonly executor: OracleExecutor;
  readonly previousLogon?: string | null;
}

function sessionKeyOf(context: OracleNetCallContext): string {
  return `${context.peer.remoteIp}:${context.peer.remotePort}`;
}

function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > 0 ? text : 'ORA-03113: end-of-file on communication channel';
}

export class OracleNetServerHandler implements OracleNetCallHandler {
  private readonly sessions = new Map<string, ServerSession>();
  private readonly logonKeys = new Map<string, { readonly secret: LogonSecret; readonly clientKey: string }>();

  constructor(
    private readonly resolveDatabase: () => OracleDatabase | null,
    private readonly handOver: ((peer: OracleNetPeer, serverPid: number | null) => void) | null = null,
  ) {}

  handleCall(request: Uint8Array, context: OracleNetCallContext): Uint8Array | null {
    const decoded = decodeRequest(request);
    if (!decoded) {
      return encodeResponse({
        status: OracleNetCallStatus.Error,
        error: 'ORA-03137: malformed TTC packet from client rejected',
      });
    }
    const database = this.resolveDatabase();
    if (!database) {
      return encodeResponse({
        status: OracleNetCallStatus.Error,
        error: 'ORA-01034: ORACLE not available',
      });
    }
    const key = sessionKeyOf(context);
    this.handOver?.(context.peer, null);
    const response = this.answer(database, key, request, decoded, context);
    const session = this.sessions.get(key);
    const serverPid = session === undefined ? undefined : database.instance.getServerProcess(session.sid)?.pid;
    if (serverPid !== undefined) this.handOver?.(context.peer, serverPid);
    return response;
  }

  private answer(database: OracleDatabase, key: string, request: Uint8Array, decoded: OracleNetRequest, context: OracleNetCallContext): Uint8Array {
    if (decoded.call === OracleNetCallId.Identify) {
      return encodeResponse({
        status: OracleNetCallStatus.Ok,
        result: {
          columns: [
            { name: 'INSTANCE_NAME', dataType: 'VARCHAR2' },
            { name: 'DEVICE_ID', dataType: 'VARCHAR2' },
          ],
          rows: [[database.instance.config.sid, database.instance.getDeviceId()]],
          isQuery: true,
        },
      });
    }
    if (decoded.call === OracleNetCallId.SessionKey) {
      const secret = new LogonSecret();
      this.logonKeys.set(key, { secret, clientKey: decoded.body.AUTH_SESSKEY });
      return encodeResponse({ status: OracleNetCallStatus.Ok, result: { columns: [], rows: [], isQuery: false, sessionKey: secret.publicKey } });
    }
    if (decoded.call === OracleNetCallId.Logon) {
      const revealed = this.revealedCredentials(key, decoded.body);
      return revealed === null
        ? encodeResponse({ status: OracleNetCallStatus.Error, error: ORACLE_ERRORS.ORA_01017 })
        : this.logon(database, key, revealed, context);
    }
    if (decoded.call === OracleNetCallId.Execute) {
      const binds = decoded.body.binds ?? [];
      return this.execute(request, key, (session) => {
        session.executor.sqlplusBinds = binds.length === 0 ? null : bindMapOf(binds);
        session.executor.updateContext({ serverOutput: decoded.body.serverOutput !== undefined, serverOutputLimit: decoded.body.serverOutput?.limit });
        return database.executeSql(session.executor, decoded.body.sql, decoded.body.cursorText);
      },
        (session, error) => this.statementFailure(database, session, decoded.body.sql, error));
    }
    if (decoded.call === OracleNetCallId.ShipRedo) {
      return this.receiveRedo(database, decoded.body);
    }
    if (decoded.call === OracleNetCallId.StandbyStatus) {
      return this.answerStandbyStatus(database, decoded.body);
    }
    if (decoded.call === OracleNetCallId.ShipDatafile) {
      return this.receiveDatafile(database, key, decoded.body);
    }
    if (decoded.call === OracleNetCallId.DatabaseFile) {
      return this.serveDatabaseFile(database, key, decoded.body);
    }
    if (decoded.call === OracleNetCallId.Describe) {
      return this.describe(database, request, key, decoded.body.objectName);
    }
    if (decoded.call === OracleNetCallId.DirectPath) {
      return this.directPath(request, key, decoded.body);
    }
    if (decoded.call === OracleNetCallId.ExecuteStatement) {
      return this.execute(request, key, (session) =>
        session.executor.execute(
          decoded.body.statement as import('../../engine/parser/ASTNode').Statement));
    }
    return this.logoff(database, key);
  }

  /**
   * RFS — le processus qui, sur la standby, ECRIT ce que le LNS du
   * primaire lui envoie. Le journal atterrit sur le disque de CETTE
   * machine et son enregistrement entre dans SON fichier de controle.
   */
  private receiveRedo(
    database: OracleDatabase, body: OracleNetShipRedoRequest,
  ): Uint8Array {
    try {
      if (database.instance.state === 'SHUTDOWN') {
        return encodeResponse({ status: OracleNetCallStatus.Error, error: 'ORA-01034: ORACLE not available' });
      }
      database.instance.receiveShippedRedo(body);
      return encodeResponse({
        status: OracleNetCallStatus.Ok,
        result: {
          columns: [], rows: [], isQuery: false,
          message: `RFS: archived log thread ${body.thread} sequence ${body.sequence} received`,
          standby: database.instance.standbyContact(),
        },
      });
    } catch (error) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: errorText(error) });
    }
  }

  private answerStandbyStatus(database: OracleDatabase, request: StandbyStatusRequest): Uint8Array {
    const { instance } = database;
    if (instance.state === 'SHUTDOWN') return encodeResponse({ status: OracleNetCallStatus.Error, error: ORACLE_ERRORS.ORA_01034 });
    if (configurationsDisagree(request, dataGuardMembers(instance.getParameter('log_archive_config')))) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: ORACLE_ERRORS.ORA_16047 });
    }
    return encodeResponse({ status: OracleNetCallStatus.Ok, result: { columns: [], rows: [], isQuery: false, standby: instance.standbyContact() } });
  }

  private receiveDatafile(database: OracleDatabase, key: string, body: ShippedDatabaseFile): Uint8Array {
    if (!this.sessions.has(key)) return encodeResponse({ status: OracleNetCallStatus.Error, error: ORACLE_ERRORS.ORA_01012 });
    try {
      const stored = database.receiveShippedDatafile(body);
      return encodeResponse({ status: OracleNetCallStatus.Ok, result: { columns: [], rows: [[stored]], isQuery: false } });
    } catch (error) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: errorText(error) });
    }
  }

  private serveDatabaseFile(database: OracleDatabase, key: string, request: DatabaseFileRequest): Uint8Array {
    if (!this.sessions.has(key)) return encodeResponse({ status: OracleNetCallStatus.Error, error: ORACLE_ERRORS.ORA_01012 });
    try {
      return encodeResponse({ status: OracleNetCallStatus.Ok, result: { columns: [], rows: [], isQuery: false, ...database.serveDatabaseFile(request) } });
    } catch (error) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: errorText(error) });
    }
  }

  private revealedCredentials(key: string, body: OracleNetLogonRequest): OracleNetLogonRequest | null {
    const exchange = this.logonKeys.get(key);
    this.logonKeys.delete(key);
    if (exchange === undefined) return null;
    const password = exchange.secret.reveal(body.password, exchange.clientKey);
    const newPassword = body.newPassword === undefined ? undefined : exchange.secret.reveal(body.newPassword, exchange.clientKey);
    if (password === null || newPassword === null) return null;
    return { ...body, password, ...(newPassword === undefined ? {} : { newPassword }) };
  }

  private logon(
    database: OracleDatabase,
    key: string,
    body: OracleNetLogonRequest,
    context: OracleNetCallContext,
  ): Uint8Array {
    this.closeSession(database, key);
    const osContext: OsSecurityContext = {
      osUser: body.identity?.osUser ?? context.userName ?? 'oracle',
      osGroup: body.identity?.osGroup ?? 'dba',
      isDbaGroup: false,
      hostname: body.identity?.hostname ?? context.hostName ?? context.peer.remoteIp,
      terminal: body.identity?.terminal ?? 'unknown',
      program: body.identity?.program ?? context.programName ?? 'sqlplus',
      clientIp: context.peer.remoteIp,
      clientPort: context.peer.remotePort,
      ...(body.identity?.pid === undefined ? {} : { clientPid: body.identity.pid }),
      ...(context.overTls === true ? { overTls: true } : {}),
      ...(context.networkServices === undefined ? {} : { networkServices: context.networkServices }),
      ...(body.identity?.nls === undefined ? {} : { nls: body.identity.nls }),
    };
    try {
      const session: ServerSession = body.privilege === 'SYSDBA'
        ? database.connectAsSysdba(osContext, {
            username: body.username || 'SYS', password: body.password, transport: 'tcp',
          })
        : body.privilege !== undefined
          ? database.connectAsRole(body.privilege, osContext, {
              username: body.username || body.privilege, password: body.password, transport: 'tcp',
            })
          : database.connect(body.username, body.password, osContext, 'tcp', body.proxyUser, body.newPassword);
      database.bindSessionToService(session.sid, context.service);
      this.sessions.set(key, session);
      session.executor.recordSqlPlusLogonCalls();
      return encodeResponse({
        status: OracleNetCallStatus.Ok,
        result: { columns: [], rows: [], isQuery: false, logon: { previousLogon: session.previousLogon ?? null, versionBanner: database.instance.getVersionBanner(), server: this.serverIdentity(database, session.sid) } },
      });
    } catch (error) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: errorText(error) });
    }
  }

  private serverIdentity(database: OracleDatabase, sid: number): OracleNetServerIdentity {
    return {
      pid: database.instance.getServerProcess(sid)?.pid ?? 0, sid,
      serial: database.getConnections().find(connection => connection.sid === sid)?.serial ?? 0,
    };
  }

  private execute(
    request: Uint8Array,
    key: string,
    run: (session: ServerSession) => ResultSet,
    failure: (session: ServerSession, error: unknown) => Uint8Array = (_, error) =>
      encodeResponse({ status: OracleNetCallStatus.Error, error: errorText(error) }),
  ): Uint8Array {
    const session = this.sessions.get(key);
    if (!session) {
      return encodeResponse({
        status: OracleNetCallStatus.Error,
        error: 'ORA-01012: not logged on',
      });
    }
    const response = this.executeIn(session, run, failure);
    session.executor.noteClientRoundtrip(oracleNetTraffic(request, response));
    return response;
  }

  private describe(database: OracleDatabase, request: Uint8Array, key: string, objectName: string): Uint8Array {
    const session = this.sessions.get(key);
    if (!session) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: ORACLE_ERRORS.ORA_01012 });
    }
    const currentSchema = session.executor.getContext().currentSchema;
    const response = encodeResponse({
      status: OracleNetCallStatus.Ok,
      result: { columns: [], rows: [], isQuery: false, currentSchema, described: describeObject(database, session.executor, currentSchema, objectName) },
    });
    session.executor.noteClientRoundtrip(oracleNetTraffic(request, response));
    return response;
  }

  private directPath(request: Uint8Array, key: string, body: DirectPathRequest): Uint8Array {
    const session = this.sessions.get(key);
    if (!session) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: ORACLE_ERRORS.ORA_01012 });
    }
    let response: Uint8Array;
    try {
      const directPath = session.executor.serveDirectPath(body);
      response = encodeResponse({ status: OracleNetCallStatus.Ok, result: { columns: [], rows: [], isQuery: false, directPath } });
    } catch (error) {
      response = encodeResponse({ status: OracleNetCallStatus.Error, error: errorText(error) });
    }
    session.executor.noteClientRoundtrip(oracleNetTraffic(request, response));
    return response;
  }

  private executeIn(
    session: ServerSession,
    run: (session: ServerSession) => ResultSet,
    failure: (session: ServerSession, error: unknown) => Uint8Array,
  ): Uint8Array {
    try {
      const result = run(session);
      return encodeResponse({
        status: OracleNetCallStatus.Ok,
        result: { ...oracleNetResultOf(result, session.executor.getContext().currentSchema, session.executor.messageLanguage()), ...(session.executor.sqlplusBinds === null ? {} : { binds: wireBindsOf(session.executor.sqlplusBinds) }) },
      });
    } catch (error) {
      return failure(session, error);
    }
  }

  private statementFailure(database: OracleDatabase, session: ServerSession, sql: string, error: unknown): Uint8Array {
    if (errorText(error) === ORACLE_ERRORS.ORA_03113) return encodeResponse({ status: OracleNetCallStatus.Error, error: ORACLE_ERRORS.ORA_03113 });
    const currentSchema = session.executor.getContext().currentSchema;
    const located = locateStatementError(sql, sql.replace(/;\s*$/, ''), error, relationCatalogOf(database, session.executor, currentSchema));
    const printed = printedLinesOfFailure(error);
    const fetched = rowsBeforeFailure(error);
    return encodeResponse({
      status: OracleNetCallStatus.Error,
      error: located.message,
      ...(located.offset !== null ? { position: located.offset } : {}),
      ...(located.parse ? { parse: true } : {}),
      ...(printed.length === 0 ? {} : { printedBefore: printed }),
      ...(fetched === undefined ? {} : { fetchedBefore: oracleNetResultOf(fetched.result, currentSchema, session.executor.messageLanguage()) }),
    });
  }

  private logoff(database: OracleDatabase, key: string): Uint8Array {
    const refused = this.closeSession(database, key);
    if (refused !== null) return encodeResponse({ status: OracleNetCallStatus.Error, error: refused });
    return encodeResponse({ status: OracleNetCallStatus.Ok, result: null });
  }

  connectionClosed(context: OracleNetCallContext): void {
    this.logonKeys.delete(sessionKeyOf(context));
    const database = this.resolveDatabase();
    if (database !== null) this.closeSession(database, sessionKeyOf(context), 'LOGOFF BY CLEANUP');
  }

  private closeSession(database: OracleDatabase, key: string, ending: SessionEnding = 'LOGOFF'): string | null {
    const session = this.sessions.get(key);
    if (!session) return null;
    this.sessions.delete(key);
    try { return database.disconnect(session.sid, ending); } catch { return null; }
  }
}
