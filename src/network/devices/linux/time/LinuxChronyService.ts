/**
 * PRD-NTP-Tutoriel.md §4 / lot N3 — chronyd, et le temps d'une machine
 * Linux.
 *
 * ── Le defaut mesure ────────────────────────────────────────────────
 *
 * Le paquet `chrony` etait declare installe et **rien n'existait** : ni
 * binaire, ni unite, ni fichier de configuration. Pire, sur cette meme
 * machine sans aucun demon de temps :
 *
 * ```
 * $ timedatectl
 * System clock synchronized: yes
 *               NTP service: active
 * ```
 *
 * Deux affirmations que rien ne soutenait — la forme de defaut que ce
 * depot ferme partout ailleurs. Et `timedatectl set-timezone
 * Africa/Douala` etait accepte sans rien changer.
 *
 * ── Ce que ce service decide ────────────────────────────────────────
 *
 * Il n'y a pas de second moteur NTP : chronyd pilote le `NtpAgent`, le
 * meme que Cisco et Huawei. Un simulateur avec deux moteurs finirait par
 * donner deux reponses a la meme question, facture que ce depot a deja
 * payee ailleurs (deux registres Windows, deux piles SSH).
 *
 * Ce que le service apporte est ce que chronyd apporte vraiment : la
 * LECTURE de `/etc/chrony/chrony.conf` — donc quelles sources
 * interroger, lesquelles preferer — et la reponse aux questions de
 * `chronyc`.
 *
 * ── Trois choix, et leur raison ─────────────────────────────────────
 *
 * 1. **L'unite s'appelle `chrony` sur Debian** (`chronyd` sur RHEL, et
 *    le tutoriel montre les deux). Cette image est une Debian ; les deux
 *    noms sont acceptes par le gestionnaire de services, parce qu'un
 *    lecteur qui suit la colonne RHEL du tutoriel ne doit pas tomber sur
 *    un `Unit could not be found` qui ne lui apprendrait rien.
 * 2. **Un fichier de configuration MANQUANT empeche le demarrage**,
 *    un fichier VIDE ne l'empeche
 *    pas : c'est la distinction que `CriticalFiles.ts` tient deja pour
 *    sshd, et elle est vraie de chronyd aussi.
 * 3. **`iburst` est la seule directive dont l'effet est visible ici** :
 *    elle demande une rafale au demarrage, donc une convergence
 *    immediate. Sans elle, la premiere mesure attend le premier
 *    intervalle de scrutation. C'est exactement ce que le tutoriel
 *    annonce (« envoyer 8 paquets au demarrage pour converger
 *    rapidement »), et c'est observable.
 */

import { simulationNowMs } from '@/network/core/SystemClock';

import type { LocalReference, NtpAgent, NtpClientSockets, NtpPlatformProfile } from '../../../ntp/NtpAgent';
import { DEFAULT_SELECTION_PARAMETERS, type DaemonLogSeverity } from '../../../ntp/ChronySelection';
import type { ReglagesDiscipline } from '../../../ntp/discipline';
import { TimeSmoothing } from '../../../ntp/TimeSmoothing';
import type { UdpListener } from '../../EndHost';
import type { UdpSendRequest } from '../../../layers/transport/UdpEgress';
import { IPAddress as WireAddress } from '../../../core/types';
import { ChronyCommandServer } from './ChronyCommandServer';
import { ChronyNts, type ChronyNtsHost } from './ChronyNts';
import { ChronyDaemonView } from './ChronyDaemonView';
import { ChronyNameResolution, type ChronyResolverPort } from './ChronyNameResolution';
import { UDP_PORT_NTP, type NtpVersion } from '../../../ntp/types';
import { parseChronyConf, readChronySourceFile, searchChronyDirs, type ChronyConf, type ChronyConfFiles, CHRONY_CONF_DEBIAN, CHRONY_VERSION, CHRONYD_FEATURES, scanDoubles } from './ChronyConfig';
import { parseChronySourceLine, type ChronyAccessTarget, type ChronySource } from './ChronyCmdParse';
import { ChronyAccessTable, chronyBadSubnet, chronyIpv4Subnet } from './ChronyAccess';
import { IPAddress } from '../../../core/types';
import { parseChronyKeys, type ChronyKeysLecture } from './ChronyKeys';
import { isValidIPv4 } from '../../../core/ip';

