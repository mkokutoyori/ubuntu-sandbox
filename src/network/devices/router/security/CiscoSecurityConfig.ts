import { SecretVault, slotOf } from '../../../core/secrets/SecretVault';
import { secretField, type SharedSecret } from '../../../core/secrets/SharedSecret';
import { certificateMatchLine, type AaaUsernameField, type CertificateMatch } from '../pki/PeerCertificatePolicy';
import { renderBannerLines } from '@/network/devices/shells/cisco/ciscoBannerTokens';
import type { EnableSecretAlgorithm } from '../../../equipment/Equipment';
import { ServerLiveness } from '../../../radius/ServerLiveness';
import { DomainStripping } from '../aaa/UsernameRouting';
import { ServerSelector, type LoadBalanceSetting } from '../../../radius/ServerSelector';
import { SshPubkeyChain } from './SshPubkeyChain';
import { IkePubkeyChain } from './IkePubkeyChain';
import { groupedHex } from '../../../ipsec/RsaPublicKeyDer';
import { simulationNowMs } from '@/network/core/SystemClock';

import type { IPAddress } from '../../../core/types';
import { ZoneFirewall } from './ZoneFirewall';
import { certificateMapLines, type CertificateMap } from '../pki/CertificateMap';
import { IosCertificateServer } from '../pki/IosCertificateServer';
import { TcpIntercept, DEFAULT_INTERCEPT_SETTINGS, type TcpInterceptSettings } from './TcpIntercept';
import { CbacFirewall, DEFAULT_INSPECT_SETTINGS, type InspectRule, type InspectSettings } from './CbacFirewall';
import { renderPasswordField, renderSecretField } from '../../shells/cisco/ciscoPasswordRender';
import { type TimeRange, timeRangeBodyLines } from './timeRange';
import { type PolicyMapAction, policyMapActionLine } from './policyMapActions';
import { KerberosConfig } from './KerberosConfig';

export type AaaMethodList = 'default' | string;
export type AaaServiceKind = 'login' | 'enable' | 'ppp' | 'exec' | 'commands' | 'network';
export type AaaPhase = 'authentication' | 'authorization' | 'accounting';

export interface AaaMethodEntry {
  phase: AaaPhase;
  service: AaaServiceKind;
  listName: AaaMethodList;
  privilegeLevel?: number;
  recordType?: 'start-stop' | 'stop-only' | 'wait-start' | 'none';
  methods: string[];
}

export interface TacacsServerStats {
  upSinceMs: number;
  socketOpens: number;
  socketCloses: number;
  socketAborts: number;
  socketErrors: number;
  authRequests: number;
  authAccepts: number;
  authRejects: number;
}

export const RADIUS_LEGACY_AUTH_PORT = 1645;
export const RADIUS_LEGACY_ACCT_PORT = 1646;
export const TACACS_DEFAULT_PORT = 49;

export interface RadiusGlobalDefaults {
  sourceInterface?: string;
  key?: SharedSecret;
  timeoutSec?: number;
  retransmit?: number;
  authPort?: number;
  acctPort?: number;
  deadtimeMinutes?: number;
  deadCriteriaTimeSec?: number;
  deadCriteriaTries?: number;
  directedRequest?: { restricted: boolean };
  retryReorder?: boolean;
  optionalPasswords?: boolean;
  transactionMaxTries?: number;
  loadBalance?: LoadBalanceSetting;
}

export interface TacacsGlobalDefaults {
  key?: SharedSecret;
  timeoutSec?: number;
  port?: number;
  directedRequest?: { restricted: boolean; noTruncate: boolean };
}

export interface RadiusServer {
  name: string;
  address?: string;
  authPort?: number;
  acctPort?: number;
  key?: SharedSecret;
  retransmit?: number;
  timeoutSec?: number;
  /** Voir `TacacsServer.legacySpelling` : `radius-server host <ip>` alimente ce magasin-ci. */
  legacySpelling?: boolean;
  configuredAtMs: number;
  serverId: number;
}

export interface TacacsServer {
  name: string;
  address?: string;
  key?: SharedSecret;
  port?: number;
  timeoutSec?: number;
  singleConnection: boolean;
  stats: TacacsServerStats;
  /**
   * Déclaré par la forme héritée `tacacs-server host <ip> [key K]`.
   *
   * C'est un drapeau de RENDU, pas un second magasin : le serveur est le
   * même objet que celui de `tacacs server <nom>`, donc il authentifie
   * et `show tacacs` le voit. Seule l'orthographe rendue change, parce
   * qu'une configuration doit reproduire ce qui a été tapé — elle est
   * rejouée à l'import d'une topologie.
   *
   * Avant, la forme héritée allait dans un tableau `legacyHosts` que
   * SEUL le rendu de la configuration lisait : la machine décrivait donc
   * un serveur qu'elle n'avait pas, `show tacacs` répondait « No TACACS+
   * servers configured » et l'authentification ne trouvait rien.
   */
  legacySpelling?: boolean;
}

export function radiusAuthPort(
  server: RadiusServer, defaults: RadiusGlobalDefaults,
): number {
  return server.authPort ?? defaults.authPort ?? RADIUS_LEGACY_AUTH_PORT;
}

export function radiusAcctPort(
  server: RadiusServer, defaults: RadiusGlobalDefaults,
): number {
  return server.acctPort ?? defaults.acctPort ?? RADIUS_LEGACY_ACCT_PORT;
}

export function tacacsServerPort(
  server: TacacsServer, defaults: TacacsGlobalDefaults,
): number {
  return server.port ?? defaults.port ?? TACACS_DEFAULT_PORT;
}

export function newTacacsServerStats(): TacacsServerStats {
  return {
    upSinceMs: simulationNowMs(),
    socketOpens: 0, socketCloses: 0, socketAborts: 0, socketErrors: 0,
    authRequests: 0, authAccepts: 0, authRejects: 0,
  };
}

export interface AaaServerGroup {
  name: string;
  kind: 'radius' | 'tacacs+';
  members: string[];
}

export interface AaaLegacyServerHost {
  kind: 'radius' | 'tacacs';
  host: string;
  key?: SharedSecret;
  authPort?: number;
  acctPort?: number;
  port?: number;
}

export const DEFAULT_SSH_AUTHENTICATION: readonly string[] = ['publickey', 'keyboard', 'password'];
export const DEFAULT_SSH_PUBLICKEY_ALGORITHMS: readonly string[] = ['x509v3-ssh-rsa', 'ssh-rsa'];

export const SSH_DEFAULTS = Object.freeze({
  version: 1, timeoutSec: 120, authRetries: 3, dhMinBits: 1024, loggingEvents: false, maxStartups: 128, strictHostKeyCheck: false,
  macAlgorithms: [] as string[], encryptionAlgorithms: [] as string[],
  kexAlgorithms: [] as string[], hostKeyAlgorithms: [] as string[],
  clientEncryptionAlgorithms: [] as string[], clientMacAlgorithms: [] as string[], scpServerEnabled: false,
  authenticationMethods: [] as string[], publickeyAlgorithms: [] as string[],
});

