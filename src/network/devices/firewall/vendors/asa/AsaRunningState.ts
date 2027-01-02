import { AsaHousekeeping } from './utilities/AsaHousekeeping';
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

export type SshCipherFamily = 'encryption' | 'integrity';
export type SshCipherLevel = 'all' | 'fips' | 'high' | 'low' | 'medium';
const WEAK_ENCRYPTION = ['3des-cbc', 'aes128-cbc', 'aes192-cbc', 'aes256-cbc', 'aes128-ctr', 'aes192-ctr', 'aes256-ctr'];
const WEAK_INTEGRITY = ['hmac-sha1', 'hmac-sha1-96', 'hmac-md5', 'hmac-md5-96', 'hmac-sha2-256'];
const STRONG_INTEGRITY = ['hmac-sha1', 'hmac-sha2-256'];
export const SSH_CIPHER_LEVELS: Readonly<Record<SshCipherFamily, Readonly<Record<SshCipherLevel, readonly string[]>>>> = {
  encryption: {
    all: ['3des-cbc', 'aes128-cbc', 'aes192-cbc', 'aes256-cbc', 'aes128-ctr', 'aes128-gcm@openssh.com', 'chacha20-poly1305@openssh.com', 'aes192-ctr', 'aes256-ctr'],
    fips: ['aes128-cbc', 'aes256-cbc', 'aes128-gcm@openssh.com'], high: ['aes256-cbc', 'aes128-gcm@openssh.com', 'chacha20-poly1305@openssh.com', 'aes256-ctr'], low: WEAK_ENCRYPTION, medium: WEAK_ENCRYPTION,
  },
  integrity: { all: WEAK_INTEGRITY, fips: STRONG_INTEGRITY, high: STRONG_INTEGRITY, low: WEAK_INTEGRITY, medium: WEAK_INTEGRITY },
};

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
  readonly housekeeping = new AsaHousekeeping();
  readonly icmp: AsaIcmpRules;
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
  readonly sshLevels = new Map<SshCipherFamily, SshCipherLevel>();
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

  constructor(now: () => number) { this.icmp = new AsaIcmpRules(now); }

  nameLines(): readonly string[] {
    return [...this.names].map(([name, address]) => ['name', address, name, ...(this.nameDescriptions.has(name) ? ['description', this.nameDescriptions.get(name)] : [])].join(' '));
  }

  addressNamed(word: string): string { return this.names.get(word) ?? word; }
}