/** Le chemin Debian, celui que le tutoriel fait editer. */
export const CHRONY_CONF_PATH = '/etc/chrony/chrony.conf';
/** Le chemin RHEL, que le tutoriel cite aussi. */
export const CHRONY_CONF_PATH_RHEL = '/etc/chrony.conf';

export interface ChronyHost extends ChronyNtsHost {
  /** Lire un fichier du VFS ; `null` quand il n'existe pas. */
  readFile(chemin: string): string | null;
  /** L'agent NTP de la machine — le seul moteur. */
  ntp(): NtpAgent;
  bindNtpPort?(port: number): boolean;
  releaseNtpPort?(port: number): void;
  openClientSocket?(server: IPAddress, port: number, localPort: number | null): number | null;
  closeClientSocket?(localPort: number): void;
  daemonExited?(reason: string): void;
  zoneOffsetSeconds?(zone: string, atMs: number): number;
  resolver?: ChronyResolverPort;
  bindCommandAddress?(address: string, port: number, listener: UdpListener): boolean;
  releaseCommandAddress?(address: string, port: number): void;
  sendUdpDatagram?(request: UdpSendRequest): boolean;
}

const DEFAULT_MAX_SLEW_RATE_PPM = 83333.333;

const CHRONY_PROFILE: Partial<NtpPlatformProfile> = {
  respondsWhenUnsynchronized: true,
  unsynchronizedRootBoundMs: 1000,
  silentOnBadAuthentication: true,
  acceptsExtensionFields: false,
  statelessSymmetricReply: true,
  localReferenceIsAddress: true,
  pollModel: 'chrony',
};

const EPOCH_TAI_OFFSET = 10;
const SECONDS_PER_DAY = 86_400;
const LEAP_MARGIN_SECONDS = 60;
const JUNE_30_2012 = 1_341_014_400;
const DECEMBER_31_2012 = 1_356_912_000;

const DEFAULT_POOL_SOURCES = 4;
const MAX_POOL_SOURCES = 16;

interface NameBinding {
  readonly source: ChronySource;
  readonly addresses: Set<string>;
}

export class LinuxChronyService {
  private actif = false;
  private conf: ChronyConf = parseChronyConf('');
  private demarreALe = 0;

  private readonly nts: ChronyNts;
  private readonly resolution: ChronyNameResolution | null;
  private readonly bindings = new Map<string, NameBinding>();

  constructor(private readonly host: ChronyHost) {
    this.nts = new ChronyNts(host, () => this.conf.ntpPort);
    this.resolution = host.resolver === undefined ? null
      : new ChronyNameResolution(host.resolver, (name) => this.log('warning', `Invalid host ${name}`));
  }

  getNts(): ChronyNts { return this.nts; }

  dumpAuthData(): void { this.nts.dump((ip) => this.host.ntp().getAssociation(ip)?.port ?? UDP_PORT_NTP); }

  /** Ce que le fichier de cles a donne au dernier demarrage/relecture. */
  private cles: ChronyKeysLecture = { cles: [], refusees: [] };

  private serverSocketPort: number | null = null;

  private hasPermanentServerSocket(): boolean { return this.conf.acquisitionPort === this.conf.ntpPort; }

  private syncServerSocket(): void {
    const { ntpPort } = this.conf;
    const serves = this.hasPermanentServerSocket() || this.ntpAccess.isAnyAllowed()
      || [...this.host.ntp().getConfig().associations.values()].some((association) => association.mode === 'symmetric-active');
    const wanted = serves && ntpPort > 0 ? ntpPort : null;
    if (wanted === this.serverSocketPort) return;
    if (this.serverSocketPort !== null) this.host.releaseNtpPort?.(this.serverSocketPort);
    this.serverSocketPort = wanted;
    if (wanted !== null) this.host.bindNtpPort?.(wanted);
  }

  private clientSockets(): NtpClientSockets | null {
    const { openClientSocket, closeClientSocket } = this.host;
    if (openClientSocket === undefined) return null;
    return {
      open: (server, port) => {
        const { acquisitionPort, ntpPort } = this.conf;
        if (this.hasPermanentServerSocket()) return ntpPort;
        return openClientSocket(server, port, acquisitionPort > 0 ? acquisitionPort : null);
      },
      close: (localPort) => { if (!this.hasPermanentServerSocket()) closeClientSocket?.(localPort); },
    };
  }