export interface SshConfig {
  version: number;
  timeoutSec: number;
  authRetries: number;
  sourceInterface?: string;
  dhMinBits: number;
  loggingEvents: boolean;
  maxStartups: number;
  strictHostKeyCheck: boolean;
  rekeyTimeMinutes?: number;
  rekeyVolumeKb?: number;
  macAlgorithms: string[];
  encryptionAlgorithms: string[];
  kexAlgorithms: string[];
  hostKeyAlgorithms: string[];
  clientEncryptionAlgorithms: string[];
  clientMacAlgorithms: string[];
  scpServerEnabled: boolean;
  rsaKeypairName?: string;
  authenticationMethods: string[];
  publickeyAlgorithms: string[];
}

export interface LoginControl {
  blockFor?: { seconds: number; attempts: number; withinSeconds: number };
  quietModeAcl?: string;
  delay?: number;
  onFailureLog?: boolean;
  onSuccessLog?: boolean;
}

export type RsaKeyUsage = 'general' | 'signature' | 'encryption';

export interface CryptoRsaKey {
  label: string;
  modulus: number;
  usage: RsaKeyUsage;
  generatedAtMs: number;
  exportable?: boolean;
  origin?: string;
  material?: string;
}

export interface PasswordPolicy {
  minLength?: number;
  encrypted: boolean;
}

export interface ClassMap {
  name: string;
  matchAll: boolean;
  kind: 'qos' | 'inspect';
  matches: ClassMapMatch[];
}

export interface ClassMapMatch {
  kind: 'access-group-name' | 'access-group-num' | 'protocol' | 'any';
  value?: string;
}

export interface PolicyMap {
  name: string;
  kind: 'qos' | 'inspect';
  classes: PolicyMapClass[];
}

export interface PolicyMapClass {
  className: string;
  kind: 'class-default' | 'named' | 'inspect';
  actions: PolicyMapAction[];
}

export type { PolicyMapAction, PolicyMapActionKind } from './policyMapActions';

export interface ControlPlane {
  servicePolicyInput?: string;
  servicePolicyOutput?: string;
}

export interface Zone {
  name: string;
  description?: string;
}

export interface ZonePair {
  name: string;
  source: string;
  destination: string;
  servicePolicy?: string;
}

export interface InterfaceUrpf {
  mode: 'strict' | 'loose' | null;
  allowDefault?: boolean;
  allowSelfPing?: boolean;
  acl?: string;
}

export interface InterfaceSecurityFlags {
  noUnreachables: boolean;
  noRedirects: boolean;
  noProxyArp: boolean;
  maskReply: boolean;
  zoneMember?: string;
  inspectIn?: string;
  inspectOut?: string;
  ipv6TrafficFilter?: { name: string; direction: 'in' | 'out' };
  urpf?: InterfaceUrpf;
  urpfStats?: { drops: number; suppressed: number };
}

export type {
  TimeRange, TimeRangeAbsolute, TimeRangePeriodic, TimeRangeStamp,
} from './timeRange';
export { isTimeRangeActive } from './timeRange';

export interface PkiTrustpool {
  certificates: import('../../../pki/X509Certificate').X509Certificate[];
  cabundleUrl?: string;
  chainValidation: boolean;
}

export interface PkiTrustpoint {
  name: string;
  enrollmentUrl?: string;
  subjectName?: string;
  revocationCheck?: 'crl' | 'none' | 'ocsp' | 'crl-or-ocsp' | 'crl-then-ocsp';
  rsaKeypair?: string;
  fingerprint?: string;
  fqdn?: string;
  ipAddress?: 'none' | IPAddress | string;
  serialNumber?: 'none' | 'included';
  ecKeypair?: string;
  certificateMatches?: CertificateMatch[];
  authorizationList?: string;
  authorizationUsername?: AaaUsernameField;
  password?: string;
  autoEnroll?: { percent?: number; regenerate?: boolean };
  /**
   * Le mode d'inscription, ECRIT COMME IOS L'ECRIT.
   *
   * Il etait canonicalise en `self-signed` alors qu'IOS ecrit
   * `enrollment selfsigned` en un mot dans sa configuration — verifie
   * sur des `show running-config` reels, ou le POINT DE CONFIANCE
   * s'appelle `TP-self-signed-<n>` avec des traits d'union tandis que le
   * mot-cle n'en porte aucun. Les deux orthographes restent acceptees a
   * la saisie ; c'est le RENDU qui doit etre celui de la machine, la
   * configuration etant rejouee a l'import d'une topologie.
   */
  source?: 'selfsigned' | 'terminal';
  /** `enrollment profile <nom>` — le NOM, que `scep` ne disait pas. */
  enrollmentProfile?: string;
  /** Set by 'crypto pki authenticate': the CA's root cert, this trustpoint's trust anchor. */
  caCert?: import('../../../pki/X509Certificate').X509Certificate;
  /** Set by 'crypto pki enroll': this router's own CA-issued cert + private key. */
  localCert?: import('../../../pki/X509Certificate').X509Certificate;
  localKey?: import('../../../pki/PkiKeyPair').PkiPrivateKey;
  keyExportable?: boolean;
  /** The revocation list fetched from the CA by `crypto pki crl request` or at enrollment. */
  crl?: import('../../../pki/CertificateRevocationList').CertificateRevocationList;
  crlOrigin?: string;
}

export interface ParameterMapInspect {
  name: string;
  auditTrail?: boolean;
  alert?: boolean;
  maxIncompleteLow?: number;
  maxIncompleteHigh?: number;
  tcpIdleTimeSec?: number;
  udpIdleTimeSec?: number;
  dnsTimeoutSec?: number;
  oneMinuteLow?: number;
  oneMinuteHigh?: number;
}

/**
 * Une vue CLI (RBAC d'IOS), telle que `parser view <nom>` la declare.
 *
 * Une vue n'est PAS un niveau de privilege : les niveaux ajoutent des
 * commandes au socle du niveau 1, une vue REMPLACE l'arbre visible par
 * ce qu'elle inclut, et rien d'autre. C'est ce qui la rend utilisable
 * pour un role — on decrit ce que le role a le droit de faire, pas ce
 * qu'on lui ajoute par-dessus un socle qu'on n'a pas choisi.
 */
/**
 * Ce qu'une vue autorise dans UN mode d'analyseur.
 *
 * `include` et `include-exclusive` entrent tous deux la commande dans la
 * vue ; ce qui les distingue est ce qu'ils permettent AILLEURS —
 * `include-exclusive` interdit a toute autre vue de revendiquer la meme
 * commande. Les confondre laissait deux vues la reclamer, ce qu'IOS
 * refuse, et le mot-cle produisait donc autre chose que ce qu'il
 * promet.
 *
 * `all` etend l'entree a ce qui COMPLETE la commande, comme le mot-cle
 * homonyme des regles de niveau.
 */
export interface ParserViewCommand {
  readonly command: string;
  readonly all: boolean;
  readonly exclusive: boolean;
}

export interface ParserViewMode {
  include: ParserViewCommand[];
  exclude: ParserViewCommand[];
}

