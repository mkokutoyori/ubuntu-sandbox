/**
 * OracleSession — first-class domain entity representing a single user
 * session on the database.
 *
 * Every attribute that real Oracle surfaces through
 * `SYS_CONTEXT('USERENV', '…')`, `USERENV('…')`, or `V$SESSION` is held
 * here. The session is the single source of truth: views and built-in
 * functions read from it, and `DBMS_SESSION` / `DBMS_APPLICATION_INFO`
 * mutate it. Properties are grouped by the real-Oracle namespace so
 * code that "talks Oracle" can be written naturally.
 *
 * The class intentionally exposes every property a real DBA can query
 * — even attributes the simulator does not yet animate (proxy_user,
 * enterprise_identity, dblink_info). Defaults mirror Oracle's "not
 * configured" semantics (empty strings, NULL, FALSE) rather than fake
 * data, so monitoring scripts get truthful values.
 */



import { NlsSettings } from '../nls/NlsSettings';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';
import type { OsSecurityContext } from './types';
import {
  oracleZoneLabel, UTC_SPEC, type OracleTimeZoneSpec,
} from '../time/OracleTimeZone';
import { hostNowDate } from '../time/OracleHostClock';
import { USERS_SERVICE } from '../services/DatabaseServiceRegistry';

export type AdministrativeRole = 'SYSDBA' | 'SYSOPER' | 'SYSBACKUP' | 'SYSDG' | 'SYSKM' | 'SYSRAC';

/** USERENV `AUTHENTICATION_METHOD` values understood by real Oracle. */
export type AuthenticationMethod =
  | 'PASSWORD'         // IDENTIFIED BY <pwd>
  | 'EXTERNAL'         // IDENTIFIED EXTERNALLY (OS-authenticated)
  | 'GLOBAL'           // IDENTIFIED GLOBALLY (LDAP / Kerberos)
  | 'SYSDBA'           // CONNECT / AS SYSDBA
  | 'SYSOPER'          // CONNECT / AS SYSOPER
  | 'SYSBACKUP'
  | 'SYSDG'
  | 'SYSKM'
  | 'SYSRAC'
  | 'NONE';

/** Authentication "type" exposed by `USERENV('AUTHENTICATION_TYPE')`. */
export type AuthenticationType =
  | 'DATABASE'
  | 'OS'
  | 'NETWORK'
  | 'PROXY'
  | 'SERVER';

/** `IDENTIFICATION_TYPE` reflects how the schema is provisioned. */
export type IdentificationType =
  | 'LOCAL'
  | 'EXTERNAL'
  | 'GLOBAL SHARED'
  | 'GLOBAL PRIVATE';

export interface OracleSessionInit {
  sid: number;
  serial: number;
  username: string;
  schema?: string;
  osContext: OsSecurityContext;
  authenticationMethod: AuthenticationMethod;
  authenticationType?: AuthenticationType;
  identificationType?: IdentificationType;
  type?: 'USER' | 'BACKGROUND';
  service?: string;
  /** Optional proxy user (set when CONNECT <client>[<proxy>]). */
  proxyUser?: string;
  /** Optional externalised identity (kerberos@REALM / DN / etc.). */
  authenticatedIdentity?: string;
  enterpriseIdentity?: string;
  /** Read from the running OracleInstance — DB / instance identity. */
  instance: {
    instanceId: number;
    instanceName: string;
    dbName: string;
    dbUniqueName: string;
    dbDomain: string;
    serverHost: string;
  };
}

const USERENV_PARAMETERS_WITHOUT_VALUE: ReadonlySet<string> = new Set([
  'AUDITED_CURSORID', 'AUTHENTICATION_DATA', 'CDB_NAME', 'CURRENT_BIND', 'CURRENT_SQL', 'CURRENT_SQL_LENGTH', 
  'DB_SUPPLEMENTAL_LOG_LEVEL', 'DBLINK_INFO', 'ENTRYID', 'GLOBAL_CONTEXT_MEMORY', 'GLOBAL_UID', 'IS_APPLY_SERVER', 'ORACLE_HOME',
  'POLICY_INVOKER', 'PROXY_ENTERPRISE_IDENTITY', 'STATEMENTID', 'UNIFIED_AUDIT_SESSIONID',
]);