  isRunning(): boolean { return this.actif; }
  getConf(): ChronyConf { return this.conf; }
  getCles(): ChronyKeysLecture { return this.cles; }
  getUptimeSec(): number {
    return this.actif ? Math.max(0, Math.floor((simulationNowMs() - this.demarreALe) / 1000)) : 0;
  }

  /**
   * Le chemin reellement lu. chronyd ne cherche pas : c'est son unite
   * qui le lui passe (`-f`). Debian et RHEL n'ayant pas le meme, les
   * deux sont acceptes — le premier present gagne, et l'ordre est celui
   * de Debian puisque cette image en est une.
   */
  cheminConf(): string | null {
    for (const c of [CHRONY_CONF_PATH, CHRONY_CONF_PATH_RHEL]) {
      if (this.host.readFile(c) !== null) return c;
    }
    return null;
  }

  /**
   * Ce que `systemctl start chrony` execute.
   *
   * Un fichier absent est un echec de demarrage nomme, comme sur une
   * vraie machine ; un fichier vide demarre sur les valeurs par defaut,
   * ce qui est legal et sans source — donc sans synchronisation.
   */
  start(): { ok: true } | { ok: false; erreur: string } {
    this.log('info', `chronyd version ${CHRONY_VERSION} starting (${CHRONYD_FEATURES})`);
    const chemin = this.cheminConf();
    if (chemin === null) return this.fatal(`Could not open ${CHRONY_CONF_PATH} : No such file or directory`);
    const conf = this.readConf(chemin);
    for (const warning of conf.warnings) this.log('warning', warning);
    if (conf.fatal !== null) return this.fatal(conf.fatal);
    const badSubnet = this.firstBadSubnet(conf);
    if (badSubnet !== null) return this.fatal(badSubnet);
    this.conf = conf;
    const agent = this.host.ntp();
    agent.setClientSockets(this.clientSockets());
    agent.setProfile(CHRONY_PROFILE);
    agent.setNtsSupport(this.nts);
    agent.setDaemonLog((severity, message) => this.log(severity, message));
    agent.setSourceNamer((address) => this.sourceName(address));
    this.appliquer();
    this.actif = true;
    this.demarreALe = simulationNowMs();
    this.localOverride = null;
    this.commandPackets = 0;
    this.manualSamples = [];
    agent.restartDiscipline();
    agent.getReference().reset();
    this.readDriftFile();
    this.checkLeapZone();
    agent.onReferenceUpdate(() => this.setTaiOffset());
    agent.start();
    this.resolution?.resolve();
    return { ok: true };
  }

  private fatal(erreur: string): { ok: false; erreur: string } {
    this.log('crit', `Fatal error : ${erreur}`);
    return { ok: false, erreur };
  }

  private confFiles(): ChronyConfFiles {
    const list = (path: string): readonly string[] | null => this.host.listDirectory?.(path) ?? null;
    return {
      readFile: (path) => this.host.readFile(path),
      glob: {
        listNames: list,
        isDirectory: (path) => list(path) !== null,
        existsNoFollow: (path) => list(path) !== null || this.host.readFile(path) !== null,
      },
    };
  }

  private readConf(path: string): ChronyConf {
    return parseChronyConf(this.host.readFile(path) ?? '', { file: path, files: this.confFiles() });
  }

  private firstBadSubnet(conf: ChronyConf): string | null {
    const ntp = conf.access.filter((directive) => directive.kind === 'allow' || directive.kind === 'deny');
    const command = conf.access.filter((directive) => directive.kind === 'cmdallow' || directive.kind === 'cmddeny');
    for (const directive of [...ntp, ...command]) {
      const bad = chronyBadSubnet(directive.target);
      if (bad !== null) return bad;
    }
    return null;
  }

  private log(severity: DaemonLogSeverity, message: string): void {
    this.host.log?.(message, severity);
  }

  private leapZone = '';
  private systemTaiOffset = 0;

  private taiOffsetAt(epochSeconds: number): number {
    return EPOCH_TAI_OFFSET - (this.host.zoneOffsetSeconds?.(this.leapZone, epochSeconds * 1000) ?? 0);
  }

  private insertsLeapSecondOn(epochSeconds: number): boolean {
    return this.taiOffsetAt(epochSeconds + SECONDS_PER_DAY + LEAP_MARGIN_SECONDS) - this.taiOffsetAt(epochSeconds) === 1;
  }