/**
 * Une vue CLI (RBAC d'IOS), telle que `parser view <nom>` la declare.
 *
 * Une vue n'est PAS un niveau de privilege : les niveaux ajoutent des
 * commandes au socle du niveau 1, une vue REMPLACE l'arbre visible par
 * ce qu'elle inclut, et rien d'autre. C'est ce qui la rend utilisable
 * pour un role — on decrit ce que le role a le droit de faire, pas ce
 * qu'on lui ajoute par-dessus un socle qu'on n'a pas choisi.
 *
 * Les commandes sont rangees PAR MODE d'analyseur : une vue qui ne
 * gouvernerait que l'exec ne pourrait decrire aucun role qui configure
 * quoi que ce soit, ce qui est la moitie de l'interet du mecanisme.
 */
export interface ParserView {
  readonly name: string;
  /** `secret …` sous la vue — ce que `enable view <nom>` demande. */
  secret?: string;
  secretAlgo?: EnableSecretAlgorithm;
  /** Les commandes autorisees, par mode d'analyseur. */
  modes: Map<string, ParserViewMode>;
  /**
   * `parser view <nom> superview` — une vue COMPOSEE ne porte aucune
   * commande a elle : elle reunit celles des vues qu'on lui ajoute par
   * `view <nom>`. C'est ainsi qu'IOS decrit un role recoupant plusieurs
   * metiers sans dupliquer leurs listes.
   */
  superview?: boolean;
  /** Les vues membres, dans l'ordre d'ajout. */
  members?: string[];
}

/** Le jeu de commandes d'un mode, cree a la demande. */
export function parserViewMode(v: ParserView, mode: string): ParserViewMode {
  let m = v.modes.get(mode);
  if (!m) { m = { include: [], exclude: [] }; v.modes.set(mode, m); }
  return m;
}

/**
 * Le secret d'une vue, rendu comme IOS le rend : hache, jamais en clair.
 * On passe par le rendu PARTAGE des secrets Cisco plutot que d'en ecrire
 * un second — deux facons de hacher un mot de passe sur une meme machine
 * finiraient par ne pas donner le meme resultat pour la meme saisie.
 */
function renderViewSecret(v: ParserView): string {
  return renderSecretField(v.secret ?? '', v.secretAlgo ?? 'md5', `view:${v.name}`);
}

export interface AaaAccountingOptions {
  updateEnabled: boolean;
  updateNewinfo: boolean;
  updatePeriodicMinutes: number | null;
  jitterMaxSec: number;
  suppressNullUsername: boolean;
  sendStopAlways: boolean;
  sendStopOnAuthFailure: boolean;
  sendStopOnSuccessRemote: boolean;
}

export const DEFAULT_ACCOUNTING_JITTER_SEC = 300;

export interface RadiusAttributeSettings {
  nasIpAddress: string | null;
  serviceTypeInLoginRequest: boolean;
  serviceTypeMandatory: boolean;
  serviceTypeSupportMultiple: boolean;
  nasIdentifier: { format: string | null } | null;
  eventTimestampInAccounting: boolean;
}

export class CiscoSecurityConfig {
  aaaNewModel = false;
  /**
   * Les vues declarees. Vide = aucune vue, et le dispatch n'en sait rien :
   * la porte ne se ferme que lorsqu'une session EST dans une vue.
   */
  parserViews: Map<string, ParserView> = new Map();
  aaaSessionId?: string;
  /** `aaa local authentication attempts max-fail <n>` — per-account lockout threshold. */
  localAuthMaxFailAttempts?: number;
  loginAttempts?: number;
  suppressNullUsername = false;
  aaaMaxSessions?: number;
  readonly kerberos = new KerberosConfig();
  effectiveLoginAttempts(): number | undefined { return this.aaaNewModel ? this.loginAttempts : undefined; }
  aaaLoginBanner?: string;
  aaaFailMessage?: string;
  aaaUsernamePrompt?: string;
  aaaPasswordPrompt?: string;
  aaaMethods: AaaMethodEntry[] = [];
  radiusAttributes: RadiusAttributeSettings = {
    nasIpAddress: null, serviceTypeInLoginRequest: false, serviceTypeMandatory: false,
    serviceTypeSupportMultiple: false, nasIdentifier: null, eventTimestampInAccounting: false,
  };
  accounting: AaaAccountingOptions = {
    updateEnabled: false, updateNewinfo: false, updatePeriodicMinutes: null,
    jitterMaxSec: DEFAULT_ACCOUNTING_JITTER_SEC, suppressNullUsername: false,
    sendStopAlways: false, sendStopOnAuthFailure: false, sendStopOnSuccessRemote: false,
  };
  radiusServers: Map<string, RadiusServer> = new Map();
  tacacsServers: Map<string, TacacsServer> = new Map();
  aaaGroups: Map<string, AaaServerGroup> = new Map();
  readonly secrets = this.createSecretVault();
  private lastServerId = 0;

  private createSecretVault(): SecretVault {
    const vault = new SecretVault(() => this.servicePasswordEncryption);
    vault.register('aaa', () => [
      slotOf('radius-server', this.radiusDefaults, 'key', true), slotOf('tacacs-server', this.tacacsDefaults, 'key', true),
      ...[...this.radiusServers.values(), ...this.tacacsServers.values()].map((server) => slotOf(server.name, server, 'key', true)),
    ]);
    return vault;
  }

  serverSecret(server: { readonly key?: SharedSecret }, defaults: { readonly key?: SharedSecret }): string {
    return this.secrets.open(server.key ?? defaults.key);
  }

  allocateServerId(): number {
    this.lastServerId += 1;
    return this.lastServerId;
  }
  legacyHosts: AaaLegacyServerHost[] = [];
  radiusDefaults: RadiusGlobalDefaults = {};
  readonly radiusLiveness = new ServerLiveness();
  readonly radiusStripping = new DomainStripping();
  readonly radiusSelector = new ServerSelector();
  readonly tacacsStripping = new DomainStripping();
  tacacsDefaults: TacacsGlobalDefaults = {};

  ssh: SshConfig = { ...SSH_DEFAULTS };
  sshPubkeys = new SshPubkeyChain();
  readonly ikePubkeys = new IkePubkeyChain();

  sshServerLimits(): {
    maxAuthTries: number; loginGraceTime: number;
    maxStartups: { start: number; rate: number; full: number };
    passwordAuthentication: boolean; pubkeyAuthentication: boolean; kbdInteractiveAuthentication: boolean;
    authMethodOrder: ('publickey' | 'keyboard' | 'password')[];
  } {
    const order = (this.ssh.authenticationMethods.length > 0 ? this.ssh.authenticationMethods : DEFAULT_SSH_AUTHENTICATION) as ('publickey' | 'keyboard' | 'password')[];
    const keyAlgorithms = this.ssh.publickeyAlgorithms.length > 0 ? this.ssh.publickeyAlgorithms : DEFAULT_SSH_PUBLICKEY_ALGORITHMS;
    return {
      passwordAuthentication: order.includes('password'),
      pubkeyAuthentication: order.includes('publickey') && keyAlgorithms.includes('ssh-rsa'),
      kbdInteractiveAuthentication: order.includes('keyboard'),
      authMethodOrder: order,
      maxAuthTries: Math.min(this.ssh.authRetries, this.effectiveLoginAttempts() ?? this.ssh.authRetries),
      loginGraceTime: this.ssh.timeoutSec,
      maxStartups: { start: this.ssh.maxStartups, rate: 100, full: this.ssh.maxStartups },
    };
  }
  cryptoKeys: CryptoRsaKey[] = [];