export class OracleSession {
  readonly explainedPlans: { statementId: string | null; plan: import('../plan/ExecutionPlan').ExecutionPlan }[] = [];
  // ── Identity ────────────────────────────────────────────────────
  readonly sid: number;
  readonly serial: number;
  readonly type: 'USER' | 'BACKGROUND';
  /** Persistent — does NOT change across SET ROLE / ALTER SESSION. */
  readonly sessionUser: string;
  /** Schema in effect right now (mutated by ALTER SESSION SET CURRENT_SCHEMA). */
  currentSchema: string;
  /** Container the session is in (CDB$ROOT or a PDB), set by
   *  ALTER SESSION SET CONTAINER or a PDB-service connection. */
  containerName: string = 'CDB$ROOT';
  containerId: number = 1;
  /** User whose privileges are in effect — typically `sessionUser`,
   *  differs under definer-rights PL/SQL invocation. */
  currentUser: string;

  /**
   * Roles enabled right now — the set authorization actually consults,
   * as opposed to the set of roles the user has been *granted*, which
   * lives in the catalog and is what the administration views report.
   * Confusing the two is what let `SET ROLE NONE` change nothing.
   *
   * `null` means "not yet resolved": every granted role counts, which
   * is Oracle's own default (`DEFAULT ROLE ALL`) and keeps sessions
   * created before any role handling behaving as they did.
   */
  private enabledRoles: ReadonlySet<string> | null = null;

  /** Replace the enabled set wholesale — `SET ROLE` never adds to it. */
  setEnabledRoles(roles: Iterable<string> | null): void {
    this.enabledRoles = roles === null
      ? null
      : new Set([...roles].map(r => r.toUpperCase()));
  }

  /** `null` when every granted role counts; a set otherwise. */
  getEnabledRoles(): ReadonlySet<string> | null { return this.enabledRoles; }

  // ── Authentication ──────────────────────────────────────────────
  readonly authenticationMethod: AuthenticationMethod;
  readonly authenticationType: AuthenticationType;
  readonly identificationType: IdentificationType;
  readonly authenticatedIdentity: string;
  readonly enterpriseIdentity: string;
  readonly proxyUser: string | null;
  readonly isDba: boolean;

  // ── OS / network ────────────────────────────────────────────────
  readonly osUser: string;
  readonly hostName: string;
  readonly terminal: string;
  readonly program: string;
  readonly ipAddress: string;
  readonly networkProtocol: string;
  /** Source-side hostname (V$SESSION.MACHINE). */
  readonly machine: string;

  // ── Database & instance ─────────────────────────────────────────
  readonly instanceId: number;
  readonly instanceName: string;
  readonly dbName: string;
  readonly dbUniqueName: string;
  readonly dbDomain: string;
  readonly serverHost: string;
  private boundService: string;

  // ── Application info (set via DBMS_APPLICATION_INFO) ────────────
  module: string | null;
  action: string | null;
  clientInfo: string | null;
  clientIdentifier: string | null;

  // ── NLS settings (mutable via ALTER SESSION SET NLS_*) ──────────
  readonly nls = new NlsSettings();
  timeZone: OracleTimeZoneSpec | null;
  get nlsLanguage(): string { return this.nls.get('NLS_LANGUAGE'); }
  set nlsLanguage(value: string) { this.nls.set('NLS_LANGUAGE', value); }
  get nlsTerritory(): string { return this.nls.get('NLS_TERRITORY'); }
  set nlsTerritory(value: string) { this.nls.set('NLS_TERRITORY', value); }
  get nlsCurrency(): string { return this.nls.get('NLS_CURRENCY'); }
  set nlsCurrency(value: string) { this.nls.set('NLS_CURRENCY', value); }
  get nlsCalendar(): string { return this.nls.get('NLS_CALENDAR'); }
  set nlsCalendar(value: string) { this.nls.set('NLS_CALENDAR', value); }
  get nlsDateFormat(): string { return this.nls.get('NLS_DATE_FORMAT'); }
  set nlsDateFormat(value: string) { this.nls.set('NLS_DATE_FORMAT', value); }
  get nlsDateLanguage(): string { return this.nls.get('NLS_DATE_LANGUAGE'); }
  set nlsDateLanguage(value: string) { this.nls.set('NLS_DATE_LANGUAGE', value); }
  get nlsSort(): string { return this.nls.get('NLS_SORT'); }
  set nlsSort(value: string) { this.nls.set('NLS_SORT', value); }
  get nlsTimestampFormat(): string { return this.nls.get('NLS_TIMESTAMP_FORMAT'); }
  set nlsTimestampFormat(value: string) { this.nls.set('NLS_TIMESTAMP_FORMAT', value); }
  get nlsTimestampTzFormat(): string { return this.nls.get('NLS_TIMESTAMP_TZ_FORMAT'); }
  set nlsTimestampTzFormat(value: string) { this.nls.set('NLS_TIMESTAMP_TZ_FORMAT', value); }
  get nlsNumericCharacters(): string { return this.nls.get('NLS_NUMERIC_CHARACTERS'); }
  set nlsNumericCharacters(value: string) { this.nls.set('NLS_NUMERIC_CHARACTERS', value); }