  private checkLeapZone(): void {
    this.systemTaiOffset = 0;
    this.leapZone = this.conf.leapsectz;
    if (this.leapZone === '') return;
    if (this.insertsLeapSecondOn(JUNE_30_2012) && this.taiOffsetAt(JUNE_30_2012) === 34
      && !this.insertsLeapSecondOn(DECEMBER_31_2012) && this.taiOffsetAt(DECEMBER_31_2012) === 35) {
      this.log('info', `Using ${this.leapZone} timezone to obtain leap second data`);
      return;
    }
    this.log('warning', `Timezone ${this.leapZone} failed leap second check, ignoring`);
    this.leapZone = '';
  }

  private setTaiOffset(): void {
    if (this.leapZone === '') return;
    const offset = this.taiOffsetAt(Math.floor(simulationNowMs() / 1000));
    if (offset === this.systemTaiOffset) return;
    this.systemTaiOffset = offset;
    this.log('info', `System clock TAI offset set to ${offset} seconds`);
  }

  private readDriftFile(): void {
    const path = this.conf.driftfile;
    if (path === '') return;
    const text = this.host.readFile(path);
    if (text === null) return;
    const values = scanDoubles(text, 2);
    if (values === null) {
      this.log('warning', `Could not read valid frequency and skew from driftfile ${path}`);
      return;
    }
    const [frequencyPpm, skewPpm] = values;
    this.host.ntp().getReference().loadDrift(frequencyPpm, skewPpm);
    this.log('info', `Frequency ${frequencyPpm.toFixed(3)} +/- ${skewPpm.toFixed(3)} ppm read from ${path}`);
  }

  private writeDriftFile(frequencyPpm: number, skewPpm: number): void {
    const path = this.conf.driftfile;
    if (path === '') return;
    this.host.writeFile?.(path, `${frequencyPpm.toFixed(6).padStart(20)} ${skewPpm.toFixed(6).padStart(20)}\n`, 0o644);
  }

  private openCommandChannel(): void {
    const port = this.conf.commandPort;
    const addresses = port === 0 ? [] : this.conf.bindCommandAddresses.length > 0 ? [...this.conf.bindCommandAddresses] : ['127.0.0.1'];
    const key = `${port}:${addresses.join(',')}`;
    if (key === this.commandKey && this.commandServer !== null) {
      const limit = this.conf.commandRateLimit;
      this.commandServer.setRateLimit(limit === null ? null
        : { intervalExponent: limit.interval, burst: limit.burst, leakExponent: limit.leak, kod: false });
      return;
    }
    this.closeCommandChannel();
    this.commandKey = key;
    if (addresses.length === 0) return;
    const server = new ChronyCommandServer(
      this,
      () => (this.actif ? new ChronyDaemonView(this, this.host.ntp()) : null),
      {
        send: (destination, destinationPort, sourcePort, source, payload) => this.host.sendUdpDatagram?.({
          destination, destinationPort, sourcePort, payload, payloadBytes: payload.length,
          ...(source === undefined ? {} : { source }),
        }) ?? false,
      },
    );
    const limit = this.conf.commandRateLimit;
    server.setRateLimit(limit === null ? null
      : { intervalExponent: limit.interval, burst: limit.burst, leakExponent: limit.leak, kod: false });
    this.commandServer = server;
    for (const address of addresses) {
      const bound = this.host.bindCommandAddress?.(address, port, ({ sourceIP, destinationIP, udp }) => {
        if (!(sourceIP instanceof WireAddress) || !(destinationIP instanceof WireAddress) || !(udp.payload instanceof Uint8Array)) return;
        server.handle(sourceIP, udp.sourcePort, destinationIP, udp.destinationPort, udp.payload);
      });
      if (bound) this.commandBindings.push({ address, port });
    }
  }

  private closeCommandChannel(): void {
    for (const binding of this.commandBindings) this.host.releaseCommandAddress?.(binding.address, binding.port);
    this.commandBindings = [];
    this.commandServer = null;
    this.commandKey = '';
  }

