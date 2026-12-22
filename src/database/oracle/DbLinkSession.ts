import type { ResultSet } from '../engine/executor/ResultSet';
import type { Statement } from '../engine/parser/ASTNode';
import type { ConnectTransport, OracleDatabase } from './OracleDatabase';
import type { OracleExecutor } from './OracleExecutor';
import type { OracleNetSession } from '@/network/oracle-net/OracleNetClient';
import type { OsSecurityContext } from './security/types';
import {
  OracleNetCallId, OracleNetCallStatus,
  type OracleNetRequest, type OracleNetResponse,
} from '@/network/oracle-net/wire/OracleNetCall';
import { callOverOracleNet } from '@/network/oracle-net/OracleNetSqlClient';
import { resultSetOf } from './listener/OracleNetResultSet';

export interface DbLinkSession {
  executeSql(sql: string): ResultSet;
  executeStatement(statement: Statement): ResultSet;
  close(): void;
}

export interface DbLinkLogon {
  readonly asSysdba?: boolean;
  readonly transport?: ConnectTransport;
}

export interface DbLinkTarget {
  readonly db: OracleDatabase;
  readonly session?: OracleNetSession;
}

export function openDbLinkSession(
  target: DbLinkTarget,
  username: string,
  password: string,
  osContext: OsSecurityContext,
  logon: DbLinkLogon = {},
): DbLinkSession {
  return target.session
    ? WireDbLinkSession.open(target.session, username, password, osContext, logon)
    : new LocalDbLinkSession(target.db, username, password, osContext, logon);
}

export class LocalDbLinkSession implements DbLinkSession {
  private readonly sid: number;
  private readonly executor: OracleExecutor;

  constructor(
    private readonly remote: OracleDatabase,
    username: string,
    password: string,
    osContext: OsSecurityContext,
    logon: DbLinkLogon = {},
  ) {
    const transport = logon.transport ?? 'tcp';
    const opened = logon.asSysdba
      ? this.remote.connectAsSysdba(osContext, { username, password, transport })
      : this.remote.connect(username, password, osContext, transport);
    this.sid = opened.sid;
    this.executor = opened.executor;
  }

  executeSql(sql: string): ResultSet {
    return this.remote.executeSql(this.executor, sql);
  }

  executeStatement(statement: Statement): ResultSet {
    return this.executor.execute(statement);
  }

  close(): void {
    this.remote.disconnect(this.sid);
  }
}

export class WireDbLinkSession implements DbLinkSession {
  constructor(private readonly session: OracleNetSession) {}

  static open(
    session: OracleNetSession,
    username: string,
    password: string,
    osContext: OsSecurityContext,
    logon: DbLinkLogon = {},
  ): WireDbLinkSession {
    const link = new WireDbLinkSession(session);
    const answer = link.call({
      call: OracleNetCallId.Logon,
      body: {
        username,
        password,
        privilege: logon.asSysdba ? 'SYSDBA' : undefined,
        identity: {
          osUser: osContext.osUser,
          osGroup: osContext.osGroup,
          hostname: osContext.hostname,
          terminal: osContext.terminal,
          program: osContext.program,
        },
      },
    });
    if (answer.status === OracleNetCallStatus.Error) {
      session.close();
      throw new Error(answer.error);
    }
    return link;
  }

  executeSql(sql: string): ResultSet {
    return this.resultOf(this.call({ call: OracleNetCallId.Execute, body: { sql } }));
  }

  executeStatement(statement: Statement): ResultSet {
    return this.resultOf(this.call({
      call: OracleNetCallId.ExecuteStatement,
      body: { statement: statement as unknown },
    }));
  }

  close(): void {
    try { this.call({ call: OracleNetCallId.Logoff, body: {} }); } catch { /* already gone */ }
    this.session.close();
  }

  private call(request: OracleNetRequest): OracleNetResponse {
    return callOverOracleNet(this.session, request);
  }

  private resultOf(answer: OracleNetResponse): ResultSet {
    if (answer.status === OracleNetCallStatus.Error) {
      throw new Error(answer.error);
    }
    if (!answer.result) {
      throw new Error('ORA-03113: end-of-file on communication channel');
    }
    return resultSetOf(answer.result);
  }
}