  // ── Background-job metadata ─────────────────────────────────────
  bgJobId: number | null;
  fgJobId: number | null;

  // ── Timing ──────────────────────────────────────────────────────
  readonly logonTime: Date;
  /** Tracked for V$SESSION.LAST_CALL_ET. */
  lastCallAt: Date;

  // ── State (V$SESSION columns the simulator advances) ────────────
  status: 'ACTIVE' | 'INACTIVE' | 'KILLED' | 'SNIPED';
  event: string;
  waitClass: string;
  state: 'WAITING' | 'WAITED SHORT TIME' | 'WAITED KNOWN TIME' | 'WAITED UNKNOWN TIME';
  secondsInWait: number;
  blockingSession: number | null;
  resourceConsumerGroup: string;

  constructor(init: OracleSessionInit) {
    this.sid = init.sid;
    this.serial = init.serial;
    this.type = init.type ?? 'USER';
    this.sessionUser = init.username.toUpperCase();
    this.currentSchema = (init.schema ?? init.username).toUpperCase();
    this.currentUser = this.sessionUser;

    this.authenticationMethod = init.authenticationMethod;
    this.authenticationType = init.authenticationType
      ?? OracleSession.deriveAuthenticationType(init.authenticationMethod);
    this.identificationType = init.identificationType
      ?? OracleSession.deriveIdentificationType(init.authenticationMethod);
    this.authenticatedIdentity = init.authenticatedIdentity ?? this.sessionUser;
    this.enterpriseIdentity = init.enterpriseIdentity ?? '';
    this.proxyUser = init.proxyUser ? init.proxyUser.toUpperCase() : null;
    this.isDba = init.authenticationMethod === 'SYSDBA' || this.sessionUser === 'SYS';

    this.osUser = init.osContext.osUser;
    this.hostName = init.osContext.hostname;
    this.machine = init.osContext.hostname;
    this.terminal = init.osContext.terminal;
    this.program = init.osContext.program;
    this.ipAddress = OracleSession.inferIpAddress(init.osContext.hostname);
    this.networkProtocol = OracleSession.inferNetworkProtocol(init.osContext.program);

    this.instanceId = init.instance.instanceId;
    this.instanceName = init.instance.instanceName;
    this.dbName = init.instance.dbName;
    this.dbUniqueName = init.instance.dbUniqueName;
    this.dbDomain = init.instance.dbDomain;
    this.serverHost = init.instance.serverHost;
    this.boundService = init.service ?? USERS_SERVICE;

    this.module = /^sqlplus@/i.test(init.osContext.program) ? init.osContext.program : null;
    this.action = null;
    this.clientInfo = null;
    this.clientIdentifier = null;

    // NLS defaults align with the AMERICAN_AMERICA territory used by
    // the simulator. Mutating ALTER SESSION SET NLS_* updates these.
    this.timeZone = null;

    this.bgJobId = null;
    this.fgJobId = null;

    this.logonTime = hostNowDate();
    this.lastCallAt = hostNowDate();

    this.status = 'ACTIVE';
    this.event = 'SQL*Net message from client';
    this.waitClass = 'Idle';
    this.state = 'WAITING';
    this.secondsInWait = 0;
    this.blockingSession = null;
    this.resourceConsumerGroup = 'DEFAULT_CONSUMER_GROUP';
  }