  stop(): void {
    if (!this.actif) return;
    this.closeCommandChannel();
    this.resolution?.reset();
    this.bindings.clear();
    this.nts.shutdown((ip) => this.host.ntp().getAssociation(ip)?.port ?? UDP_PORT_NTP);
    this.host.ntp().setNtsSupport(null);
    this.actif = false;
    const agent = this.host.ntp();
    agent.setClientSockets(null);
    if (this.serverSocketPort !== null) this.host.releaseNtpPort?.(this.serverSocketPort);
    this.serverSocketPort = null;
    agent.stop();
    this.log('info', 'chronyd exiting');
    agent.writeDriftFile();
    agent.setDriftFileWriter(null);
    agent.setDaemonLog(null);
    // Un demon arrete ne laisse pas ses associations derriere lui : c'est
    // ce qui fait que `chronyc tracking` ne repond plus, et c'est le
    // sens de `systemctl stop chrony` dans un lab.
    for (const ip of [...agent.getConfig().associations.keys()]) agent.removeServer(ip);
    agent.setLocalStratum(16);
    agent.setServerMode(false);
  }

  /** `systemctl reload` / `chronyc reload sources` : relire le fichier. */
  reload(): { ok: true } | { ok: false; erreur: string } {
    if (!this.actif) return { ok: true };
    const chemin = this.cheminConf();
    if (chemin === null) {
      return { ok: false, erreur: `Cannot open configuration file ${CHRONY_CONF_PATH}` };
    }
    const conf = this.readConf(chemin);
    if (conf.fatal !== null) return { ok: false, erreur: conf.fatal };
    this.conf = conf;
    this.appliquer();
    this.resolution?.resolve();
    return { ok: true };
  }

  reloadSources(): void {
    if (!this.actif) return;
    const previous = this.sourceDirDefinitions;
    const current = this.sourceDirSources();
    this.sourceDirDefinitions = new Map(current.map((source) => [source.hote, JSON.stringify(source)]));
    const declared = new Set(this.conf.sources.map((source) => source.hote));
    for (const [host, definition] of previous) {
      if (declared.has(host) || this.sourceDirDefinitions.get(host) === definition) continue;
      this.withdraw(host);
    }
    for (const source of current) {
      if (!declared.has(source.hote) && previous.get(source.hote) !== this.sourceDirDefinitions.get(source.hote)) {
        this.declare(source);
      }
    }
    this.resolution?.resolve();
  }

  resetSources(): void {
    this.host.ntp().resetSources();
    this.log('info', 'Reset all sources');
  }

  makestep(): { ok: true } | { ok: false; erreur: string } {
    if (!this.actif) return { ok: false, erreur: '506 Cannot talk to daemon' };
    this.host.ntp().makeStep();
    return { ok: true };
  }

  private readonly ntpAccess = new ChronyAccessTable();
  private readonly cmdAccess = new ChronyAccessTable();
  private manualEnabled = false;
  private manualSamples: { atMs: number; slewed: number; original: number; residual: number }[] = [];
  private smoothKey = '';
  private commandServer: ChronyCommandServer | null = null;
  private commandBindings: { address: string; port: number }[] = [];
  private commandKey = '';
  private localOverride: LocalReference | 'off' | null = null;
  private commandPackets = 0;

  getCommandPackets(): number { return this.commandPackets; }
  countCommandPacket(): void { this.commandPackets++; }
  isManualEnabled(): boolean { return this.manualEnabled; }
  getManualSamples(): readonly { atMs: number; slewed: number; original: number; residual: number }[] { return this.manualSamples; }

  isNtpClientAllowed(address: IPAddress): boolean { return this.ntpAccess.isAllowed(address); }
  isCommandClientAllowed(address: IPAddress): boolean { return this.cmdAccess.isAllowed(address); }

  private rebuildAccess(): void {
    this.ntpAccess.clear();
    this.cmdAccess.clear();
    for (const directive of this.conf.access) this.applyAccess(directive.kind, directive.target, directive.includingChildren);
  }

  applyAccess(kind: 'allow' | 'deny' | 'cmdallow' | 'cmddeny', target: ChronyAccessTarget, includingChildren: boolean): boolean {
    if (chronyBadSubnet(target) !== null) return false;
    const subnet = chronyIpv4Subnet(target);
    if (subnet === null) return true;
    const table = kind === 'allow' || kind === 'deny' ? this.ntpAccess : this.cmdAccess;
    table.apply(kind === 'allow' || kind === 'cmdallow', subnet, includingChildren);
    if (this.actif) this.syncServerSocket();
    return true;
  }

