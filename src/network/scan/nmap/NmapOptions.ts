import { DEFAULT_TIMING, timingTemplateNamed, type TimingTemplate } from './TimingTemplate';
import { parsePortSpec } from './PortSpec';
import { NMAP_LONG_OPTIONS, NMAP_SHORT_OPTIONS } from './NmapOptionTables';
import { NMAP_DEFAULT_STYLESHEET, NMAP_WEB_STYLESHEET } from './NmapXml';
import type { ScanProbeShape } from '@/network/tcp/TcpStack';
import { IPAddress } from '@/network/core/types';
import { parseScanFlags, type ScanProbeFlags } from './StatelessScans';
import { topPorts, fastPorts } from './ServiceRegistry';
import { MAX_SPEC_HOSTS, type AddrSet } from './TargetSpec';
import {
  ALL_VERSION_INTENSITY, DEFAULT_VERSION_INTENSITY, LIGHT_VERSION_INTENSITY,
} from './ServiceProbes';

function rawOptionsWarning(privileged: boolean): string[] {
  return [
    'You have specified some options that require raw socket access.',
    `These options will not be honored ${privileged
      ? 'for TCP Connect scan' : 'without the necessary privileges'}.`,
  ];
}

const ROOT_PRIVILEGES = 'root privileges.';
const RAW_RESPONSES = '(because we need to read raw responses off the wire)';
const NOT_ROOT_ICMP_WARNING = 'Warning:  You are not root -- using TCP pingscan rather than ICMP';
const DEFAULT_PING_CONNECT_PORTS: readonly number[] = [80, 443];
const DEFAULT_PING_SYN_PORT = 443;
const DEFAULT_PING_ACK_PORT = 80;
const SPOOF_WITH_PING_WARNING = 'WARNING: If -S is being used to fake your source address,'
  + ' you may also have to use -e <interface> and -Pn .  If you are using it to specify'
  + ' your real source address, you can ignore this warning.';
const SPOOF_WITH_CONNECT_WARNING = 'WARNING: -S will only affect the source address used in'
  + ' a connect() scan if you specify one of your own addresses.  Use -sS or another raw'
  + ' scan if you want to completely spoof your source address, but then you need to know'
  + " what you're doing to obtain meaningful results.";

const SOURCE_PORT_CONNECT_WARNING = 'WARNING: -g is incompatible with the'
  + ' default connect() scan (-sT).  Use a raw scan such as -sS if you want'
  + ' to set the source port.';

const ZERO_SOURCE_PORT_WARNING =
  'WARNING: a source port of zero may not work on all systems.';

/**
 * La CHARGE que chaque type de balayage compose, en octets, donc ce que
 * `--mtu` a a decouper : un en-tete TCP sans option pour les balayages
 * qui composent un segment, un en-tete UDP pour `-sU`. Sans `--data`, un
 * vrai nmap n'ajoute aucune donnee derriere.
 */
const TCP_HEADER_BYTES = 20;
const UDP_HEADER_BYTES = 8;

function probePayloadBytes(scanType: ScanType): number {
  return scanType === 'udp' ? UDP_HEADER_BYTES : TCP_HEADER_BYTES;
}

const MAX_PAYLOAD_ALLOWED = 65535 - 60 - 40;
const BIG_PAYLOAD_WARNING =
  'WARNING: Payloads bigger than 1400 bytes may not be sent successfully.';
const DOUBLE_PAYLOAD =
  "Can't use the --data option(s) multiple times, or together.";