  // ── USERENV lookup ─────────────────────────────────────────────
  //
  // The full Oracle reference is consulted (see "SYS_CONTEXT — USERENV
  // Namespace" in the SQL Language Reference). Unknown parameters
  // return `null`, mirroring real Oracle's behaviour.

  userenv(parameter: string): string | number | null {
    switch (parameter.toUpperCase()) {
      // Identity
      case 'SESSION_USER':                   return this.sessionUser;
      case 'CURRENT_USER':                   return this.currentUser;
      case 'CURRENT_SCHEMA':                 return this.currentSchema;
      case 'SESSION_USERID':                 return this.sid;
      case 'CURRENT_USERID':                 return this.sid;
      case 'CURRENT_SCHEMAID':               return this.sid;
      case 'OS_USER':                        return this.osUser;

      // Authentication
      case 'AUTHENTICATION_METHOD':          return this.administratorBequeath() ? 'OS' : this.authenticationMethod;
      case 'AUTHENTICATED_IDENTITY':         return this.administratorBequeath() ? this.osUser : this.authenticatedIdentity;
      case 'IDENTIFICATION_TYPE':            return this.identificationType;
      case 'ENTERPRISE_IDENTITY':            return this.enterpriseIdentity === '' ? null : this.enterpriseIdentity;
      case 'PROXY_USER':                     return this.proxyUser;
      case 'PROXY_USERID':                   return this.proxyUser ? this.sid : null;
      case 'ISDBA':                          return this.isDba ? 'TRUE' : 'FALSE';

      // Session
      case 'SID':
      case 'SESSIONID':                      return this.sid;
      case 'BG_JOB_ID':                      return this.bgJobId;
      case 'FG_JOB_ID':                      return this.fgJobId ?? 0;
      case 'SCHEDULER_JOB':                  return 'N';
      case 'PLATFORM_SLASH':                 return '/';
      case 'DATABASE_ROLE':                  return 'PRIMARY';
      case 'IS_DG_ROLLING_UPGRADE':          return 'FALSE';
      case 'CURRENT_EDITION_NAME':
      case 'SESSION_EDITION_NAME':           return 'ORA$BASE';
      case 'CURRENT_EDITION_ID':
      case 'SESSION_EDITION_ID':             return 134;
      case 'SERVER_HOST':                    return this.serverHost;
      case 'SERVICE_NAME':                   return this.service;

      // Network / host
      case 'HOST':                           return this.hostName;
      case 'TERMINAL':                       return this.terminal;
      case 'IP_ADDRESS':                     return this.ipAddress === '' ? null : this.ipAddress;
      case 'NETWORK_PROTOCOL':               return this.networkProtocol;

      // Database
      case 'DB_NAME':                        return this.dbName;
      case 'DB_UNIQUE_NAME':                 return this.dbUniqueName;
      case 'DB_DOMAIN':                      return this.dbDomain;
      case 'INSTANCE':                       return this.instanceId;
      case 'INSTANCE_NAME':                  return this.instanceName;
      case 'CON_NAME':                       return this.containerName;
      case 'CON_ID':                         return this.containerId;

      // Application info
      case 'CLIENT_PROGRAM_NAME':            return this.program;
      case 'MODULE':                         return this.module;
      case 'ACTION':                         return this.action;
      case 'CLIENT_INFO':                    return this.clientInfo;
      case 'CLIENT_IDENTIFIER':              return this.clientIdentifier;

      // NLS
      case 'LANG':                           return OracleSession.languageAbbreviation(this.nlsLanguage);
      case 'LANGUAGE':                       return `${this.nlsLanguage}_${this.nlsTerritory}.AL32UTF8`;
      case 'NLS_TERRITORY':                  return this.nlsTerritory;
      case 'NLS_CURRENCY':                   return this.nlsCurrency;
      case 'NLS_CALENDAR':                   return this.nlsCalendar;
      case 'NLS_DATE_FORMAT':                return this.nlsDateFormat;
      case 'NLS_DATE_LANGUAGE':              return this.nlsDateLanguage;
      case 'NLS_SORT':                       return this.nlsSort;

      default:
        if (USERENV_PARAMETERS_WITHOUT_VALUE.has(parameter.toUpperCase())) return null;
        throw oracleFailure(ORACLE_ERRORS.ORA_02003);
    }
  }