  setMakestep(thresholdSeconds: number, limit: number): void {
    this.host.ntp().setReglagesDiscipline({
      seuilSautMs: thresholdSeconds * 1000, limiteSauts: limit, ...this.chronyDiscipline(), reinitialiserAssociationsAuSaut: false,
    });
  }

  private chronyDiscipline(): ReglagesDiscipline {
    return { seuilPaniqueMs: 0, stepLimitCountsUpdates: true, slewRatePpm: this.conf.maxSlewRatePpm ?? DEFAULT_MAX_SLEW_RATE_PPM };
  }

  removeSource(ip: string): boolean {
    const agent = this.host.ntp();
    if (agent.getAssociation(ip) === undefined) return false;
    const name = this.sourceName(ip);
    if (name !== ip) this.withdraw(name);
    else this.removeAddress(ip);
    return true;
  }

  setManual(enabled: boolean): void { this.manualEnabled = enabled; }
  resetManual(): void { this.manualSamples = []; }
  deleteManualSample(index: number): boolean {
    if (index < 0 || index >= this.manualSamples.length) return false;
    this.manualSamples.splice(index, 1);
    return true;
  }

  settime(targetMs: number): { ok: true; deltaMs: number } | { ok: false; status: string } {
    if (!this.manualEnabled) return { ok: false, status: '505 Facility not enabled in daemon' };
    const agent = this.host.ntp();
    const deltaMs = targetMs - agent.now();
    const last = this.manualSamples[this.manualSamples.length - 1];
    if (last !== undefined && simulationNowMs() - last.atMs < 1000) return { ok: false, status: '500 Failure' };
    agent.stepClockBy(deltaMs);
    this.manualSamples.push({ atMs: agent.now(), slewed: 0, original: -deltaMs / 1000, residual: 0 });
    return { ok: true, deltaMs };
  }

  setLocal(reference: LocalReference | 'off'): void {
    this.localOverride = reference;
    this.applyLocal();
  }

  private applyLocal(): void {
    const agent = this.host.ntp();
    const declared: LocalReference | null = this.conf.localStratum === null ? null
      : { stratum: this.conf.localStratum, distance: this.conf.localDistance, orphan: this.conf.localOrphan };
    const reference = this.localOverride ?? declared;
    if (reference === null || reference === 'off') {
      agent.setLocalReference(null);
      if (this.localOverride === 'off') agent.setServerMode(false);
      return;
    }
    agent.setServerMode(true);
    agent.setLocalStratum(reference.stratum);
    agent.setLocalReference(reference);
  }

  addSource(kind: 'server' | 'peer' | 'pool', host: string, options: string): { ok: true } | { ok: false; status: string } {
    const source = parseChronySourceLine(kind, options === '' ? host : `${host} ${options}`);
    if (source === null) return { ok: false, status: 'Invalid syntax for add command' };
    if (this.host.ntp().getAssociation(host) !== undefined || this.bindings.has(host)) return { ok: false, status: 'already' };
    this.declare(source);
    this.resolution?.resolve();
    return { ok: true };
  }

  private sourceDirDefinitions = new Map<string, string>();

  private sourceDirSources(): ChronySource[] {
    const files = this.confFiles();
    const sources: ChronySource[] = [];
    for (const directories of this.conf.sourceDirs) {
      for (const path of searchChronyDirs(directories, '.sources', files.glob) ?? []) {
        sources.push(...readChronySourceFile(files.readFile(path) ?? ''));
      }
    }
    return sources;
  }

  private declaredSources(): ChronySource[] {
    const sources = [...this.conf.sources];
    const fromDirectories = this.sourceDirSources();
    this.sourceDirDefinitions = new Map(fromDirectories.map((source) => [source.hote, JSON.stringify(source)]));
    for (const source of fromDirectories) {
      if (!sources.some((s) => s.hote === source.hote)) sources.push(source);
    }
    return sources;
  }

  sourceName(address: string): string {
    for (const [name, binding] of this.bindings) if (binding.addresses.has(address)) return name;
    return address;
  }

  unresolvedSources(): number {
    return [...this.bindings.values()].reduce((total, binding) => total + this.missing(binding), 0);
  }

  private missing(binding: NameBinding): number {
    if (binding.source.genre !== 'pool') return binding.addresses.size > 0 ? 0 : 1;
    const most = this.poolSize(binding.source);
    const agent = this.host.ntp();
    const confirmed = [...binding.addresses].filter((address) => (agent.getAssociation(address)?.goodReceived ?? 0) > 0).length;
    return confirmed >= most ? 0 : Math.min(2 * most, MAX_POOL_SOURCES) - binding.addresses.size;
  }