  rsaKeyFor(purpose: Exclude<RsaKeyUsage, 'general'>, label?: string): CryptoRsaKey | undefined {
    return this.cryptoKeys.find((key) => (label === undefined || key.label === label) && (key.usage === 'general' || key.usage === purpose));
  }

  sshKeyPair(): CryptoRsaKey | undefined {
    return this.rsaKeyFor('signature', this.ssh.rsaKeypairName);
  }

  private readonly rsaGenerations = new Map<string, number>();

  nextRsaOrigin(hostname: string, label: string, isDefaultLabel: boolean): string {
    const generation = this.rsaGenerations.get(label) ?? 0;
    this.rsaGenerations.set(label, generation + 1);
    const named = isDefaultLabel ? hostname : `${hostname}.${label}`;
    return generation === 0 ? named : `${named}#${generation}`;
  }
  ecKeys: import('../pki/EcKeyPairs').CryptoEcKey[] = [];
  certificateMaps: CertificateMap[] = [];
  enableSecret?: string;
  servicePasswordEncryption = false;
  passwords: PasswordPolicy = { encrypted: false };
  login: LoginControl = {};
  ipCef = true;
  ipCefDistributed = false;
  ipSourceRoute = true;
  ipBootpServer = true;
  ipGratuitousArps = true;
  ipFinger = false;
  ipv6Cef = false;
  ipMulticastRouting = false;
  ipClassless = true;
  ipSubnetZero = true;

  classMaps: Map<string, ClassMap> = new Map();
  policyMaps: Map<string, PolicyMap> = new Map();
  controlPlane: ControlPlane = {};

  zones: Map<string, Zone> = new Map();
  zonePairs: Map<string, ZonePair> = new Map();
  readonly zoneFirewall: ZoneFirewall = new ZoneFirewall(() => ({
    zones: this.zones,
    zonePairs: this.zonePairs,
    classMaps: this.classMaps,
    policyMaps: this.policyMaps,
    zoneOfInterface: (iface) => this.interfaceFlags.get(iface)?.zoneMember,
  }));

  interfaceFlags: Map<string, InterfaceSecurityFlags> = new Map();

  tcpInterceptSettings: TcpInterceptSettings = { ...DEFAULT_INTERCEPT_SETTINGS };
  readonly tcpIntercept: TcpIntercept = new TcpIntercept(() => ({ settings: this.tcpInterceptSettings }));

  inspectRules: Map<string, InspectRule> = new Map();
  inspectSettings: InspectSettings = { ...DEFAULT_INSPECT_SETTINGS };
  readonly cbac: CbacFirewall = new CbacFirewall(() => ({
    rules: this.inspectRules,
    settings: this.inspectSettings,
    inspectRuleOf: (iface, direction) => {
      const flags = this.interfaceFlags.get(iface);
      return direction === 'in' ? flags?.inspectIn : flags?.inspectOut;
    },
    inspectedInterfaces: () => [...this.interfaceFlags.values()].filter((f) => f.inspectIn || f.inspectOut).length,
  }));

  timeRanges: Map<string, TimeRange> = new Map();
  parameterMapsInspect: Map<string, ParameterMapInspect> = new Map();
  pkiTrustpoints: Map<string, PkiTrustpoint> = new Map();
  pkiServers: Map<string, IosCertificateServer> = new Map();
  trustpool: PkiTrustpool = { certificates: [], chainValidation: false };

  trustAnchorsFor(trustpoint: PkiTrustpoint): import('../../../pki/X509Certificate').X509Certificate[] {
    const pool = this.trustpool.chainValidation
      ? this.trustpool.certificates.filter((certificate) => certificate.subject === certificate.issuer)
      : this.trustpool.certificates;
    return [...(trustpoint.caCert ? [trustpoint.caCert] : []), ...pool];
  }

  ensurePkiServer(name: string): IosCertificateServer {
    let server = this.pkiServers.get(name);
    if (!server) {
      server = new IosCertificateServer(name, { now: simulationNowMs });
      this.pkiServers.set(name, server);
    }
    return server;
  }

  ensurePkiTrustpoint(name: string): PkiTrustpoint {
    let tp = this.pkiTrustpoints.get(name);
    if (!tp) {
      tp = { name };
      this.pkiTrustpoints.set(name, tp);
    }
    return tp;
  }

  ensureParameterMapInspect(name: string): ParameterMapInspect {
    let pm = this.parameterMapsInspect.get(name);
    if (!pm) {
      pm = { name };
      this.parameterMapsInspect.set(name, pm);
    }
    return pm;
  }

  ifaceFlags(ifName: string): InterfaceSecurityFlags {
    let f = this.interfaceFlags.get(ifName);
    if (!f) {
      f = {
        noUnreachables: false, noRedirects: false, noProxyArp: false,
        maskReply: false,
      };
      this.interfaceFlags.set(ifName, f);
    }
    return f;
  }

  ensureClassMap(name: string, kind: 'qos' | 'inspect', matchAll: boolean): ClassMap {
    let cm = this.classMaps.get(name);
    if (!cm) {
      cm = { name, matchAll, kind, matches: [] };
      this.classMaps.set(name, cm);
    }
    return cm;
  }

  ensurePolicyMap(name: string, kind: 'qos' | 'inspect'): PolicyMap {
    let pm = this.policyMaps.get(name);
    if (!pm) {
      pm = { name, kind, classes: [] };
      this.policyMaps.set(name, pm);
    }
    return pm;
  }

  removeClassMap(name: string): void {
    this.classMaps.delete(name);
    for (const pm of this.policyMaps.values()) {
      const reste = pm.classes.filter((c) => c.className !== name);
      if (reste.length !== pm.classes.length) pm.classes = reste;
    }
  }

  removePolicyMap(name: string): void {
    this.policyMaps.delete(name);
  }

  ensureTimeRange(name: string): TimeRange {
    let tr = this.timeRanges.get(name);
    if (!tr) {
      tr = { name, periodic: [] };
      this.timeRanges.set(name, tr);
    }
    return tr;
  }

  getTimeRange(name: string): TimeRange | undefined {
    return this.timeRanges.get(name);
  }

  listTimeRanges(): TimeRange[] {
    return [...this.timeRanges.values()];
  }

  removeTimeRange(name: string): boolean {
    return this.timeRanges.delete(name);
  }