function parseHexPayload(spec: string): Uint8Array | null {
  let body = spec;
  if (spec.startsWith('0x')) body = spec.slice(2);
  else if (spec.startsWith('\\x')) body = spec.replace(/[\\xX]/g, '');
  if (body.length === 0 || body.length % 2 !== 0) return null;
  if (!/^[0-9a-fA-F]+$/.test(body)) return null;
  const out = new Uint8Array(body.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(body.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export type DecoySource = { kind: 'me' } | { kind: 'forged'; ip: string };

const MAX_DECOYS = 128;

function randomUnreservedIpv4(): string {
  for (;;) {
    const n = Math.floor(Math.random() * 0x100000000) >>> 0;
    const candidate = IPAddress.fromUint32(n);
    if (!candidate.isReserved()) return candidate.toString();
  }
}

function parseDecoys(spec: string): DecoySource[] {
  const parsed: DecoySource[] = [];
  let sawMe = false;
  for (const raw of spec.split(',')) {
    const entry = raw.trim();
    if (entry.toLowerCase() === 'me') {
      if (sawMe) throw new NmapOptionError(["Can only use 'ME' as a decoy once."]);
      sawMe = true;
      parsed.push({ kind: 'me' });
      continue;
    }
    const random = /^rnd(?::(\d+))?$/i.exec(entry);
    if (random) {
      const howMany = random[1] === undefined ? 1 : Number(random[1]);
      if (howMany < 1) throw new NmapOptionError([`Bad 'rnd' decoy "${entry}"`]);
      if (parsed.length + howMany >= MAX_DECOYS - 1) {
        throw new NmapOptionError([`You are only allowed ${MAX_DECOYS} decoys`
          + ` (if you need more redefine MAX_DECOYS in nmap.h)`]);
      }
      for (let i = 0; i < howMany; i++) {
        parsed.push({ kind: 'forged', ip: randomUnreservedIpv4() });
      }
      continue;
    }
    if (parsed.length >= MAX_DECOYS - 1) {
      throw new NmapOptionError([`You are only allowed ${MAX_DECOYS} decoys`
        + ` (if you need more redefine MAX_DECOYS in nmap.h)`]);
    }
    parsed.push({ kind: 'forged', ip: entry });
  }
  if (!sawMe) {
    const turn = parsed.length === 0 ? 0 : Math.floor(Math.random() * parsed.length);
    parsed.splice(turn, 0, { kind: 'me' });
  }
  return parsed;
}

export type ScanType =
  'tcp' | 'syn' | 'udp' | 'ack' | 'fin' | 'null' | 'xmas' | 'maimon' | 'window';

export type DiscoveryProbeKind =
  'icmp-echo' | 'icmp-timestamp' | 'tcp-syn' | 'tcp-ack' | 'tcp-connect' | 'udp' | 'ip-proto';

export interface DiscoveryProbe {
  kind: DiscoveryProbeKind;
  ports?: readonly number[];
  protocols?: readonly number[];
}

export const DEFAULT_TCP_PROBE_PORT = 80;
export const DEFAULT_UDP_PROBE_PORT = 40125;
export const DEFAULT_PROTO_PROBE_PROTOCOLS: readonly number[] = [1, 2, 4];

const SCAN_TYPE_OPTIONS: Readonly<Record<string, ScanType>> = {
  '-sT': 'tcp', '-sS': 'syn', '-sU': 'udp', '-sA': 'ack', '-sF': 'fin',
  '-sN': 'null', '-sX': 'xmas', '-sM': 'maimon', '-sW': 'window',
};

export interface NmapOptions {
  targets: string[];
  ports?: number[];
  scanType: ScanType;
  pingOnly: boolean;
  skipDiscovery: boolean;
  versionScan: boolean;
  versionIntensity: number;
  ifList: boolean;
  device?: string;
  allPorts: boolean;
  excludedPorts?: ReadonlySet<number>;
  osScan: boolean;
  openOnly: boolean;
  /** `-6` : la cible se resout en IPv6, et le balayage part en IPv6. */
  ipv6: boolean;
  /** `--disable-arp-ping` : plus de decouverte de couche lien, meme sur le segment local. */
  disableArpPing: boolean;
  /** `-R` : resoudre le nom meme d'un hote qui n'a pas repondu. */
  alwaysResolve: boolean;
  /**
   * `--scanflags` : les drapeaux du segment emis. Le balayage de base,
   * lui, garde la LECTURE de la reponse — les deux sont distincts, ce qui
   * est tout l'interet de l'option.
   */
  scanFlags?: ScanProbeFlags;
  /**
   * `--traceroute` : le chemin jusqu'a chaque hote, releve APRES le
   * balayage et avec la sonde qui a fait repondre la cible.
   */
  traceroute: boolean;
  privileged: boolean;
  lateWarnings: string[];
  fatalAfterBanner?: string;
  /**
   * `--packet-trace` : chaque paquet emis et recu par le balayage, dans
   * la forme de `PacketTrace` (`tcpip.cc`). Un balayage CONNECTE ne rend
   * que ses appels `connect()`, parce qu'un vrai `nmap` ne voit pas les
   * paquets que le noyau emet pour lui.
   */
  packetTrace: boolean;
  showReason: boolean;
  noDns: boolean;
  verbose: boolean;
  verbosity: number;
  /**
   * `nmap.cc:1057` : `-d` leve la verbosite ET le niveau de debogage
   * ensemble, et c'est ce niveau qui DEFINIT `packetTrace()`.
   */
  debugLevel: number;
  /**
   * La feuille de style que le XML associe au document, ou `null` quand
   * `--no-stylesheet` la supprime. `XSLStyleSheet()` (`NmapOps.cc:618`)
   * cherche `nmap.xsl` sur le disque et retombe sur l'URL relative
   * lorsqu'il ne l'y trouve pas — ce qui est toujours le cas ici.
   */
  stylesheet: string | null;
  /**
   * Ce que le balayage COMPOSE dans sa sonde au lieu de laisser la pile
   * le decider : `-g`/`--source-port`, `--ttl` et `--badsum`. Absent
   * quand aucune des trois n'est demandee, et — surtout — absent aussi
   * sous un balayage CONNECTE, ou `connect()` compose le paquet a la
   * place de nmap (`nmap.cc:1833`).
   */
  probeShape?: ScanProbeShape;
  /**
   * `-D` : les sources dont partiront les sondes, dans l'ordre, la vraie
   * a sa place. Absent quand l'option n'est pas demandee, et absent aussi
   * sous un balayage CONNECTE, qui ne compose pas ses paquets.
   */
  decoys?: DecoySource[];
  /**
   * Ce que nmap ecrit AVANT sa banniere : les avertissements des options
   * qu'il accepte sans pouvoir les honorer.
   */
  warnings: string[];
  outputNormal?: string;
  outputGreppable?: string;
  outputXml?: string;
  inputFile?: string;
  excludeFile?: string;
  excludeSpecs?: string[];
  randomTargets?: number;
  excluded?: AddrSet;
  discovery?: readonly DiscoveryProbe[];
  listScan: boolean;
  timing: TimingTemplate;
}

/**
 * Ce que l'analyseur rend quand il refuse : la ou les lignes a ecrire, et
 * rien d'autre. Un refus d'option n'est pas un balayage rate, c'est un
 * balayage qui n'a pas eu lieu.
 */
export class NmapOptionError extends Error {
  constructor(readonly lines: string[]) {
    super(lines.join('\n'));
    this.name = 'NmapOptionError';
  }
}

/**
 * Une option qui REND un texte et n'entreprend aucun balayage : `-h` sort
 * l'usage et `-V` la version, chacune suivie d'`exit(0)` sur une vraie
 * machine (`nmap.cc:1091` et `1420`). Elles sont implantees plutot que
 * refusees parce que le message de refus RENVOIE a `nmap -h` : le laisser
 * pointer vers une option qui repond « non implantee » serait une
 * impasse.
 */
export class NmapImmediateOutput extends Error {
  constructor(readonly text: string) {
    super(text);
    this.name = 'NmapImmediateOutput';
  }
}

export const NMAP_VERSION = '7.94';

export const NMAP_USAGE = `Nmap ${NMAP_VERSION} ( https://nmap.org )\n`
  + 'Usage: nmap [Scan Type(s)] [Options] {target specification}';

/**
 * `nmap.cc:2891` : `"%s version %s ( %s )"`. Les lignes `Platform:` et
 * `Compiled with:` qui suivent decrivent une construction qui n'existe
 * pas ici, donc elles sont OMISES plutot qu'inventees.
 */
export const NMAP_VERSION_TEXT = `Nmap version ${NMAP_VERSION} ( https://nmap.org )`;

export const NMAP_BANNER = `Starting Nmap ${NMAP_VERSION} ( https://nmap.org )`;

const UNKNOWN_TAIL = 'See the output of nmap -h for a summary of options.';

/**
 * `-r` ne regle qu'un ordre de tirage des ports. Ce simulateur n'en tire
 * aucun : son effet observable est DEJA atteint, donc l'accepter sans
 * rien changer est exact, la ou le refuser annoncerait un manque qui
 * n'existe pas.
 */
function acceptedWithoutEffect(arg: string): boolean {
  return arg === '-r';
}

const UNKNOWN_TIMING_MODE = 'Unknown timing mode (-T argument).  Use either "Paranoid", "Sneaky", "Polite",'
  + ' "Normal", "Aggressive", "Insane" or a number from 0 (Paranoid) to 5 (Insane)';

const PING_TYPE_NAMES: Readonly<Record<string, DiscoveryProbeKind>> = {
  E: 'icmp-echo', I: 'icmp-echo', S: 'tcp-syn', A: 'tcp-ack', T: 'tcp-ack',
  U: 'udp', O: 'ip-proto', P: 'icmp-timestamp',
};

const SINGLE_USE_MESSAGE: Readonly<Record<string, string>> = {
  S: 'Only one -PS option is allowed. Combine port ranges with commas.',
  A: 'Only one -PA or -PB option is allowed. Combine port ranges with commas.',
  U: 'Only one -PU option is allowed. Combine port ranges with commas.',
};

const DEPRECATED_PING_FORMS: Readonly<Record<string, string>> = {
  I: '-PE', T: '-PA',
};

const UNBUILDABLE_PING_FORMS: Readonly<Record<string, string>> = {
  M: 'an ICMP address-mask request (type 17)',
  Y: 'an SCTP INIT chunk',
};

function parseProtocolList(spec: string): number[] | null {
  const out: number[] = [];
  for (const item of spec.split(',')) {
    if (item.includes('-')) {
      const [lowText, highText] = item.split('-');
      const low = Number(lowText);
      const high = Number(highText);
      if (!Number.isInteger(low) || !Number.isInteger(high)) return null;
      if (low < 0 || high > 255 || low > high) return null;
      for (let p = low; p <= high; p++) out.push(p);
      continue;
    }
    const proto = Number(item);
    if (!Number.isInteger(proto) || proto < 0 || proto > 255) return null;
    out.push(proto);
  }
  return out.length > 0 ? out : null;
}

function applyDiscoveryOption(
  arg: string, plan: DiscoveryProbe[], warnings: string[],
): void {
  const suffix = arg.slice(2);
  if (suffix === '') {
    warnings.push('WARNING: The -P option is deprecated. Use -PE instead.');
    plan.push({ kind: 'icmp-echo' });
    return;
  }
  const letter = suffix[0];
  const rest = suffix.slice(1);

  if (letter === 'R') {
    warnings.push('The -PR option is deprecated.'
      + ' ARP scan is always done when possible.');
    return;
  }
  const unbuildable = UNBUILDABLE_PING_FORMS[letter];
  if (unbuildable !== undefined) {
    throw new NmapOptionError([`nmap: option -P${letter}: this simulator cannot`
      + ` build ${unbuildable}`]);
  }
  const kind = PING_TYPE_NAMES[letter];
  if (kind === undefined) throw new NmapOptionError([`Unknown -P option -P${suffix}.`]);

  const deprecated = DEPRECATED_PING_FORMS[letter];
  if (deprecated !== undefined) {
    warnings.push(`WARNING: The -P${letter} option is deprecated.`
      + ` Use ${deprecated} instead.`);
  }
  const single = SINGLE_USE_MESSAGE[letter];
  if (single !== undefined && plan.some((probe) => probe.kind === kind)) {
    throw new NmapOptionError([single]);
  }

  if (kind === 'icmp-echo' || kind === 'icmp-timestamp') {
    if (rest !== '') throw new NmapOptionError([`Unknown -P option -P${suffix}.`]);
    plan.push({ kind });
    return;
  }
  if (kind === 'ip-proto') {
    const protocols = rest === ''
      ? DEFAULT_PROTO_PROBE_PROTOCOLS : parseProtocolList(rest);
    if (protocols === null) {
      throw new NmapOptionError([`Bogus argument to -PO: ${rest}`]);
    }
    plan.push({ kind, protocols });
    return;
  }
  const fallback = kind === 'udp' ? DEFAULT_UDP_PROBE_PORT : DEFAULT_TCP_PROBE_PORT;
  let ports: number[];
  if (rest === '') {
    ports = [fallback];
  } else {
    try {
      ports = parsePortSpec(rest);
    } catch {
      ports = [];
    }
    if (ports.length === 0) {
      throw new NmapOptionError([`Bogus argument to -P${letter}: ${rest}`]);
    }
  }
  plan.push({ kind, ports });
}

function refuseUnknown(arg: string): never {
  const name = arg.startsWith('--')
    ? `nmap: unrecognized option '${arg}'`
    : `nmap: invalid option -- '${arg.slice(1, 2)}'`;
  throw new NmapOptionError([name, UNKNOWN_TAIL]);
}

function refuseUnimplemented(name: string): never {
  throw new NmapOptionError(
    [`nmap: option ${name}: is not implemented in this simulator`]);
}

/**
 * Un argument commencant par un tiret que l'analyseur n'a pas reconnu.
 * Trois issues, comme pour `curl` : connue de `nmap` et non implantee ici
 * — refus nommant le simulateur, puisqu'aucun vrai `nmap` n'est jamais
 * dans cette situation et que repondre « inconnue » serait un second
 * mensonge ; inexistante — le message de `nmap` ; acceptee sans effet
 * pour une raison ecrite.
 *
 * Le refus etant immediat, la valeur d'une option a valeur n'est jamais
 * atteinte, donc jamais rangee dans les cibles : c'est ce qui faisait
 * balayer `100` comme une machine sous `nmap --max-rate 100 <cible>`.
 */
function refuseUnrecognized(arg: string): void {
  if (acceptedWithoutEffect(arg)) return;

  if (arg.startsWith('--')) {
    const name = arg.slice(2).split('=', 1)[0];
    if (!NMAP_LONG_OPTIONS.has(name)) refuseUnknown(arg);
    refuseUnimplemented(`--${name}`);
  }

  const letter = arg[1];
  if (!NMAP_SHORT_OPTIONS.has(letter)) refuseUnknown(arg);
  refuseUnimplemented(`-${letter}`);
}

function mergedPorts(...lists: ReadonlyArray<readonly number[] | undefined>): number[] {
  return [...new Set(lists.flatMap((list) => list ?? []))];
}

function discoveryPlanFor(
  explicit: readonly DiscoveryProbe[], privileged: boolean, warnings: string[],
): DiscoveryProbe[] {
  if (explicit.length === 0) {
    return privileged
      ? [
        { kind: 'icmp-echo' },
        { kind: 'tcp-syn', ports: [DEFAULT_PING_SYN_PORT] },
        { kind: 'tcp-ack', ports: [DEFAULT_PING_ACK_PORT] },
        { kind: 'icmp-timestamp' },
      ]
      : [{ kind: 'tcp-connect', ports: DEFAULT_PING_CONNECT_PORTS }];
  }
  if (privileged) return [...explicit];
  const synOf = (plan: readonly DiscoveryProbe[]) => plan.find((probe) => probe.kind === 'tcp-syn');
  let plan = [...explicit];
  if (plan.some((probe) => probe.kind === 'icmp-echo' || probe.kind === 'icmp-timestamp')) {
    warnings.push(NOT_ROOT_ICMP_WARNING);
    plan = plan.filter((probe) => probe.kind !== 'icmp-echo' && probe.kind !== 'icmp-timestamp');
    if (synOf(plan) === undefined) plan.push({ kind: 'tcp-syn', ports: [DEFAULT_TCP_PROBE_PORT] });
  }
  const ack = plan.find((probe) => probe.kind === 'tcp-ack');
  const syn = synOf(plan);
  const rest = plan.filter((probe) => probe.kind !== 'tcp-syn' && probe.kind !== 'tcp-ack');
  if (syn === undefined && ack === undefined) return rest;
  return [{ kind: 'tcp-connect', ports: mergedPorts(syn?.ports, ack?.ports) }, ...rest];
}

function quitting(warnings: readonly string[], ...lines: string[]): never {
  throw new NmapOptionError([...warnings, ...lines, 'QUITTING!']);
}

export function parseNmapArgs(args: string[], privileged: boolean): NmapOptions {
  const targets: string[] = [];
  let ports: number[] | undefined;
  let scanType: ScanType = 'tcp';
  let scanTypeGiven = false;
  let scanFlags: ScanProbeFlags | undefined;
  let pingOnly = false;
  let skipDiscovery = false;
  let versionScan = false;
  let versionIntensity = DEFAULT_VERSION_INTENSITY;
  let ifList = false;
  let device: string | undefined;
  let allPorts = false;
  let excludedPorts: Set<number> | undefined;
  let osScan = false;
  let openOnly = false;
  let ipv6 = false;
  let disableArpPing = false;
  let alwaysResolve = false;
  let traceroute = false;
  let packetTrace = false;
  let debugLevel = 0;
  let showReason = false;
  let noDns = false;
  let verbosity = 0;
  let outputNormal: string | undefined;
  let outputGreppable: string | undefined;
  let outputXml: string | undefined;
  let stylesheet: string | null = NMAP_DEFAULT_STYLESHEET;
  let sourcePort: number | undefined;
  let probeTtl: number | undefined;
  let badChecksum = false;
  let fragmentMtu = 0;
  let decoySpec: DecoySource[] | undefined;
  let spoofSource: string | undefined;
  let inputFile: string | undefined;
  let excludeFile: string | undefined;
  let excludeSpecs: string[] | undefined;
  let randomTargets: number | undefined;
  let extraPayload: Uint8Array | undefined;
  const warnings: string[] = [];
  const discovery: DiscoveryProbe[] = [];
  let listScan = false;
  let timing = DEFAULT_TIMING;
  let advanced = false;
  let privilegeOverride: boolean | undefined;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];

    if (a === '-p' && args[i + 1] !== undefined) { ports = parsePortSpec(args[++i]); continue; }
    if (a === '-p-') { ports = parsePortSpec('-'); continue; }
    if (a.startsWith('-p')) { ports = parsePortSpec(a.slice(2)); continue; }

    if (a.startsWith('-T') || a === '--timing' || a.startsWith('--timing=')) {
      const attached = a.startsWith('-T') ? a.slice(2) : a.slice('--timing='.length);
      const spec = attached !== '' ? attached : args[++i];
      if (spec === undefined) {
        throw new NmapOptionError([
          a === '--timing' ? "nmap: option '--timing' requires an argument" : "nmap: option requires an argument -- 'T'",
          UNKNOWN_TAIL,
        ]);
      }
      const template = timingTemplateNamed(spec);
      if (template === null) quitting(warnings, UNKNOWN_TIMING_MODE);
      timing = template;
      continue;
    }
    if (a === '-F') { ports = fastPorts(); continue; }
    if (a === '--top-ports' && args[i + 1] !== undefined) {
      ports = topPorts(Number(args[++i]) || 0);
      continue;
    }

    const chosen = SCAN_TYPE_OPTIONS[a];
    if (chosen) { scanType = chosen; scanTypeGiven = true; continue; }

    if (a === '--scanflags' && args[i + 1] !== undefined) {
      const parsed = parseScanFlags(args[++i]);
      if (!parsed) {
        throw new NmapOptionError(['--scanflags option must be a number between 0'
          + ' and 255 (inclusive) or a string like "URGPSHFIN".']);
      }
      scanFlags = parsed;
      continue;
    }

    if (a === '-sL') { listScan = true; continue; }
    if (a === '-sn' || a === '-sP') { pingOnly = true; continue; }
    if (a === '-Pn' || a === '-P0' || a === '-PN' || a === '-PD') {
      skipDiscovery = true;
      continue;
    }
    if (a.startsWith('-P')) {
      applyDiscoveryOption(a, discovery, warnings);
      continue;
    }

    if (a === '-sV') { versionScan = true; continue; }
    if (a === '--iflist') { ifList = true; continue; }
    if (a === '--allports') { allPorts = true; continue; }
    if (a === '--exclude-ports' && args[i + 1] !== undefined) {
      if (excludedPorts !== undefined) {
        throw new NmapOptionError(['Only 1 --exclude-ports option allowed,'
          + ' separate multiple ranges with commas.']);
      }
      excludedPorts = new Set(parsePortSpec(args[++i]));
      continue;
    }
    if (a === '-e' && args[i + 1] !== undefined) { device = args[++i]; continue; }
    if (a === '--version-intensity' && args[i + 1] !== undefined) {
      versionIntensity = Number(args[++i]);
      if (!Number.isInteger(versionIntensity)
        || versionIntensity < 0 || versionIntensity > ALL_VERSION_INTENSITY) {
        throw new NmapOptionError(
          [`version-intensity must be between 0 and ${ALL_VERSION_INTENSITY}`]);
      }
      continue;
    }
    if (a === '--version-light') { versionIntensity = LIGHT_VERSION_INTENSITY; continue; }
    if (a === '--version-all') { versionIntensity = ALL_VERSION_INTENSITY; continue; }
    if (a === '-O') { osScan = true; continue; }
    if (a === '-A') { versionScan = true; advanced = true; continue; }
    if (a === '--privileged') { privilegeOverride = true; continue; }
    if (a === '--unprivileged') { privilegeOverride = false; continue; }
    if (a === '--traceroute') { traceroute = true; continue; }
    if (a === '--packet-trace') { packetTrace = true; continue; }

    if (a === '--open') { openOnly = true; continue; }
    if (a === '--reason') { showReason = true; continue; }
    if (a === '-n') { noDns = true; continue; }
    // `nmap.cc:1057` : `-d` leve la verbosite ET le niveau de debogage
    // ENSEMBLE — `o.debugging = o.verbose = box(0, 10, i)` pour `-dN`,
    // les deux incrementes d'un cran par `d` supplementaire sinon.
    const debug = /^-d(\d+|d*)$/.exec(a);
    if (debug) {
      const arg = debug[1];
      debugLevel = /^\d+$/.test(arg)
        ? Math.min(10, Number(arg))
        : Math.min(10, debugLevel + 1 + arg.length);
      verbosity = /^\d+$/.test(arg) ? debugLevel : Math.min(10, verbosity + 1 + arg.length);
      continue;
    }
    const verboseOption = /^-v(\d+|v*)$/.exec(a);
    if (verboseOption) {
      const arg = verboseOption[1];
      verbosity = /^\d+$/.test(arg) ? Math.min(10, Number(arg)) : Math.min(10, verbosity + 1 + arg.length);
      continue;
    }

    if (a === '-oN' && args[i + 1] !== undefined) { outputNormal = args[++i]; continue; }
    if (a === '-oG' && args[i + 1] !== undefined) { outputGreppable = args[++i]; continue; }
    if (a === '-oX' && args[i + 1] !== undefined) { outputXml = args[++i]; continue; }
    // `nmap.cc:918` : `-oA` ecrit TROIS fichiers, `.nmap`, `.gnmap` et
    // `.xml`.
    if (a === '-oA' && args[i + 1] !== undefined) {
      const base = args[++i];
      outputNormal = `${base}.nmap`;
      outputGreppable = `${base}.gnmap`;
      outputXml = `${base}.xml`;
      continue;
    }
    // `nmap.cc:1082` : `-f` AJOUTE huit, donc `-f -f` vaut `-ff`, que la
    // forme longue ecrit d'un coup (`nmap.cc:961`).
    if (a === '-f') { fragmentMtu += 8; continue; }
    if (a === '-ff' || a === '--ff') { fragmentMtu += 16; continue; }
    // `nmap.cc:969` : `--mtu` POSE la valeur, et le champ « fragment
    // offset » comptant par huit octets, une valeur qui n'en est pas un
    // multiple ne serait pas representable.
    if (a === '--mtu' && args[i + 1] !== undefined) {
      fragmentMtu = Number(args[++i]);
      if (!Number.isInteger(fragmentMtu) || fragmentMtu <= 0 || fragmentMtu % 8 !== 0) {
        throw new NmapOptionError(['Data payload MTU must be >0 and multiple of 8']);
      }
      continue;
    }
    if (a === '--data' && args[i + 1] !== undefined) {
      if (extraPayload !== undefined) throw new NmapOptionError([DOUBLE_PAYLOAD]);
      const parsed = parseHexPayload(args[++i]);
      if (parsed === null) throw new NmapOptionError(['Invalid hex string specified']);
      extraPayload = parsed;
      if (extraPayload.length > 1400) warnings.push(BIG_PAYLOAD_WARNING);
      continue;
    }
    if (a === '--data-string' && args[i + 1] !== undefined) {
      if (extraPayload !== undefined) throw new NmapOptionError([DOUBLE_PAYLOAD]);
      const text = args[++i];
      if (text.length > MAX_PAYLOAD_ALLOWED) {
        throw new NmapOptionError(
          [`string length must be between 0 and ${MAX_PAYLOAD_ALLOWED}`]);
      }
      extraPayload = new TextEncoder().encode(text);
      if (extraPayload.length > 1400) warnings.push(BIG_PAYLOAD_WARNING);
      continue;
    }
    if (a === '--data-length' && args[i + 1] !== undefined) {
      if (extraPayload !== undefined) throw new NmapOptionError([DOUBLE_PAYLOAD]);
      const length = Number(args[++i]);
      if (!Number.isInteger(length) || length < 0 || length > MAX_PAYLOAD_ALLOWED) {
        throw new NmapOptionError(
          [`data-length must be between 0 and ${MAX_PAYLOAD_ALLOWED}`]);
      }
      if (length > 1400) warnings.push(BIG_PAYLOAD_WARNING);
      extraPayload = new Uint8Array(length);
      for (let b = 0; b < length; b++) extraPayload[b] = Math.floor(Math.random() * 256);
      continue;
    }
    if (a === '-iL' && args[i + 1] !== undefined) {
      if (inputFile !== undefined) {
        throw new NmapOptionError(['Only one input filename allowed']);
      }
      inputFile = args[++i];
      if (inputFile === '-') refuseUnimplemented('-iL -');
      continue;
    }
    if (a === '-iR' && args[i + 1] !== undefined) {
      const spec = args[++i];
      if (!/^\d+$/.test(spec)) {
        throw new NmapOptionError(['ERROR: -iR argument must be the maximum number'
          + ' of random IPs you wish to scan (use 0 for unlimited)']);
      }
      randomTargets = Number(spec);
      if (randomTargets === 0 || randomTargets > MAX_SPEC_HOSTS) {
        throw new NmapOptionError([`nmap: -iR is bounded to ${MAX_SPEC_HOSTS}`
          + ' addresses in this simulator, which has no unlimited scan to run.']);
      }
      continue;
    }
    if (a === '--exclude' && args[i + 1] !== undefined) {
      excludeSpecs = [...(excludeSpecs ?? []), ...args[++i].split(',')];
      continue;
    }
    if (a === '--excludefile' && args[i + 1] !== undefined) {
      excludeFile = args[++i];
      continue;
    }
    if (a === '-D' && args[i + 1] !== undefined) {
      decoySpec = parseDecoys(args[++i]);
      continue;
    }
    if (a === '-S' && args[i + 1] !== undefined) {
      if (spoofSource !== undefined) {
        throw new NmapOptionError(['You can only use the source option once!'
          + '  Use -D <decoy1> -D <decoy2> etc. for decoys']);
      }
      spoofSource = args[++i];
      continue;
    }
    if (a === '--badsum') { badChecksum = true; continue; }
    if ((a === '-g' || a === '--source-port') && args[i + 1] !== undefined) {
      sourcePort = Number(args[++i]);
      if (!Number.isInteger(sourcePort) || sourcePort < 0 || sourcePort > 65535) {
        throw new NmapOptionError(
          ['Invalid source port number, must be a number between 0 and 65535.']);
      }
      if (sourcePort === 0) warnings.push(ZERO_SOURCE_PORT_WARNING);
      continue;
    }
    // `nmap.cc:750` : hors de [0, 255] c'est un `fatal`, donc aucun
    // balayage n'a lieu.
    if (a === '--ttl' && args[i + 1] !== undefined) {
      probeTtl = Number(args[++i]);
      if (!Number.isInteger(probeTtl) || probeTtl < 0 || probeTtl > 255) {
        throw new NmapOptionError(
          ['ttl option must be a number between 0 and 255 (inclusive)']);
      }
      continue;
    }
    if (a === '--no-stylesheet') { stylesheet = null; continue; }
    if (a === '--webxml') { stylesheet = NMAP_WEB_STYLESHEET; continue; }
    if (a === '--stylesheet' && args[i + 1] !== undefined) {
      stylesheet = args[++i];
      continue;
    }

    if (a === '-6') { ipv6 = true; continue; }
    if (a === '--disable-arp-ping' || a === '--send-ip') { disableArpPing = true; continue; }
    if (a === '-R') { alwaysResolve = true; continue; }
    if (a === '-h' || a === '--help') throw new NmapImmediateOutput(NMAP_USAGE);
    if (a === '-V' || a === '--version') throw new NmapImmediateOutput(NMAP_VERSION_TEXT);
    if (a.startsWith('-')) { refuseUnrecognized(a); continue; }

    targets.push(a);
  }

  const isRoot = privilegeOverride ?? privileged;
  if (advanced && isRoot) { osScan = true; traceroute = true; }
  if (!scanTypeGiven) scanType = isRoot ? 'syn' : 'tcp';
  const plan = skipDiscovery ? [] : discoveryPlanFor(discovery, isRoot, warnings);

  if (spoofSource !== undefined && !skipDiscovery) warnings.push(SPOOF_WITH_PING_WARNING);
  if (spoofSource !== undefined && scanType === 'tcp') warnings.push(SPOOF_WITH_CONNECT_WARNING);
  if (!isRoot) {
    if (plan.some((probe) => probe.kind === 'udp')) {
      quitting(warnings, `Sorry, UDP Ping (-PU) only works if you are root ${RAW_RESPONSES}`);
    }
    if (plan.some((probe) => probe.kind === 'ip-proto')) {
      quitting(warnings, `Sorry, IPProto Ping (-PO) only works if you are root ${RAW_RESPONSES}`);
    }
    if (scanType !== 'tcp') quitting(warnings, `You requested a scan type which requires ${ROOT_PRIVILEGES}`);
    if (decoySpec !== undefined) quitting(warnings, `Sorry, but decoys (-D) require ${ROOT_PRIVILEGES}`);
    if (fragmentMtu > 0) quitting(warnings, `Sorry, but fragscan requires ${ROOT_PRIVILEGES}`);
    if (osScan) quitting(warnings, `TCP/IP fingerprinting (for OS scan) requires ${ROOT_PRIVILEGES}`);
  }

  // `NmapOps.h:127` : `packetTrace()` rend vrai des le niveau de
  // debogage 3, que `--packet-trace` ait ete ecrit ou non.
  if (debugLevel >= 3) packetTrace = true;

  // `send_frag_ip_packet` (`libnetutil/netutil.cc:2748`) : une charge deja
  // plus petite que la MTU demandee part ENTIERE, et le dit. Un vrai nmap
  // l'ecrit par paquet, depuis la fonction d'emission ; ici la sonde a la
  // meme taille pour tous les ports d'un balayage, donc la repeter par
  // port enfouirait le rapport sans rien apprendre de plus.
  const lateWarnings: string[] = [];
  const payload = probePayloadBytes(scanType) + (extraPayload?.length ?? 0);
  if (fragmentMtu > 0 && payload <= fragmentMtu) {
    lateWarnings.push(`Warning: fragmentation (mtu=${fragmentMtu}) requested but`
      + ` the payload is too small already (${payload})`);
    fragmentMtu = 0;
  }

  const shapesTheProbe = badChecksum || sourcePort !== undefined
    || probeTtl !== undefined || fragmentMtu > 0
    || spoofSource !== undefined || decoySpec !== undefined
    || extraPayload !== undefined;
  const connectScan = scanType === 'tcp';
  if (sourcePort !== undefined && connectScan) {
    warnings.push(SOURCE_PORT_CONNECT_WARNING);
  }
  const fatalAfterBanner = traceroute && !isRoot ? 'Traceroute has to be run as root' : undefined;
  if ((shapesTheProbe || scanFlags !== undefined) && connectScan) {
    lateWarnings.push(...rawOptionsWarning(isRoot));
  }
  const probeShape: ScanProbeShape | undefined =
    (shapesTheProbe || device !== undefined) && !connectScan
      ? {
        sourcePort, ttl: probeTtl, badChecksum, sourceIp: spoofSource,
        payload: extraPayload, iface: device,
        fragmentMtu: fragmentMtu > 0 ? fragmentMtu : undefined,
      }
      : undefined;
  const decoys = shapesTheProbe && !connectScan ? decoySpec : undefined;

  return {
    targets, ports, scanType, scanFlags: connectScan ? undefined : scanFlags,
    pingOnly, skipDiscovery, versionScan,
    versionIntensity, ifList, device, allPorts, excludedPorts,
    osScan, openOnly, ipv6, disableArpPing, alwaysResolve, traceroute, packetTrace,
    showReason, noDns, verbose: verbosity > 0, verbosity, debugLevel, stylesheet, probeShape, decoys, warnings,
    lateWarnings, privileged: isRoot,
    ...(fatalAfterBanner === undefined ? {} : { fatalAfterBanner }),
    outputNormal, outputGreppable, outputXml,
    inputFile, excludeFile, excludeSpecs, randomTargets, listScan, timing,
    ...(plan.length > 0 ? { discovery: plan } : {}),
  };
}
