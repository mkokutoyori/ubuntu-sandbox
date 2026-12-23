import type { OracleDatabase, SessionEnding } from '../OracleDatabase';
import type { OracleExecutor } from '../OracleExecutor';
import type { OracleNetCallContext, OracleNetCallHandler } from '@/network/oracle-net/OracleNetService';
import {
  OracleNetCallId, OracleNetCallStatus, decodeRequest, encodeResponse, oracleNetTraffic,
  type OracleNetLogonRequest, type OracleNetShipRedoRequest,
  type OracleNetShipDatafileRequest,
} from '@/network/oracle-net/wire/OracleNetCall';
import type { OsSecurityContext } from '../security/types';
import type { ResultSet } from '../../engine/executor/ResultSet';
import { oracleNetResultOf } from './OracleNetResultSet';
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
  private readonly redoEnCours = new Map<string, string>();
  private readonly datafileInFlight = new Map<string, string>();

  constructor(private readonly resolveDatabase: () => OracleDatabase | null) {}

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
    if (decoded.call === OracleNetCallId.Logon) {
      return this.logon(database, key, decoded.body, context);
    }
    if (decoded.call === OracleNetCallId.Execute) {
      return this.execute(request, key, (session) =>
        database.executeSql(session.executor, decoded.body.sql, decoded.body.cursorText),
        (session, error) => this.statementFailure(database, session, decoded.body.sql, error));
    }
    if (decoded.call === OracleNetCallId.ShipRedo) {
      return this.receiveRedo(database, decoded.body);
    }
    if (decoded.call === OracleNetCallId.ShipDatafile) {
      return this.receiveDatafile(database, decoded.body);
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
      const cle = `${body.fromDbUniqueName}:${body.thread}:${body.sequence}`;
      const deja = body.chunkIndex === 0 ? '' : (this.redoEnCours.get(cle) ?? '');
      const assemble = deja + body.body;
      if (body.chunkIndex + 1 < body.chunkCount) {
        this.redoEnCours.set(cle, assemble);
        return encodeResponse({
          status: OracleNetCallStatus.Ok,
          result: {
            columns: [], rows: [], isQuery: false,
            message: `RFS: chunk ${body.chunkIndex + 1}/${body.chunkCount} received`,
          },
        });
      }
      this.redoEnCours.delete(cle);
      database.instance.receiveShippedRedo(
        body.name, body.thread, body.sequence, body.scn, assemble);
      return encodeResponse({
        status: OracleNetCallStatus.Ok,
        result: {
          columns: [], rows: [], isQuery: false,
          message: `RFS: archived log thread ${body.thread} sequence ${body.sequence} received`,
        },
      });
    } catch (error) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: errorText(error) });
    }
  }

  private receiveDatafile(
    database: OracleDatabase, body: OracleNetShipDatafileRequest,
  ): Uint8Array {
    try {
      const key = `${body.fromDbUniqueName}:${body.path}`;
      const held = body.chunkIndex === 0 ? '' : (this.datafileInFlight.get(key) ?? '');
      const assembled = held + body.body;
      if (body.chunkIndex + 1 < body.chunkCount) {
        this.datafileInFlight.set(key, assembled);
        return encodeResponse({
          status: OracleNetCallStatus.Ok,
          result: {
            columns: [], rows: [], isQuery: false,
            message: `chunk ${body.chunkIndex + 1}/${body.chunkCount} received`,
          },
        });
      }
      this.datafileInFlight.delete(key);
      database.receiveShippedDatafile({
        kind: body.kind === 'CONTROLFILE' ? 'CONTROLFILE' : 'DATAFILE',
        fileNo: body.fileNo,
        path: body.path,
        tablespace: body.tablespace,
        tablespaceType: body.tablespaceType,
        sizeBytes: body.sizeBytes,
        body: assembled,
        fromDbUniqueName: body.fromDbUniqueName,
      });
      return encodeResponse({
        status: OracleNetCallStatus.Ok,
        result: {
          columns: [], rows: [], isQuery: false,
          message: `${body.kind === 'CONTROLFILE' ? 'control file' : `datafile ${body.fileNo}`}`
            + ` received to ${body.path}`,
        },
      });
    } catch (error) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: errorText(error) });
    }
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
      return encodeResponse({
        status: OracleNetCallStatus.Ok,
        result: { columns: [], rows: [], isQuery: false, logon: { previousLogon: session.previousLogon ?? null, versionBanner: database.instance.getVersionBanner() } },
      });
    } catch (error) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: errorText(error) });
    }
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
        result: oracleNetResultOf(result, session.executor.getContext().currentSchema),
      });
    } catch (error) {
      return failure(session, error);
    }
  }

  private statementFailure(database: OracleDatabase, session: ServerSession, sql: string, error: unknown): Uint8Array {
    if (errorText(error) === ORACLE_ERRORS.ORA_03113) return encodeResponse({ status: OracleNetCallStatus.Error, error: ORACLE_ERRORS.ORA_03113 });
    const currentSchema = session.executor.getContext().currentSchema;
    const located = locateStatementError(sql, sql.replace(/;\s*$/, ''), error, relationCatalogOf(database, session.executor, currentSchema));
    return encodeResponse({
      status: OracleNetCallStatus.Error,
      error: located.message,
      ...(located.offset !== null ? { position: located.offset } : {}),
      ...(located.parse ? { parse: true } : {}),
    });
  }

  private logoff(database: OracleDatabase, key: string): Uint8Array {
    const refused = this.closeSession(database, key);
    if (refused !== null) return encodeResponse({ status: OracleNetCallStatus.Error, error: refused });
    return encodeResponse({ status: OracleNetCallStatus.Ok, result: null });
  }

  connectionClosed(context: OracleNetCallContext): void {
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
