import type { ConnectTransport } from '../../../OracleDatabase';
import type { AdministrativeRole, AuthenticationMethod } from '../../OracleSession';
import type { PolicyEnablement } from './UnifiedAuditPolicy';

export type PolicyEnablements = ReadonlyMap<string, readonly PolicyEnablement[]>;

export interface UnifiedAuditSessionInit {
  dbUsername: string | null;
  currentUser: string | null;
  authenticationMethod: AuthenticationMethod;
  administrativeRole: AdministrativeRole | null;
  authenticatedByOperatingSystem: boolean;
  transport: ConnectTransport;
  serverAddress: string;
  clientAddress: string;
  programName: string | null;
  enablements: PolicyEnablements | null;
}

const PRIVILEGE_NAMES: Readonly<Partial<Record<AdministrativeRole, string>>> = { SYSOPER: 'SYSOPR' };

const HIGHEST_SESSION_ID = 0xffffffff;

function authenticationKind(init: UnifiedAuditSessionInit): string {
  if (init.authenticatedByOperatingSystem || init.authenticationMethod === 'EXTERNAL') return 'OS';
  return init.authenticationMethod === 'GLOBAL' ? 'NETWORK' : 'DATABASE';
}

export function bequeathAuthentication(kind: string, serverAddress: string): string {
  return `(TYPE=(${kind}));(CLIENT ADDRESS=((PROTOCOL=beq)(HOST=${serverAddress})));`;
}

export class UnifiedAuditSession {
  readonly sessionId = 1 + Math.floor(Math.random() * (HIGHEST_SESSION_ID - 1));
  readonly dbUsername: string | null;
  readonly currentUser: string | null;
  readonly programName: string | null;
  readonly authenticationType: string;
  readonly enablements: PolicyEnablements | null;
  readonly administrativePrivilege: string | null;
  private lastEntryId = 0;

  constructor(init: UnifiedAuditSessionInit) {
    this.dbUsername = init.dbUsername;
    this.currentUser = init.currentUser;
    this.programName = init.programName;
    this.enablements = init.enablements;
    this.administrativePrivilege = init.administrativeRole === null
      ? null : PRIVILEGE_NAMES[init.administrativeRole] ?? init.administrativeRole;
    this.authenticationType = init.transport === 'tcp'
      ? `(TYPE=(${authenticationKind(init)}));(CLIENT ADDRESS=(${init.clientAddress}));`
      : bequeathAuthentication(authenticationKind(init), init.serverAddress);
  }

  nextEntryId(): number {
    this.lastEntryId += 1;
    return this.lastEntryId;
  }

  privilegesShown(used: readonly string[]): string[] {
    if (this.administrativePrivilege === null) return [...used];
    return [this.administrativePrivilege, ...used.filter(name => name !== this.administrativePrivilege)];
  }
}
