import { AsaPasswordPolicy } from './accounts/AsaPasswordPolicy';
import type { DefaultTftpServer } from './files/AsaFileUrl';
import { AsaIcmpRules } from './AsaIcmpRules';
import { AsaBanners } from './AsaBanners';
import type { SmtpServer } from './logging/AsaLoggingSettings';
import type { AsaNatRule } from './nat/AsaNatRules';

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
  readonly track?: number;
}

export interface AsaDnsServerGroup {
  readonly servers: string[];
  domain: string;
  retries: number;
  timeout: number;
}

export const DNS_DEFAULT_RETRIES = 2;
export const DNS_DEFAULT_TIMEOUT = 2;

export const ASA_ACCOUNT_SERVICE_TYPES = ['admin', 'nas-prompt', 'remote-access'] as const;
export type AsaAccountServiceType = typeof ASA_ACCOUNT_SERVICE_TYPES[number];

export interface AsaAccount {
  readonly name: string;
  readonly secret: string | null;
  readonly nopassword: boolean;
  readonly privilege: number;
  readonly serviceType?: AsaAccountServiceType;
  readonly history?: readonly string[];
  readonly changedAt?: number;
}

export interface AsaAaaMethod { readonly group?: string; readonly local: boolean }

export const ASA_CONSOLES = ['serial', 'enable', 'telnet', 'ssh', 'http'] as const;
export type AsaConsole = typeof ASA_CONSOLES[number];

export type AsaCommandForm = 'show' | 'clear' | 'configure';

export interface AsaCommandPrivilege {
  readonly form: AsaCommandForm | null;
  readonly level: number;
  readonly mode: string | null;
  readonly command: string;
}

export const ASA_DEFAULT_PAGE = 24;
export const ASA_DEFAULT_WIDTH = 80;
export const ASA_DEFAULT_DNS_GROUP = 'DefaultDNS';

export class AsaRunningState {
  readonly routeLines: AsaRouteLine[] = [];
  readonly dnsLookupInterfaces = new Set<string>();
  readonly dnsGroups = new Map<string, AsaDnsServerGroup>();
  readonly natRules = new Map<string, AsaNatRule>();
  readonly natInstalledAt = new Map<string, number>();
  mostXlates = 0;
  readonly banners = new AsaBanners();
  readonly icmp = new AsaIcmpRules();
  managementAccess: string | null = null;
  pagerLines = ASA_DEFAULT_PAGE;
  terminalWidth = ASA_DEFAULT_WIDTH;
  savedChecksum?: string;
  promptWords: readonly string[] = [];
  manualRuleCounter = 0;
  readonly managementSources: AsaManagementSource[] = [];
  sshTimeoutMinutes = ASA_SSH_DEFAULT_TIMEOUT_MINUTES;
  sshVersion: 1 | 2 | null = null;
  sshScopy = false;
  sshKeyExchangeGroup: string | null = null;
  sshHostKeyType: 'rsa' | 'ecdsa' | 'eddsa' | null = null;
  sshEncryptionCustom: string[] = [];
  sshIntegrityCustom: string[] = [];
  readonly authentication = new Map<AsaConsole, AsaAaaMethod>();
  readonly accounting = new Map<AsaConsole, string>();
  commandAccounting: { readonly group: string; readonly privilege: number } | null = null;
  commandAuthorization: AsaAaaMethod | null = null;
  execAuthorization: { readonly source: 'LOCAL' | 'authentication-server'; readonly autoEnable: boolean } | null = null;
  maxFailedLogins: number | null = null;
  readonly commandPrivileges: AsaCommandPrivilege[] = [];
  readonly accounts = new Map<string, AsaAccount>();
  readonly passwordPolicy = new AsaPasswordPolicy();
  readonly enablePasswords = new Map<number, string>();
  loginPassword: string | null = null;
  startupConfiguration: string | null = null;
  readonly denyFlow: { 'alert-interval'?: number; 'deny-flow-max'?: number } = {};
  smtpServers: readonly SmtpServer[] = [];
  ftpPassive = true;
  tftpServer?: DefaultTftpServer;
  sshStrictHostKeyCheck = true;
  readonly names = new Map<string, string>();
  readonly nameDescriptions = new Map<string, string>();
  namesShown = true;
  readonly addressMethods = new Map<string, 'manual' | 'CONFIG' | 'DHCP'>();
  readonly forcedSpeeds = new Map<string, number>();
  readonly forcedDuplexes = new Map<string, 'full' | 'half'>();
  readonly staticArps = new Map<string, string>();

  nameLines(): readonly string[] {
    return [...this.names].map(([name, address]) => ['name', address, name, ...(this.nameDescriptions.has(name) ? ['description', this.nameDescriptions.get(name)] : [])].join(' '));
  }

  addressNamed(word: string): string { return this.names.get(word) ?? word; }
}