  /**
   * Les vues, rendues SEULES et AVANT tout le reste.
   *
   * `username X view NOC` refuse une vue qui n'existe pas — c'est la
   * bonne regle, elle empeche d'attacher un role jamais decrit — mais
   * les lignes `username` sont rendues bien avant ce bloc-ci. La
   * configuration produite par la machine etait donc INREJOUABLE :
   * a l'import d'une topologie le compte perdait sa vue, en silence.
   * Le commentaire qui vivait ici affirmait deja que « les vues viennent
   * en tete » — c'etait vrai DANS ce bloc, et faux dans la configuration
   * entiere.
   *
   * Les vues MEMBRES precedent les composees, pour la meme raison : une
   * superview relue ne peut ajouter que des vues qui existent deja.
   */
  parserViewLines(): string[] {
    const lines: string[] = [];
    const vues = [...this.parserViews.values()]
      .sort((a, b) => Number(a.superview ?? false) - Number(b.superview ?? false));
    for (const v of vues) {
      lines.push(`parser view ${v.name}${v.superview ? ' superview' : ''}`);
      if (v.secret !== undefined) {
        lines.push(` secret ${renderViewSecret(v)}`);
      }
      for (const m of v.members ?? []) lines.push(` view ${m}`);
      for (const [mode, jeu] of v.modes) {
        for (const c of jeu.include) {
          lines.push(` commands ${mode} ${c.exclusive ? 'include-exclusive' : 'include'}`
            + `${c.all ? ' all' : ''} ${c.command}`);
        }
        for (const c of jeu.exclude) {
          lines.push(` commands ${mode} exclude${c.all ? ' all' : ''} ${c.command}`);
        }
      }
      // Le bloc se TERMINE lui-meme. Sans cette ligne, la configuration
      // rendue laisse la session dans `config-view` : tout ce qui suit —
      // les comptes, les interfaces — serait rejoue depuis ce sous-mode
      // a l'import d'une topologie. C'est aussi ce qui permet de
      // confiner le sous-mode : un sous-mode dont on ne sort jamais ne
      // peut pas etre restreint sans rendre la machine irrelisable.
      lines.push(' exit');
      lines.push('!');
    }
    return lines;
  }

  loginMessages(): { banner: string | null; failMessage: string | null; usernamePrompt: string; passwordPrompt: string } {
    const list = this.aaaMethods.find((m) =>
      m.phase === 'authentication' && (m.service as string) === 'login' && m.listName === 'default');
    const tacacsFirst = list?.methods[0]?.toLowerCase() === 'group' && list.methods[1]?.toLowerCase() === 'tacacs+';
    return {
      banner: tacacsFirst ? null : this.aaaLoginBanner ?? null,
      failMessage: this.aaaFailMessage ?? null,
      usernamePrompt: this.aaaUsernamePrompt ?? 'Username: ',
      passwordPrompt: this.aaaPasswordPrompt ?? 'Password: ',
    };
  }