  private poolSize(source: ChronySource): number {
    return Math.min(MAX_POOL_SOURCES, Math.max(1, source.maxsources ?? DEFAULT_POOL_SOURCES));
  }

  private declare(source: ChronySource): readonly string[] {
    if (isValidIPv4(source.hote)) {
      this.installSource(source);
      return [source.hote];
    }
    const known = this.bindings.get(source.hote);
    const binding: NameBinding = { source, addresses: known?.addresses ?? new Set() };
    this.bindings.set(source.hote, binding);
    for (const address of binding.addresses) this.installSource({ ...source, hote: address });
    this.resolution?.forget(source.hote);
    this.resolution?.append({
      name: source.hote,
      wanted: () => (this.bindings.get(source.hote) === binding
        ? Math.min(this.missing(binding), this.room(binding)) : 0),
      install: (address) => this.bind(binding, address),
    });
    return [...binding.addresses];
  }

  private room(binding: NameBinding): number {
    return (binding.source.genre === 'pool' ? this.poolSize(binding.source) : 1) - binding.addresses.size;
  }

  private bind(binding: NameBinding, address: string): boolean {
    if (this.host.ntp().getAssociation(address) !== undefined) return false;
    binding.addresses.add(address);
    this.installSource({ ...binding.source, hote: address });
    return true;
  }

  private withdraw(host: string): void {
    const binding = this.bindings.get(host);
    this.resolution?.forget(host);
    this.bindings.delete(host);
    for (const address of binding?.addresses ?? [host]) this.removeAddress(address);
  }

  private removeAddress(address: string): void {
    this.nts.untrack(address);
    this.host.ntp().removeServer(address);
    if (this.actif) this.syncServerSocket();
  }

  private installSource(source: ChronySource): void {
    const agent = this.host.ntp();
    const existed = agent.getAssociation(source.hote) !== undefined;
    const restored = this.nts.track(source, simulationNowMs(), this.sourceName(source.hote));
    const options = {
      iburst: source.iburst, burst: source.burst, minpoll: source.minpoll, maxpoll: source.maxpoll,
      online: existed ? !source.offline : false, version: source.version as NtpVersion | undefined,
    };
    if (source.genre === 'peer') agent.addPeer(source.hote, source.prefer, source.keyId, options);
    else agent.addServer(source.hote, source.prefer, source.keyId, 'ntp', options);
    agent.setSourceCriteria(source.hote, {
      noselect: source.noselect, trust: source.trust, require: source.require,
      maxDelayMs: source.maxdelay === undefined ? undefined : source.maxdelay * 1000,
      maxDelayRatio: source.maxdelayratio, maxDelayDevRatio: source.maxdelaydevratio,
      minStratum: source.minstratum, pollTarget: source.polltarget, port: source.port ?? restored?.ntpPort,
      presend: source.presend, autoOffline: source.autoOffline, copy: source.copy,
      maxDelayQuant: source.maxdelayquant, filterLength: source.filter, fixedOffsetMs: source.offsetCorrection === undefined ? undefined : source.offsetCorrection * 1000,
      statistics: { minSamples: source.minsamples, maxSamples: source.maxsamples, minDelay: source.mindelay, asymmetry: source.asymmetry },
    });
    if (this.actif) this.syncServerSocket();
    if (!existed && !source.offline) agent.setSourceOnline(source.hote, true);
  }

  /**
   * Charger le fichier de cles sur l'agent.
   *
   * Chez chrony, une cle presente dans le fichier EST une cle de
   * confiance : il n'y a pas de `trusted-key` a cote, comme sur IOS —
   * ecrire la cle dans un fichier que seul root peut lire est la
   * declaration de confiance. Les deux appels vont donc de pair.
   *
   * De meme, chrony n'a **aucun interrupteur global** equivalent a `ntp
   * authenticate` : c'est le `key N` de la ligne `server` qui dit tout.
   * `setAuthenticate(true)` reproduit exactement cela, puisque l'agent
   * n'exige une reponse authentifiee que d'une association qui NOMME une
   * cle — sans `key N`, le drapeau ne change rien.
   */
  reloadKeys(): void {
    this.chargerCles();
    this.nts.reloadKeys();
  }

