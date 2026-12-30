import type { CallArg } from '../plsql/PlsqlAst';
import { answered, PackageArguments, type PackageCallSite, type PackageOutcome } from '../plsql/PackageArguments';
import { PlsqlException } from '../plsql/PlsqlException';
import { sessionLines } from '../security/SessionTermination';
import { PlsqlCollection, PlsqlRecord } from '../plsql/PlsqlValue';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import type { SqlTraceSettings } from '../session/SqlTrace';
import { acceptedParameters } from './BuiltinPackageCalls';
import { packageFailure, withinPackage } from './packageFailure';

export interface SessionApi {
  run(statement: string): void;
  afterCall(run: () => void): void;
  enabledRoles(): ReadonlySet<string>;
  readonly underDefinerRights: boolean;
  mayAlterSession(): boolean;
  resetPackages(): void;
  trace(settings: SqlTraceSettings | null): void;
  isAlive(sid: number, serial: number): boolean;
  identity(): { readonly processId: number; readonly sid: number; readonly serial: number };
  contextEntries(): readonly { readonly namespace: string; readonly attribute: string; readonly value: string | null }[];
  editionExists(name: string): boolean;
  userExists(name: string): boolean;
}

const PACKAGE = 'DBMS_SESSION';
const MEMBER = /^(?:SYS\.)?DBMS_SESSION\.(\w+)$/;
const SESSION_IDENTIFIER = /^([0-9A-F]{4})([0-9A-F]{4})[0-9A-F]{4}$/i;
const LINES = {
  SET_ROLE: 183, SET_SQL_TRACE: 189, SET_NLS_NAME: 202, SET_NLS: 204, CLOSE_DATABASE_LINK: 210,
  IS_ROLE_ENABLED: 249, CURRENT_IS_ROLE_ENABLED: 261, SESSION_IS_ROLE_ENABLED: 273, IS_SESSION_ALIVE: 284,
  SESSION_TRACE_ENABLE: 343, SESSION_TRACE_DISABLE: 350, SET_EDITION_DEFERRED: 355, SET_CURRENT_SCHEMA_DEFERRED: 422,
};
const ASSERTED_NAME_LINE = 215;
const FREE_ALL_RESOURCES = 1;
const REINITIALIZE = 2;
const PLAN_STATISTICS: Readonly<Record<string, SqlTraceSettings['planStatistics']>> = { FIRST_EXECUTION: 'FIRST EXEC', ALL_EXECUTIONS: 'ALL EXEC', NEVER: 'NEVER' };

const raisedAt = (line: number, message: string): OracleError => packageFailure(message, withinPackage(PACKAGE, line));

function within(line: number, run: () => void): void {
  try {
    run();
  } catch (failure) {
    if (!(failure instanceof OracleError)) throw failure;
    throw raisedAt(line, failure.message.split('\n')[0]);
  }
}

function namedIdentifier(written: string | null): string | null {
  const quoted = /^"([^"]+)"$/.exec(written ?? '');
  if (quoted !== null) return quoted[1];
  return /^[A-Za-z][\w$#]*$/.test(written ?? '') ? written!.toUpperCase() : null;
}

function requiredRoleName(written: string | null, line: number): string {
  const name = namedIdentifier(written);
  if (name === null) throw packageFailure(ORACLE_ERRORS.ORA_44003, withinPackage('DBMS_ASSERT', ASSERTED_NAME_LINE), withinPackage(PACKAGE, line));
  return name;
}

function isAlive(api: SessionApi, identifier: string | null): boolean {
  const parts = SESSION_IDENTIFIER.exec(identifier ?? '');
  if (parts !== null) return api.isAlive(parseInt(parts[1], 16), parseInt(parts[2], 16));
  const { processId, sid, serial } = api.identity();
  const failure = new PlsqlException('USER_DEFINED', oracleErrorCode(ORACLE_ERRORS.ORA_00022), ORACLE_ERRORS.ORA_00022);
  failure.origin = [withinPackage(PACKAGE, LINES.IS_SESSION_ALIVE)];
  failure.trailer = sessionLines({ pid: processId, sid, serial });
  throw failure;
}

function contextList(api: SessionApi): PlsqlCollection {
  const list = new PlsqlCollection('DBMS_SESSION.APPCTXTABTYP', 'assoc');
  const varchar = { name: 'VARCHAR2', args: [] };
  [...api.contextEntries()].reverse().forEach(({ namespace, attribute, value }, index) => {
    const entry = new PlsqlRecord('DBMS_SESSION.APPCTXRECTYP');
    entry.fields.set('NAMESPACE', { type: varchar, value: namespace, constant: false });
    entry.fields.set('ATTRIBUTE', { type: varchar, value: attribute, constant: false });
    entry.fields.set('VALUE', { type: varchar, value, constant: false });
    list.entries.set(index + 1, entry);
  });
  return list;
}

function requireTraceRight(api: SessionApi, line: number): void {
  if (!api.mayAlterSession()) throw raisedAt(line, ORACLE_ERRORS.ORA_01031);
}

