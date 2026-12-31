export const AAA_PROTOCOLS = ['radius', 'tacacs+', 'ldap'] as const;
export type AaaProtocol = typeof AAA_PROTOCOLS[number];

export const MOST_GROUPS = 200;
export const MOST_SERVERS = 16;
export const DEFAULT_WAIT_SEC = 10;
export const DEFAULT_MAX_FAILURES = 3;
export const DEFAULT_DEADTIME_MINUTES = 10;
export const RADIUS_AUTHENTICATION_PORT = 1645;
export const RADIUS_ACCOUNTING_PORT = 1646;
export const TACACS_PORT = 49;
export const LDAP_PORT = 389;
export const LDAP_SSL_PORT = 636;
export const LDAP_SERVER_TYPES = ['auto-detect', 'microsoft', 'sun', 'generic', 'openldap', 'novell'] as const;

export class LdapSettings {
  baseDn = '';
  groupBaseDn?: string;
  subtree = false;
  namingAttribute?: string;
  loginDn?: string;
  loginPassword?: string;
  overSsl = false;
  serverType: typeof LDAP_SERVER_TYPES[number] = 'auto-detect';
  attributeMap?: string;

  lines(): string[] {
    return [
      ...(this.baseDn === '' ? [] : [` ldap-base-dn ${this.baseDn}`]), ...(this.groupBaseDn === undefined ? [] : [` ldap-group-base-dn ${this.groupBaseDn}`]), ...(this.subtree ? [' ldap-scope subtree'] : []),
      ...(this.namingAttribute === undefined ? [] : [` ldap-naming-attribute ${this.namingAttribute}`]), ...(this.loginPassword === undefined ? [] : [` ldap-login-password ${this.loginPassword}`]),
      ...(this.loginDn === undefined ? [] : [` ldap-login-dn ${this.loginDn}`]), ...(this.overSsl ? [' ldap-over-ssl enable'] : []), ...(this.serverType === 'auto-detect' ? [] : [` server-type ${this.serverType}`]),
      ...(this.attributeMap === undefined ? [] : [` ldap-attribute-map ${this.attributeMap}`]),
    ];
  }
}

export class LdapAttributeMap {
  readonly names = new Map<string, string>();
  readonly values: { readonly attribute: string; readonly from: string; readonly to: string }[] = [];

  translate(read: ReadonlyMap<string, readonly string[]>): ReadonlyMap<string, string> {
    return new Map([...this.names].flatMap(([attribute, cisco]) => {
      const held = read.get(attribute)?.[0];
      if (held === undefined) return [];
      const mapped = this.values.find((each) => each.attribute.toLowerCase() === attribute.toLowerCase() && each.from === held);
      return [[cisco.toLowerCase(), mapped?.to ?? held] as const];
    }));
  }
}

export interface AaaServerStatistics {
  pending: number;
  roundTrips: number;
  roundTripMs: number;
  authentications: number;
  authorizations: number;
  accountings: number;
  retransmissions: number;
  accepts: number;
  rejects: number;
  challenges: number;
  badAuthenticators: number;
  timeouts: number;
}

export function emptyStatistics(): AaaServerStatistics {
  return {
    pending: 0, roundTrips: 0, roundTripMs: 0, authentications: 0, authorizations: 0, accountings: 0,
    retransmissions: 0, accepts: 0, rejects: 0, challenges: 0, badAuthenticators: 0, timeouts: 0,
  };
}

export class AaaServer {
  key?: string;
  timeoutSec = DEFAULT_WAIT_SEC;
  retrySec = DEFAULT_WAIT_SEC;
  authenticationPort = RADIUS_AUTHENTICATION_PORT;
  accountingPort = RADIUS_ACCOUNTING_PORT;
  serverPort?: number;
  readonly ldap = new LdapSettings();
  requiresMessageAuthenticator = false;
  mschapv2 = true;
  failures = 0;
  failedAt?: number;
  adminInitiated = false;
  lastTransaction?: { readonly succeeded: boolean; readonly at: number };
  statistics = emptyStatistics();

  constructor(readonly nameif: string, readonly host: string) {}

  portFor(protocol: AaaProtocol): number {
    if (protocol === 'radius') return this.authenticationPort;
    return this.serverPort ?? (protocol === 'tacacs+' ? TACACS_PORT : this.ldap.overSsl ? LDAP_SSL_PORT : LDAP_PORT);
  }

  get active(): boolean { return this.failedAt === undefined; }

  fail(at: number, adminInitiated = false): void {
    this.failedAt = at;
    this.adminInitiated = adminInitiated;
  }

  reactivate(adminInitiated = false): void {
    this.failedAt = undefined;
    this.failures = 0;
    this.adminInitiated = adminInitiated;
  }

  lines(protocol: AaaProtocol): string[] {
    return [
      ...(this.timeoutSec === DEFAULT_WAIT_SEC ? [] : [` timeout ${this.timeoutSec}`]),
      ...(this.retrySec === DEFAULT_WAIT_SEC ? [] : [` retry-interval ${this.retrySec}`]),
      ...(this.key === undefined ? [] : [` key ${this.key}`]),
      ...(protocol === 'radius' ? this.radiusLines() : this.serverPort === undefined ? [] : [` server-port ${this.serverPort}`]),
      ...(protocol === 'ldap' ? this.ldap.lines() : []),
    ];
  }

  private radiusLines(): string[] {
    return [
      ...(this.authenticationPort === RADIUS_AUTHENTICATION_PORT ? [] : [` authentication-port ${this.authenticationPort}`]),
      ...(this.accountingPort === RADIUS_ACCOUNTING_PORT ? [] : [` accounting-port ${this.accountingPort}`]),
      ...(this.mschapv2 ? [] : [' no mschapv2-capable']),
      ...(this.requiresMessageAuthenticator ? [' message-authenticator-required'] : []),
    ];
  }
}

export type Reactivation = { readonly mode: 'depletion'; readonly deadtimeMinutes: number } | { readonly mode: 'timed' };

const DEFAULT_REACTIVATION: Reactivation = Object.freeze({ mode: 'depletion', deadtimeMinutes: DEFAULT_DEADTIME_MINUTES });

export class AaaGroup {
  maxFailures = DEFAULT_MAX_FAILURES;
  reactivation: Reactivation = DEFAULT_REACTIVATION;
  simultaneousAccounting = false;
  exhaustedAt?: number;
  readonly servers: AaaServer[] = [];

  constructor(readonly tag: string, readonly protocol: AaaProtocol) {}

  restoreReactivation(): void { this.reactivation = DEFAULT_REACTIVATION; }

  serverAt(host: string): AaaServer | undefined { return this.servers.find((server) => server.host === host); }

  lines(): string[] {
    const { reactivation } = this;
    return [
      `aaa-server ${this.tag} protocol ${this.protocol}`,
      ...(this.simultaneousAccounting ? [' accounting-mode simultaneous'] : []),
      ...(reactivation.mode === 'timed' ? [' reactivation-mode timed']
        : reactivation.deadtimeMinutes === DEFAULT_DEADTIME_MINUTES ? [] : [` reactivation-mode depletion deadtime ${reactivation.deadtimeMinutes}`]),
      ...(this.maxFailures === DEFAULT_MAX_FAILURES ? [] : [` max-failed-attempts ${this.maxFailures}`]),
      ...this.servers.flatMap((server) => [`aaa-server ${this.tag} (${server.nameif}) host ${server.host}`, ...server.lines(this.protocol)]),
    ];
  }
}
