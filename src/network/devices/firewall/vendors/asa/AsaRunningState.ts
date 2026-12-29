export type AsaManagementService = 'ssh' | 'telnet';

export interface AsaManagementSource {
  readonly service: AsaManagementService;
  readonly network: string;
  readonly mask: string;
  readonly iface: string;
}

export const ASA_SSH_DEFAULT_TIMEOUT_MINUTES = 5;

export const ASA_KEY_EXCHANGE_GROUPS: Readonly<Record<string, string>> = {
  'dh-group1-sha1': 'diffie-hellman-group1-sha1',
  'dh-group14-sha1': 'diffie-hellman-group14-sha1',
  'dh-group14-sha256': 'diffie-hellman-group14-sha256',
  'curve25519-sha256': 'curve25519-sha256',
};

export interface AsaRouteLine {
  readonly nameif: string;
  readonly network: string;
  readonly mask: string;
  readonly gateway: string;
  readonly metric: number;
}

export interface AsaDnsServerGroup {
  readonly servers: string[];
  domain: string;
}

export interface AsaAccount {
  readonly name: string;
  readonly secret: string | null;
  readonly privilege: number;
}

export const ASA_DEFAULT_DNS_GROUP = 'DefaultDNS';

export class AsaRunningState {
  readonly routeLines: AsaRouteLine[] = [];
  readonly dnsLookupInterfaces = new Set<string>();
  readonly dnsGroups = new Map<string, AsaDnsServerGroup>();
  readonly objectNatLines = new Map<string, string>();
  readonly manualNatLines = new Map<string, string>();
  readonly loggingHostInterfaces = new Map<string, string>();
  manualRuleCounter = 0;
  readonly managementSources: AsaManagementSource[] = [];
  sshTimeoutMinutes = ASA_SSH_DEFAULT_TIMEOUT_MINUTES;
  sshVersion: 1 | 2 | null = null;
  sshScopy = false;
  sshKeyExchangeGroup: string | null = null;
  sshEncryptionCustom: string[] = [];
  sshIntegrityCustom: string[] = [];
  readonly aaaLines: string[] = [];
  readonly accounts = new Map<string, AsaAccount>();
  enablePassword: string | null = null;
  loginPassword: string | null = null;
  startupConfiguration: string | null = null;
  readonly denyFlow: { 'alert-interval'?: number; 'deny-flow-max'?: number } = {};
  readonly names = new Map<string, string>();

  addressNamed(word: string): string { return this.names.get(word) ?? word; }
}