export function callDbmsSession(api: SessionApi | undefined, name: string, given: readonly CallArg[], site: PackageCallSite): PackageOutcome {
  const member = MEMBER.exec(name)?.[1];
  if (api === undefined || member === undefined) return { handled: false };
  const argumentsOf = (): PackageArguments => new PackageArguments(acceptedParameters(PACKAGE, member, given, site), given, site);
  switch (member) {
    case 'SET_ROLE': {
      const command = argumentsOf().text('ROLE_CMD') ?? '';
      within(LINES.SET_ROLE, () => api.run(`SET ROLE ${command}`));
      return answered();
    }
    case 'SET_NLS': {
      const args = argumentsOf();
      const parameter = args.text('PARAM') ?? '';
      if (!/^NLS_/i.test(parameter)) throw raisedAt(LINES.SET_NLS_NAME, ORACLE_ERRORS.ORA_06510);
      const value = args.text('VALUE') ?? '';
      if (!/^(?:'(?:[^']|'')*'|[A-Za-z][\w$# ]*)$/.test(value)) throw raisedAt(LINES.SET_NLS, ORACLE_ERRORS.ORA_00922);
      within(LINES.SET_NLS, () => api.run(`ALTER SESSION SET ${parameter} = ${value}`));
      return answered();
    }
    case 'CLOSE_DATABASE_LINK': {
      const link = argumentsOf().text('DBLINK') ?? '';
      within(LINES.CLOSE_DATABASE_LINK, () => api.run(`ALTER SESSION CLOSE DATABASE LINK ${link}`));
      return answered();
    }
    case 'IS_ROLE_ENABLED': case 'SESSION_IS_ROLE_ENABLED': case 'CURRENT_IS_ROLE_ENABLED': {
      const role = requiredRoleName(argumentsOf().text('ROLENAME'), LINES[member]);
      if (role === 'PUBLIC') return answered(true);
      return answered(!(member === 'CURRENT_IS_ROLE_ENABLED' && api.underDefinerRights) && api.enabledRoles().has(role));
    }
    case 'IS_SESSION_ALIVE': return answered(isAlive(api, argumentsOf().text('UNIQUEID')));
    case 'RESET_PACKAGE':
      argumentsOf();
      api.afterCall(() => api.resetPackages());
      return answered();
    case 'MODIFY_PACKAGE_STATE': {
      const flags = argumentsOf().number('ACTION_FLAGS') ?? 0;
      if ((flags & (FREE_ALL_RESOURCES | REINITIALIZE)) !== 0) api.afterCall(() => api.resetPackages());
      return answered();
    }
    case 'SET_SQL_TRACE':
      argumentsOf();
      requireTraceRight(api, LINES.SET_SQL_TRACE);
      return answered();
    case 'SESSION_TRACE_ENABLE': {
      const args = argumentsOf();
      requireTraceRight(api, LINES.SESSION_TRACE_ENABLE);
      const wanted = args.text('PLAN_STAT');
      const planStatistics = wanted === null ? 'FIRST EXEC' : PLAN_STATISTICS[wanted.toUpperCase()];
      if (planStatistics === undefined) throw raisedAt(LINES.SESSION_TRACE_ENABLE, oracleError(ORACLE_ERRORS.ORA_30449, ''));
      api.trace({ waits: args.has('WAITS') ? args.flag('WAITS') : true, binds: args.flag('BINDS'), planStatistics });
      return answered();
    }
    case 'SESSION_TRACE_DISABLE':
      argumentsOf();
      requireTraceRight(api, LINES.SESSION_TRACE_DISABLE);
      api.trace(null);
      return answered();
    case 'LIST_CONTEXT': {
      const args = argumentsOf();
      const list = contextList(api);
      args.assign('LIST', list);
      args.assign('LSIZE', list.count());
      return answered();
    }
    case 'SET_EDITION_DEFERRED': {
      const edition = namedIdentifier(argumentsOf().text('EDITION'));
      if (edition === null) throw raisedAt(LINES.SET_EDITION_DEFERRED, ORACLE_ERRORS.ORA_38804);
      if (!api.editionExists(edition)) throw raisedAt(LINES.SET_EDITION_DEFERRED, ORACLE_ERRORS.ORA_38802);
      return answered();
    }
    case 'SET_CURRENT_SCHEMA_DEFERRED': {
      const schema = namedIdentifier(argumentsOf().text('SCHEMA_NAME'));
      if (schema === null) throw raisedAt(LINES.SET_CURRENT_SCHEMA_DEFERRED, ORACLE_ERRORS.ORA_02421);
      if (!api.userExists(schema)) throw raisedAt(LINES.SET_CURRENT_SCHEMA_DEFERRED, ORACLE_ERRORS.ORA_01435);
      api.afterCall(() => api.run(`ALTER SESSION SET CURRENT_SCHEMA = "${schema}"`));
      return answered();
    }
    default: return { handled: false };
  }
}