  asRunningConfigLines(): string[] {
    const lines: string[] = [];
    if (this.aaaNewModel) {
      lines.push('aaa new-model');
      for (const m of this.aaaMethods) {
        lines.push(this.renderAaaMethod(m));
      }
      lines.push(...this.accountingOptionLines());
      if (this.aaaSessionId) lines.push(`aaa session-id ${this.aaaSessionId}`);
      if (this.localAuthMaxFailAttempts) lines.push(`aaa local authentication attempts max-fail ${this.localAuthMaxFailAttempts}`);
      if (this.loginAttempts !== undefined) lines.push(`aaa authentication attempts login ${this.loginAttempts}`);
      if (this.suppressNullUsername) lines.push('aaa authentication suppress null-username');
      if (this.aaaMaxSessions !== undefined) lines.push(`aaa max-sessions ${this.aaaMaxSessions}`);
    }
    lines.push(...this.kerberos.asRunningConfigLines());
    if (this.aaaLoginBanner !== undefined) lines.push(renderBannerLines('aaa authentication banner', this.aaaLoginBanner));
    if (this.aaaFailMessage !== undefined) lines.push(renderBannerLines('aaa authentication fail-message', this.aaaFailMessage));
    if (this.aaaUsernamePrompt !== undefined) lines.push(`aaa authentication username-prompt "${this.aaaUsernamePrompt}"`);
    if (this.aaaPasswordPrompt !== undefined) lines.push(`aaa authentication password-prompt "${this.aaaPasswordPrompt}"`);
    // Les comptes locaux sont rendus par le magasin d'identifiants
    // (`_listLocalUsers`), qui est le seul a les porter. Un second
    // magasin a existe ici : ecrit par une ligne, lu par personne, et
    // destructeur — il ramenait le privilege a 1 quand la commande ne le
    // precisait pas, et perdait la vue et l'algorithme du secret.
    void this.enableSecret;
    void this.servicePasswordEncryption;
    if (this.secrets.encrypts) lines.push('password encryption aes');
    if (this.passwords.minLength) lines.push(`security passwords min-length ${this.passwords.minLength}`);
    if (this.login.blockFor) lines.push(`login block-for ${this.login.blockFor.seconds} attempts ${this.login.blockFor.attempts} within ${this.login.blockFor.withinSeconds}`);
    if (this.login.quietModeAcl) lines.push(`login quiet-mode access-class ${this.login.quietModeAcl}`);
    if (this.login.delay) lines.push(`login delay ${this.login.delay}`);
    if (this.login.onFailureLog) lines.push('login on-failure log');
    if (this.login.onSuccessLog) lines.push('login on-success log');
    if (!this.ipCef) lines.push('no ip cef');
    if (!this.ipSourceRoute) lines.push('no ip source-route');
    if (!this.ipBootpServer) lines.push('no ip bootp server');
    if (!this.ipGratuitousArps) lines.push('no ip gratuitous-arps');
    if (this.ipFinger) lines.push('ip finger');
    if (this.ipv6Cef) lines.push('ipv6 cef');
    if (this.ipMulticastRouting) lines.push('ip multicast-routing');
    if (!this.ipClassless) lines.push('no ip classless');
    if (!this.ipSubnetZero) lines.push('no ip subnet-zero');
    if (this.ssh.version !== SSH_DEFAULTS.version) {
      lines.push(`ip ssh version ${this.ssh.version}`);
    }
    if (this.ssh.timeoutSec !== SSH_DEFAULTS.timeoutSec) {
      lines.push(`ip ssh time-out ${this.ssh.timeoutSec}`);
    }
    if (this.ssh.authRetries !== SSH_DEFAULTS.authRetries) {
      lines.push(`ip ssh authentication-retries ${this.ssh.authRetries}`);
    }
    if (this.ssh.rsaKeypairName) lines.push(`ip ssh rsa keypair-name ${this.ssh.rsaKeypairName}`);
    if (this.ssh.sourceInterface) lines.push(`ip ssh source-interface ${this.ssh.sourceInterface}`);
    if (this.ssh.dhMinBits !== SSH_DEFAULTS.dhMinBits) {
      lines.push(`ip ssh dh min size ${this.ssh.dhMinBits}`);
    }
    if (this.ssh.loggingEvents) lines.push('ip ssh logging events');
    if (this.ssh.strictHostKeyCheck) lines.push('ip ssh stricthostkeycheck');
    if (this.ssh.maxStartups !== SSH_DEFAULTS.maxStartups) lines.push(`ip ssh maxstartups ${this.ssh.maxStartups}`);
    if (this.ssh.rekeyTimeMinutes !== undefined) lines.push(`ip ssh rekey time ${this.ssh.rekeyTimeMinutes}`);
    if (this.ssh.rekeyVolumeKb !== undefined) lines.push(`ip ssh rekey volume ${this.ssh.rekeyVolumeKb}`);
    if (this.ssh.macAlgorithms.length) {
      lines.push(`ip ssh server algorithm mac ${this.ssh.macAlgorithms.join(' ')}`);
    }
    if (this.ssh.encryptionAlgorithms.length) {
      lines.push(`ip ssh server algorithm encryption ${this.ssh.encryptionAlgorithms.join(' ')}`);
    }
    if (this.ssh.kexAlgorithms.length) {
      lines.push(`ip ssh server algorithm kex ${this.ssh.kexAlgorithms.join(' ')}`);
    }
    if (this.ssh.hostKeyAlgorithms.length) {
      lines.push(`ip ssh server algorithm hostkey ${this.ssh.hostKeyAlgorithms.join(' ')}`);
    }
    if (this.ssh.authenticationMethods.length) {
      lines.push(`ip ssh server algorithm authentication ${this.ssh.authenticationMethods.join(' ')}`);
    }
    if (this.ssh.publickeyAlgorithms.length) {
      lines.push(`ip ssh server algorithm publickey ${this.ssh.publickeyAlgorithms.join(' ')}`);
    }
    if (this.ssh.clientMacAlgorithms.length) {
      lines.push(`ip ssh client algorithm mac ${this.ssh.clientMacAlgorithms.join(' ')}`);
    }
    if (this.ssh.clientEncryptionAlgorithms.length) {
      lines.push(`ip ssh client algorithm encryption ${this.ssh.clientEncryptionAlgorithms.join(' ')}`);
    }
    if (this.ssh.scpServerEnabled) lines.push('ip scp server enable');
    lines.push(...this.sshPubkeys.configLines());
    if (this.ikePubkeys.list().length > 0) {
      lines.push('crypto key pubkey-chain rsa');
      for (const key of this.ikePubkeys.list()) {
        const usage = key.usage === 'general' ? '' : ` ${key.usage}`;
        lines.push(` ${key.kind === 'named' ? 'named-key' : 'addressed-key'} ${key.name}${usage}`);
        if (key.kind === 'named' && key.address) lines.push(`  address ${key.address}`);
        if (key.spki !== null) {
          lines.push('  key-string');
          for (const row of groupedHex(key.spki)) lines.push(`   ${row}`);
          lines.push('  quit');
        }
      }
    }
    if (this.radiusDefaults.sourceInterface) lines.push(`ip radius source-interface ${this.radiusDefaults.sourceInterface}`);
    if (this.radiusDefaults.key) lines.push(`radius-server key ${secretField(this.radiusDefaults.key)}`);
    lines.push(...this.radiusAttributeLines());
    if (this.radiusDefaults.timeoutSec !== undefined) {
      lines.push(`radius-server timeout ${this.radiusDefaults.timeoutSec}`);
    }
    if (this.radiusDefaults.retransmit !== undefined) {
      lines.push(`radius-server retransmit ${this.radiusDefaults.retransmit}`);
    }
    if (this.radiusDefaults.authPort !== undefined) {
      lines.push(`radius-server auth-port ${this.radiusDefaults.authPort}`);
    }
    if (this.radiusDefaults.deadtimeMinutes) {
      lines.push(`radius-server deadtime ${this.radiusDefaults.deadtimeMinutes}`);
    }
    if (this.radiusDefaults.deadCriteriaTimeSec !== undefined || this.radiusDefaults.deadCriteriaTries !== undefined) {
      const time = this.radiusDefaults.deadCriteriaTimeSec;
      const tries = this.radiusDefaults.deadCriteriaTries;
      lines.push(`radius-server dead-criteria${time !== undefined ? ` time ${time}` : ''}${tries !== undefined ? ` tries ${tries}` : ''}`);
    }
    if (this.radiusDefaults.directedRequest) {
      lines.push(`radius-server directed-request${this.radiusDefaults.directedRequest.restricted ? ' restricted' : ''}`);
    }
    lines.push(...this.radiusStripping.render('radius-server domain-stripping'));
    if (this.radiusDefaults.retryReorder) lines.push('radius-server retry method reorder');
    if (this.radiusDefaults.optionalPasswords) lines.push('radius-server optional-passwords');
    if (this.radiusDefaults.transactionMaxTries !== undefined) {
      lines.push(`radius-server transaction max-tries ${this.radiusDefaults.transactionMaxTries}`);
    }
    if (this.radiusDefaults.loadBalance) {
      const balance = this.radiusDefaults.loadBalance;
      lines.push(`radius-server load-balance method least-outstanding batch-size ${balance.batchSize}${balance.ignorePreferredServer ? ' ignore-preferred-server' : ''}`);
    }
    if (this.radiusDefaults.acctPort !== undefined) {
      lines.push(`radius-server acct-port ${this.radiusDefaults.acctPort}`);
    }
    if (this.tacacsDefaults.key) lines.push(`tacacs-server key ${secretField(this.tacacsDefaults.key)}`);
    if (this.tacacsDefaults.timeoutSec !== undefined) {
      lines.push(`tacacs-server timeout ${this.tacacsDefaults.timeoutSec}`);
    }
    if (this.tacacsDefaults.directedRequest) {
      const directed = this.tacacsDefaults.directedRequest;
      lines.push(`tacacs-server directed-request${directed.restricted ? ' restricted' : ''}${directed.noTruncate ? ' no-truncate' : ''}`);
    }
    lines.push(...this.tacacsStripping.render('tacacs-server domain-stripping'));
    if (this.tacacsDefaults.port !== undefined) {
      lines.push(`tacacs-server port ${this.tacacsDefaults.port}`);
    }
    for (const r of this.radiusServers.values()) {
      // Même règle que pour TACACS+ : la forme héritée se rend telle
      // qu'elle a été tapée, sans quoi la configuration déclarerait un
      // nom de serveur que l'opérateur n'a jamais donné.
      if (r.legacySpelling) {
        lines.push(`radius-server host ${r.address ?? r.name}`
          + (r.authPort !== undefined ? ` auth-port ${r.authPort}` : '')
          + (r.acctPort !== undefined ? ` acct-port ${r.acctPort}` : '')
          + (r.key ? ` key ${secretField(r.key)}` : ''));
        continue;
      }
      lines.push(`radius server ${r.name}`);
      if (r.address) {
        lines.push(` address ${r.address.includes(':') ? 'ipv6' : 'ipv4'} ${r.address}`
          + ` auth-port ${radiusAuthPort(r, this.radiusDefaults)}`
          + ` acct-port ${radiusAcctPort(r, this.radiusDefaults)}`);
      }
      if (r.key) lines.push(` key ${secretField(r.key)}`);
    }
    for (const t of this.tacacsServers.values()) {
      // La forme HÉRITÉE se rend telle qu'elle a été tapée : la
      // réécrire en `tacacs server <nom>` produirait une configuration
      // que l'opérateur ne reconnaîtrait pas, et qui déclarerait un nom
      // là où il n'en avait donné aucun.
      if (t.legacySpelling) {
        lines.push(`tacacs-server host ${t.address ?? t.name}`
          + (t.port !== undefined ? ` port ${t.port}` : '')
          + (t.timeoutSec !== undefined && t.timeoutSec !== 5 ? ` timeout ${t.timeoutSec}` : '')
          + (t.key ? ` key ${secretField(t.key)}` : ''));
        continue;
      }
      lines.push(`tacacs server ${t.name}`);
      if (t.address) lines.push(` address ipv4 ${t.address}`);
      if (t.port !== undefined) lines.push(` port ${t.port}`);
      if (t.key) lines.push(` key ${secretField(t.key)}`);
      if (t.timeoutSec !== undefined && t.timeoutSec !== 5) lines.push(` timeout ${t.timeoutSec}`);
    }
    for (const g of this.aaaGroups.values()) {
      lines.push(`aaa group server ${g.kind} ${g.name}`);
      for (const m of g.members) {
        // Un membre déclaré par son ADRESSE se rend par son adresse :
        // `server name 10.0.0.2` est une ligne qu'IOS ne produit pas et
        // qu'un import rejouerait comme un nom de serveur inexistant.
        const parAdresse = this.tacacsServers.get(m)?.legacySpelling
          || this.radiusServers.get(m)?.legacySpelling;
        lines.push(parAdresse ? ` server ${m}` : ` server name ${m}`);
      }
    }
    // `legacyHosts` n'a plus aucun écrivain : les deux formes héritées
    // alimentent désormais le magasin unique de leur protocole et se
    // rendent plus haut. Le champ subsiste le temps qu'une topologie
    // enregistrée avant ce correctif puisse encore être relue.
    for (const lh of this.legacyHosts) {
      lines.push(`${lh.kind === 'radius' ? 'radius' : 'tacacs'}-server host ${lh.host}`
        + (lh.key ? ` key ${secretField(lh.key)}` : ''));
    }
    for (const tr of this.timeRanges.values()) {
      lines.push(`time-range ${tr.name}`);
      for (const body of timeRangeBodyLines(tr)) lines.push(` ${body}`);
    }
    for (const cm of this.classMaps.values()) {
      const typ = cm.kind === 'inspect' ? ' type inspect' : '';
      const mode = cm.matchAll ? 'match-all' : 'match-any';
      lines.push(`class-map${typ} ${mode} ${cm.name}`);
      for (const mt of cm.matches) {
        if (mt.kind === 'access-group-name') lines.push(` match access-group name ${mt.value}`);
        else if (mt.kind === 'access-group-num') lines.push(` match access-group ${mt.value}`);
        else if (mt.kind === 'protocol') lines.push(` match protocol ${mt.value}`);
        else if (mt.kind === 'any') lines.push(' match any');
      }
    }
    for (const pm of this.policyMaps.values()) {
      const typ = pm.kind === 'inspect' ? ' type inspect' : '';
      lines.push(`policy-map${typ} ${pm.name}`);
      for (const cls of pm.classes) {
        const cprefix = cls.kind === 'inspect' ? 'class type inspect' : 'class';
        lines.push(` ${cprefix} ${cls.className}`);
        for (const a of cls.actions) lines.push(`  ${policyMapActionLine(a)}`);
      }
    }
    for (const tp of this.pkiTrustpoints.values()) {
      lines.push(`crypto pki trustpoint ${tp.name}`);
      /*
       * L'inscription vient EN PREMIER, comme dans la configuration d'un
       * vrai IOS, et sur UNE ligne : elle etait rendue en deux morceaux
       * aux deux bouts du bloc — `enrollment url` en tete, `enrollment
       * <mode>` en queue — pour une seule et meme commande.
       */
      if (tp.enrollmentUrl) lines.push(` enrollment url ${tp.enrollmentUrl}`);
      else if (tp.enrollmentProfile) lines.push(` enrollment profile ${tp.enrollmentProfile}`);
      else if (tp.source) lines.push(` enrollment ${tp.source}`);
      if (tp.subjectName) lines.push(` subject-name ${tp.subjectName}`);
      if (tp.revocationCheck) lines.push(` revocation-check ${tp.revocationCheck}`);
      if (tp.rsaKeypair) lines.push(` rsakeypair ${tp.rsaKeypair}`);
      if (tp.ecKeypair) lines.push(` eckeypair ${tp.ecKeypair}`);
      if (tp.fqdn) lines.push(` fqdn ${tp.fqdn}`);
      if (tp.ipAddress) lines.push(` ip-address ${tp.ipAddress}`);
      if (tp.serialNumber) lines.push(tp.serialNumber === 'none' ? ' serial-number none' : ' serial-number');
      if (tp.password !== undefined) lines.push(` password ${renderPasswordField(tp.password, 'plain', true)}`);
      if (tp.autoEnroll) lines.push(` auto-enroll${tp.autoEnroll.percent ? ` ${tp.autoEnroll.percent}` : ''}${tp.autoEnroll.regenerate ? ' regenerate' : ''}`);
      if (tp.authorizationList !== undefined) lines.push(` authorization list ${tp.authorizationList}`);
      if (tp.authorizationUsername !== undefined) lines.push(` authorization username subjectname ${tp.authorizationUsername}`);
      for (const match of tp.certificateMatches ?? []) lines.push(` ${certificateMatchLine(match)}`);
      if (tp.fingerprint) lines.push(` fingerprint ${tp.fingerprint}`);
    }
    lines.push(...certificateMapLines(this.certificateMaps));
    for (const server of this.pkiServers.values()) lines.push(...server.runningConfigLines());
    if (this.trustpool.cabundleUrl || this.trustpool.chainValidation) {
      lines.push('crypto pki trustpool policy');
      if (this.trustpool.cabundleUrl) lines.push(` cabundle url ${this.trustpool.cabundleUrl}`);
      if (this.trustpool.chainValidation) lines.push(' chain-validation');
    }
    if (this.controlPlane.servicePolicyInput || this.controlPlane.servicePolicyOutput) {
      lines.push('control-plane');
      if (this.controlPlane.servicePolicyInput) lines.push(` service-policy input ${this.controlPlane.servicePolicyInput}`);
      if (this.controlPlane.servicePolicyOutput) lines.push(` service-policy output ${this.controlPlane.servicePolicyOutput}`);
    }
    lines.push(...this.inspectRunningConfigLines(), ...this.tcpInterceptRunningConfigLines());
    for (const z of this.zones.values()) {
      lines.push(`zone security ${z.name}`);
      if (z.description) lines.push(` description ${z.description}`);
    }
    for (const zp of this.zonePairs.values()) {
      lines.push(`zone-pair security ${zp.name} source ${zp.source} destination ${zp.destination}`);
      if (zp.servicePolicy) lines.push(` service-policy type inspect ${zp.servicePolicy}`);
    }
    return lines;
  }