  private administratorBequeath(): boolean {
    return this.authenticationMethod === 'SYSDBA' || this.authenticationMethod === 'SYSOPER' || this.authenticationMethod === 'SYSBACKUP' || this.authenticationMethod === 'SYSDG' || this.authenticationMethod === 'SYSKM' || this.authenticationMethod === 'SYSRAC';
  }

  // ── Application-info mutators ──────────────────────────────────

  setModule(module: string | null, action: string | null = null): void {
    this.module = module;
    this.action = action;
  }

  setAction(action: string | null): void { this.action = action; }
  setClientInfo(info: string | null): void { this.clientInfo = info; }
  setClientIdentifier(id: string | null): void { this.clientIdentifier = id; }

  // ── User-defined contexts (DBMS_SESSION.SET_CONTEXT) ─────────────

  /** namespace → attribute → value. */
  private contexts = new Map<string, Map<string, string>>();

  setContext(namespace: string, attribute: string, value: string | null): void {
    const ns = namespace.toUpperCase();
    const attr = attribute.toUpperCase();
    let bucket = this.contexts.get(ns);
    if (!bucket) { bucket = new Map(); this.contexts.set(ns, bucket); }
    if (value === null) bucket.delete(attr);
    else bucket.set(attr, value);
  }

  clearContext(namespace: string, attribute?: string): void {
    const ns = namespace.toUpperCase();
    if (!attribute) { this.contexts.delete(ns); return; }
    this.contexts.get(ns)?.delete(attribute.toUpperCase());
  }

  getContextValue(namespace: string, attribute: string): string | null {
    return this.contexts.get(namespace.toUpperCase())?.get(attribute.toUpperCase()) ?? null;
  }

  /** Flattened rows for V$SESSION_CONTEXT. */
  listContextEntries(): Array<{ namespace: string; attribute: string; value: string }> {
    const out: Array<{ namespace: string; attribute: string; value: string }> = [];
    for (const [ns, bucket] of this.contexts) {
      for (const [a, v] of bucket) out.push({ namespace: ns, attribute: a, value: v });
    }
    return out;
  }

  setCurrentSchema(schema: string): void {
    this.currentSchema = schema.toUpperCase();
  }

  get service(): string { return this.boundService; }

  bindService(name: string): void {
    this.boundService = name;
  }

  setContainer(name: string, id: number): void {
    this.containerName = name.toUpperCase();
    this.containerId = id;
  }

  touch(): void { this.lastCallAt = hostNowDate(); }

  // ── Helpers ────────────────────────────────────────────────────

  private static deriveAuthenticationType(m: AuthenticationMethod): AuthenticationType {
    switch (m) {
      case 'EXTERNAL': return 'OS';
      case 'GLOBAL':   return 'NETWORK';
      case 'SYSDBA':
      case 'SYSOPER':
      case 'SYSBACKUP':
      case 'SYSDG':
      case 'SYSKM':
      case 'SYSRAC':   return 'DATABASE';
      case 'NONE':     return 'DATABASE';
      default:         return 'DATABASE';
    }
  }

  private static deriveIdentificationType(m: AuthenticationMethod): IdentificationType {
    switch (m) {
      case 'EXTERNAL': return 'EXTERNAL';
      case 'GLOBAL':   return 'GLOBAL SHARED';
      default:         return 'LOCAL';
    }
  }

  private static inferIpAddress(hostname: string): string {
    // Loopback connections expose 127.0.0.1 in IP_ADDRESS.
    return hostname === 'localhost' || hostname === '127.0.0.1' ? '127.0.0.1' : '';
  }

  private static inferNetworkProtocol(program: string): string {
    // OS-side BEQ for "sqlplus@localhost", TCP otherwise.
    return /@localhost( \(TNS V1-V3\))?$/i.test(program) ? 'beq' : 'tcp';
  }

  private static languageAbbreviation(language: string): string {
    const map: Record<string, string> = {
      AMERICAN: 'US', FRENCH: 'F', GERMAN: 'D', ENGLISH: 'E',
      SPANISH: 'E', ITALIAN: 'I', PORTUGUESE: 'PT', JAPANESE: 'JA',
    };
    return map[language.toUpperCase()] ?? language.slice(0, 2).toUpperCase();
  }
}
