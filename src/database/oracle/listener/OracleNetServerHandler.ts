import type { OracleDatabase } from '../OracleDatabase';
import type { OracleExecutor } from '../OracleExecutor';
import type { OracleNetCallContext, OracleNetCallHandler } from '@/network/oracle-net/OracleNetService';
import {
  OracleNetCallId, OracleNetCallStatus, decodeRequest, encodeResponse,
  type OracleNetLogonRequest, type OracleNetResult, type OracleNetShipRedoRequest,
  type OracleNetShipDatafileRequest,
} from '@/network/oracle-net/wire/OracleNetCall';
import type { OsSecurityContext } from '../security/types';

interface ServerSession {
  readonly sid: number;
  readonly executor: OracleExecutor;
  readonly previousLogon?: string | null;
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
    const key = `${context.peer.remoteIp}:${context.peer.remotePort}`;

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
      return this.execute(database, key, (session) =>
        database.executeSql(session.executor, decoded.body.sql));
    }
    if (decoded.call === OracleNetCallId.ShipRedo) {
      return this.receiveRedo(database, decoded.body);
    }
    if (decoded.call === OracleNetCallId.ShipDatafile) {
      return this.receiveDatafile(database, decoded.body);
    }
    if (decoded.call === OracleNetCallId.ExecuteStatement) {
      return this.execute(database, key, (session) =>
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
    };
    try {
      const session: ServerSession = body.asSysdba
        ? database.connectAsSysdba(osContext, {
            username: body.username || 'SYS', password: body.password, transport: 'tcp',
          })
        : database.connect(body.username, body.password, osContext, 'tcp', body.proxyUser, body.newPassword);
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
    database: OracleDatabase,
    key: string,
    run: (session: ServerSession) => import('../../engine/executor/ResultSet').ResultSet,
  ): Uint8Array {
    const session = this.sessions.get(key);
    if (!session) {
      return encodeResponse({
        status: OracleNetCallStatus.Error,
        error: 'ORA-01012: not logged on',
      });
    }
    try {
      const result = run(session);
      const payload: OracleNetResult = {
        columns: result.columns.map((column) => ({
          name: column.name,
          dataType: typeof column.dataType === 'string'
            ? column.dataType
            : (column.dataType as { name?: string } | undefined)?.name ?? 'VARCHAR2',
        })),
        rows: result.rows.map((row) => [...row] as unknown[]),
        affectedRows: result.affectedRows,
        isQuery: result.isQuery,
        message: result.message,
        report: result.report,
        currentSchema: session.executor.getContext().currentSchema,
      };
      return encodeResponse({ status: OracleNetCallStatus.Ok, result: payload });
    } catch (error) {
      return encodeResponse({ status: OracleNetCallStatus.Error, error: errorText(error) });
    }
  }

  private logoff(database: OracleDatabase, key: string): Uint8Array {
    this.closeSession(database, key);
    return encodeResponse({ status: OracleNetCallStatus.Ok, result: null });
  }

  private closeSession(database: OracleDatabase, key: string): void {
    const session = this.sessions.get(key);
    if (!session) return;
    this.sessions.delete(key);
    try { database.disconnect(session.sid); } catch { /* already gone */ }
  }
}