  asInterfaceRunningConfigLines(ifName: string): string[] {
    const lines: string[] = [];
    const f = this.interfaceFlags.get(ifName);
    if (!f) return lines;
    if (f.noUnreachables) lines.push(' no ip unreachables');
    if (f.noRedirects) lines.push(' no ip redirects');
    if (f.noProxyArp) lines.push(' no ip proxy-arp');
    if (f.maskReply) lines.push(' ip mask-reply');
    if (f.urpf?.mode) {
      const via = f.urpf.mode === 'loose' ? 'any' : 'rx';
      lines.push(` ip verify unicast source reachable-via ${via}`
        + (f.urpf.allowDefault ? ' allow-default' : '')
        + (f.urpf.allowSelfPing ? ' allow-self-ping' : '')
        + (f.urpf.acl !== undefined ? ` ${f.urpf.acl}` : ''));
    }
    if (f.zoneMember) lines.push(` zone-member security ${f.zoneMember}`);
    if (f.inspectIn) lines.push(` ip inspect ${f.inspectIn} in`);
    if (f.inspectOut) lines.push(` ip inspect ${f.inspectOut} out`);
    if (f.ipv6TrafficFilter) lines.push(` ipv6 traffic-filter ${f.ipv6TrafficFilter.name} ${f.ipv6TrafficFilter.direction}`);
    return lines;
  }