  private chargerCles(): void {
    const agent = this.host.ntp();
    for (const id of [...agent.getConfig().authKeys.keys()]) {
      agent.removeAuthKey(id);
      agent.removeTrustedKey(id);
    }
    this.cles = { cles: [], refusees: [] };
    if (!this.conf.keyfile) { agent.setAuthenticate(false); return; }
    const texte = this.host.readFile(this.conf.keyfile);
    if (texte === null) { agent.setAuthenticate(false); return; }
    this.cles = parseChronyKeys(texte);
    for (const k of this.cles.cles) {
      agent.addAuthKey(k.id, k.algo, k.cle);
      agent.addTrustedKey(k.id);
    }
    agent.setAuthenticate(this.cles.cles.length > 0);
  }

  private appliquer(): void {
    const agent = this.host.ntp();
    // Les cles AVANT les sources : `addServer(..., keyId)` declenche une
    // interrogation immediate, qui signerait avec une cle pas encore
    // chargee — donc un premier paquet sans condensé, refuse par le
    // serveur pour une raison qui n'existe plus a la seconde suivante.
    this.chargerCles();
    this.nts.apply(this.conf.nts);
    const voulues = new Set<string>();
    const declared = this.declaredSources();
    for (const name of [...this.bindings.keys()]) {
      if (!declared.some((source) => source.hote === name)) this.withdraw(name);
    }
    for (const s of declared) {
      for (const address of this.declare(s)) voulues.add(address);
    }
    // Ce que le fichier ne declare plus doit disparaitre : sans cela un
    // `reload` ne serait qu'un ajout, et retirer une ligne du fichier
    // n'aurait aucun effet.
    for (const ip of [...agent.getConfig().associations.keys()]) {
      if (!voulues.has(ip)) this.removeAddress(ip);
    }
    // `makestep <seuil> <limite>` est un reglage de la DISCIPLINE, pas
    // une commande : il decide a quel ecart chronyd saute au lieu de
    // glisser, et combien de fois. Il etait lu et range sans jamais
    // atteindre le moteur (lot N9).
    agent.setReglagesDiscipline(this.conf.makestep
      ? { seuilSautMs: this.conf.makestep.seuilSec * 1000, limiteSauts: this.conf.makestep.limite, ...this.chronyDiscipline(), reinitialiserAssociationsAuSaut: false }
      : { ...this.chronyDiscipline(), limiteSauts: 0, reinitialiserAssociationsAuSaut: false });
    agent.setSelectionParameters({
      ...DEFAULT_SELECTION_PARAMETERS, ...this.conf.selection,
    });
    agent.getReference().setMaxUpdateSkewPpm(this.conf.maxUpdateSkewPpm ?? 1000);
    agent.getReference().setMaxChange(this.conf.maxChange);
    agent.setLogChangeThreshold(this.conf.logChangeSec);
    agent.setDriftFileWriter(this.conf.driftfile === '' ? null : (frequencyPpm, skewPpm) => this.writeDriftFile(frequencyPpm, skewPpm));
    agent.setServerPort(this.conf.ntpPort);
    const smooth = this.conf.smooth;
    const smoothKey = smooth === null ? '' : `${smooth.maxFrequencyPpm}:${smooth.maxWanderPpm}:${smooth.leapOnly}`;
    if (smoothKey !== this.smoothKey) {
      this.smoothKey = smoothKey;
      agent.setSmoothing(smooth === null ? null : new TimeSmoothing(smooth.maxFrequencyPpm, smooth.maxWanderPpm, smooth.leapOnly));
    }
    agent.setFatalHandler(() => {
      this.stop();
      this.host.daemonExited?.('exit-code');
    });
    this.applyLocal();
    this.manualEnabled = this.conf.manual;
    this.rebuildAccess();
    this.syncServerSocket();
    this.openCommandChannel();
    agent.setClientAdmission((ip) => {
      const address = IPAddress.tryParse(ip);
      return address !== null && this.ntpAccess.isAllowed(address);
    });
    const limit = this.conf.ratelimit;
    agent.setRateLimit(limit === null ? null : { intervalExponent: limit.interval, burst: limit.burst, leakExponent: limit.leak, kod: false });
    agent.setEnabled(true);
  }

  /** Le texte que le paquet Debian depose a l'installation. */
  static confParDefaut(): string { return CHRONY_CONF_DEBIAN; }
}