  private radiusAttributeLines(): string[] {
    const a = this.radiusAttributes;
    const lines: string[] = [];
    if (a.nasIpAddress !== null) lines.push(`radius-server attribute 4 ${a.nasIpAddress}`);
    if (a.serviceTypeInLoginRequest) lines.push('radius-server attribute 6 on-for-login-auth');
    if (a.serviceTypeMandatory) lines.push('radius-server attribute 6 mandatory');
    if (a.serviceTypeSupportMultiple) lines.push('radius-server attribute 6 support-multiple');
    if (a.nasIdentifier !== null) {
      lines.push(`radius-server attribute 32 include-in-access-req${a.nasIdentifier.format === null ? '' : ` format ${a.nasIdentifier.format}`}`);
    }
    if (a.eventTimestampInAccounting) lines.push('radius-server attribute 55 include-in-acct-req');
    return lines;
  }

  private accountingOptionLines(): string[] {
    const a = this.accounting;
    const lines: string[] = [];
    if (a.updateEnabled) {
      lines.push(`aaa accounting update${a.updateNewinfo ? ' newinfo' : ''}${a.updatePeriodicMinutes !== null ? ` periodic ${a.updatePeriodicMinutes}` : ''}`);
    }
    if (a.jitterMaxSec !== DEFAULT_ACCOUNTING_JITTER_SEC) lines.push(`aaa accounting jitter maximum ${a.jitterMaxSec}`);
    if (a.suppressNullUsername) lines.push('aaa accounting suppress null-username');
    if (a.sendStopAlways) lines.push('aaa accounting send stop-record always');
    if (a.sendStopOnAuthFailure) lines.push('aaa accounting send stop-record authentication failure');
    if (a.sendStopOnSuccessRemote) lines.push('aaa accounting send stop-record authentication success remote-server');
    return lines;
  }

  private tcpInterceptRunningConfigLines(): string[] {
    const s = this.tcpInterceptSettings;
    const d = DEFAULT_INTERCEPT_SETTINGS;
    const lines: string[] = [];
    if (s.list !== null) lines.push(`ip tcp intercept list ${s.list}`);
    if (s.mode !== d.mode) lines.push(`ip tcp intercept mode ${s.mode}`);
    if (s.dropMode !== d.dropMode) lines.push(`ip tcp intercept drop-mode ${s.dropMode}`);
    if (s.connectionTimeoutSec !== d.connectionTimeoutSec) lines.push(`ip tcp intercept connection-timeout ${s.connectionTimeoutSec}`);
    if (s.finrstTimeoutSec !== d.finrstTimeoutSec) lines.push(`ip tcp intercept finrst-timeout ${s.finrstTimeoutSec}`);
    if (s.watchTimeoutSec !== d.watchTimeoutSec) lines.push(`ip tcp intercept watch-timeout ${s.watchTimeoutSec}`);
    if (s.maxIncompleteLow !== d.maxIncompleteLow || s.maxIncompleteHigh !== d.maxIncompleteHigh) {
      lines.push(`ip tcp intercept max-incomplete low ${s.maxIncompleteLow} high ${s.maxIncompleteHigh}`);
    }
    if (s.oneMinuteLow !== d.oneMinuteLow || s.oneMinuteHigh !== d.oneMinuteHigh) {
      lines.push(`ip tcp intercept one-minute low ${s.oneMinuteLow} high ${s.oneMinuteHigh}`);
    }
    return lines;
  }

  private inspectRunningConfigLines(): string[] {
    const lines: string[] = [];
    const s = this.inspectSettings;
    const d = DEFAULT_INSPECT_SETTINGS;
    if (s.alertOff) lines.push('ip inspect alert-off');
    if (s.auditTrail) lines.push('ip inspect audit-trail');
    if (s.logDropPkt) lines.push('ip inspect log drop-pkt');
    if (s.dnsTimeoutSec !== d.dnsTimeoutSec) lines.push(`ip inspect dns-timeout ${s.dnsTimeoutSec}`);
    if (s.tcpIdleSec !== d.tcpIdleSec) lines.push(`ip inspect tcp idle-time ${s.tcpIdleSec}`);
    if (s.tcpSynwaitSec !== d.tcpSynwaitSec) lines.push(`ip inspect tcp synwait-time ${s.tcpSynwaitSec}`);
    if (s.tcpFinwaitSec !== d.tcpFinwaitSec) lines.push(`ip inspect tcp finwait-time ${s.tcpFinwaitSec}`);
    if (s.udpIdleSec !== d.udpIdleSec) lines.push(`ip inspect udp idle-time ${s.udpIdleSec}`);
    if (s.maxIncompleteHigh !== d.maxIncompleteHigh) lines.push(`ip inspect max-incomplete high ${s.maxIncompleteHigh}`);
    if (s.maxIncompleteLow !== d.maxIncompleteLow) lines.push(`ip inspect max-incomplete low ${s.maxIncompleteLow}`);
    if (s.oneMinuteHigh !== d.oneMinuteHigh) lines.push(`ip inspect one-minute high ${s.oneMinuteHigh}`);
    if (s.oneMinuteLow !== d.oneMinuteLow) lines.push(`ip inspect one-minute low ${s.oneMinuteLow}`);
    if (s.hostMaxIncomplete !== d.hostMaxIncomplete || s.hostBlockMinutes !== d.hostBlockMinutes) {
      lines.push(`ip inspect tcp max-incomplete host ${s.hostMaxIncomplete} block-time ${s.hostBlockMinutes}`);
    }
    for (const rule of this.inspectRules.values()) {
      for (const [keyword, options] of rule.protocols) {
        let line = `ip inspect name ${rule.name}`;
        if (rule.maxSessions !== undefined) line += ` parameter max-sessions ${rule.maxSessions}`;
        line += ` ${keyword}`;
        if (options.alert !== undefined) line += ` alert ${options.alert ? 'on' : 'off'}`;
        if (options.auditTrail !== undefined) line += ` audit-trail ${options.auditTrail ? 'on' : 'off'}`;
        if (options.timeoutSec !== undefined) line += ` timeout ${options.timeoutSec}`;
        lines.push(line);
      }
    }
    return lines;
  }

  private renderAaaMethod(m: AaaMethodEntry): string {
    const parts: string[] = ['aaa', m.phase, m.service];
    if (m.service === 'commands' && m.privilegeLevel !== undefined) parts.push(String(m.privilegeLevel));
    parts.push(m.listName);
    if (m.phase === 'accounting' && m.recordType) parts.push(m.recordType);
    parts.push(...m.methods);
    return parts.join(' ');
  }

}

void (null as IPAddress | null);
