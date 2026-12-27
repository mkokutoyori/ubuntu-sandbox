import { simulationNowMs } from '@/network/core/SystemClock';

import { yieldWhenSliceIsSpent } from '@/events/CooperativeYield';
import type { DiscoveryProbe, NmapOptions, ScanType } from './NmapOptions';
import { PathClock } from '@/network/core/time/PathClock';
import { OS_CLASS_BY_NAME, initialTtlOf, type OsClassRecord } from './NmapProbes';
import { IPAddress } from '@/network/core/types';
import type { TcpWireOutcome } from '@/network/tcp/types';
import type { ScanProbeShape } from '@/network/tcp/TcpStack';
import { topPorts, serviceName, DEFAULT_TOP_COUNT } from './ServiceRegistry';
import type { ScanProbeFlags, ScanVerdict, StatelessScanKind } from './StatelessScans';
import type { ServiceIdentification } from './ServiceProbes';
import {
  ARP_PING_PHASE, IP_PING_PHASE, ND_PING_PHASE, SCAN_PHASE_NAME, type ScanPhase,
} from './ScanPhases';
import {
  chooseTraceProbe, type HostTrace, type TraceCandidate, type TraceHop,
} from './Traceroute';
import { addrSetContains, enumerateTargets } from './TargetSpec';
import { versionScanExcludes } from './ServiceProbes';
import {
  traceConnectLine, traceFrameLine, type TraceDirection,
} from './PacketTrace';
import type { EthernetFrame } from '@/network/core/types';
import {
  adjustTimeouts, isMeasured, unmeasured, unmeasuredLink, UNMEASURED, type TimeoutInfo,
} from './TimeoutInfo';
import { newHostTimeline, scanDurationMs, type HostTimeline } from './ScanTimeline';
import { UltraScanBasePorts, scanProbeSourcePort } from './UltraScanBasePorts';

const STATELESS_KINDS: Readonly<Partial<Record<ScanType, StatelessScanKind>>> = {
  syn: 'syn', ack: 'ack', fin: 'fin', null: 'null',
  xmas: 'xmas', maimon: 'maimon', window: 'window',
};

function statelessKindOf(scanType: ScanType): StatelessScanKind | undefined {
  return STATELESS_KINDS[scanType];
}

export type PortState = 'open' | 'closed' | 'filtered' | 'open|filtered' | 'unfiltered';

export interface UdpVerdict {
  state: 'open' | 'closed' | 'filtered' | 'open|filtered';
  replyTtl?: number;
  reason?: string;
  reasonFrom?: string;
}

export interface HostState {
  ip: string;
  hostname?: string;
  up: boolean;
  poweredOff?: boolean;
  interfaceDown?: boolean;
  osHint?: string;
  latencyMs?: number;
  mac?: string;
  reason?: string;
  /**
   * Le port qui a fait repondre l'hote, quand c'est une sonde TCP qui a
   * repondu. `--traceroute` le lit pour nommer sa propre sonde, comme
   * `get_probe` lit `target->pingprobe`.
   */
  reasonPort?: number;
  /**
   * Le TTL de la reponse de decouverte. `--reason` l'ecrit apres la
   * raison (`output.cc:1457`) ; une reponse ARP n'en porte aucun.
   */
  replyTtl?: number;
}

export interface ResolvedTarget {
  ip: string;
  hostname?: string;
}

export interface HostProbes {
  nowMs?(): number;
  /** Name to address. A lookup, never a liveness test. */
  resolveTarget(target: string): ResolvedTarget | null | Promise<ResolvedTarget | null>;
  /** Time passing while the engine waits for answers before it retransmits. */
  pause?(seconds: number): Promise<void>;
  /** Emits the discovery probes and reports what came back. */
  hostState(
    target: ResolvedTarget, discovery: readonly DiscoveryProbe[] | undefined, sourcePort: number,
  ): Promise<HostState>;
  /**
   * La decouverte de couche lien d'une cible du MEME segment — ARP en
   * IPv4, decouverte de voisin en IPv6. Les TROIS issues sont distinctes
   * et le rester importe : `null` veut dire que la cible n'est pas sur ce
   * segment, donc que les sondes IP reprennent la main ; `mac: null` veut
   * dire qu'elle y est et n'a pas repondu, donc qu'elle est absente.
   */
  linkDiscovery?(
    ip: string,
  ): { mac: string | null; reason: string; rttMs?: number } | null;
  /**
   * Le nom d'une adresse. `nmap` le demande pour tout hote trouve VIVANT,
   * et `-R` l'etend a ceux qui ne repondent pas.
   */
  reverseName?(ip: string): Promise<string | null>;
  /**
   * `-O` is a phase of its own on a real nmap (FPEngine), run after the
   * port scan and independent of host discovery — so it still fingerprints
   * under `-Pn`, where no discovery probe was ever sent.
   */
  fingerprint?(ip: string): Promise<string | undefined>;
  tcpOutcome(ip: string, port: number): TcpWireOutcome;
  /**
   * Les balayages qui n'ouvrent rien : SYN, ACK, FIN, NULL, Xmas, Maimon,
   * fenetre. `kind` decide la LECTURE de la reponse, `flags` ce qui est
   * EMIS — les deux se separent des que `--scanflags` compose le segment.
   */
  statelessOutcome?(
    ip: string, port: number, kind: StatelessScanKind, flags?: ScanProbeFlags,
    shape?: ScanProbeShape,
  ): ScanVerdict;
  udpState(
    ip: string, port: number, shape: ScanProbeShape & { readonly sourcePort: number },
  ): UdpVerdict;
  banner(
    ip: string, port: number, intensity: number,
  ): ServiceIdentification | null;
  /**
   * `Target::directlyConnected()` : une cible du meme segment est a une
   * distance connue de 1, et `traceroute_direct` (`traceroute.cc:1461`)
   * n'emet alors AUCUNE sonde.
   */
  directlyConnected?(ip: string): boolean;
  routesViaLoopback?(ip: string): boolean;
  /** La marche par duree de vie limitee, celle de la machine. */
  tracePath?(ip: string): Promise<Array<{
    ttl: number; ip?: string; rttMs?: number;
  }>>;
  /**
   * Ce que la machine met sur le fil et en retire, pour `--packet-trace`.
   * Rend de quoi se desabonner : la trace ne dure que le balayage.
   */
  observeWire?(
    sink: (direction: TraceDirection, frame: EthernetFrame) => void,
  ): () => void;
}

/**
 * Ce que `--packet-trace` accumule pendant un balayage : les cibles que
 * le filtre laisse passer, les lignes deja rendues, et l'horloge depuis
 * le demarrage que chaque ligne porte.
 */
export interface TraceContext {
  readonly targets: Set<string>;
  readonly lines: string[];
  elapsed(): number;
  /**
   * Un balayage CONNECTE ne montre pas ses paquets : `connect()` laisse
   * le noyau les emettre, donc un vrai `nmap` ne les voit pas passer et
   * n'ecrit que ses lignes `CONN`.
   */
  readonly connectScan: boolean;
}

export const TCP_SCAN_REASON: Readonly<Record<TcpWireOutcome, string>> = {
  open: 'syn-ack',
  refused: 'conn-refused',
  prohibited: 'admin-prohibited',
  timeout: 'no-response',
  unreachable: 'net-unreach',
  'host-unreachable': 'host-unreach',
};

export interface PortResult {
  port: number;
  protocol: 'tcp' | 'udp';
  state: PortState;
  service: string;
  version?: string;
  serviceInfo?: Pick<ServiceIdentification, 'ostype' | 'devicetype' | 'cpes'>;
  reason: string;
  replyTtl?: number;
  reasonFrom?: string;
}

/**
 * Ce que `get_state_reason_summary` (`portreasons.cc:369`) rend : les
 * ports replies regroupes par etat, puis par RAISON et par protocole.
 * Garder la raison n'est pas un detail de XML — `output.cc:594` l'ecrit
 * dans la ligne humaine aussi, et c'est la seule moitie qui diagnostique,
 * un port muet et un port qui repond RST n'ayant pas la meme cause.
 */
export interface NotShownGroup {
  state: PortState;
  protocol: 'tcp' | 'udp';
  reason: string;
  ports: number[];
}

export interface NotShown {
  count: number;
  /**
   * Les etats, du plus peuple au moins peuple, et dans chacun les raisons
   * dans le meme ordre (`PortList::nextIgnoredState`, `reason_sort`).
   */
  groups: NotShownGroup[];
}

export interface HostReport {
  ip: string;
  hostname?: string;
  up: boolean;
  times: TimeoutInfo;
  osGuess?: string;
  osClass?: OsClassRecord;
  distanceHops?: number;
  downReason?: string;
  mac?: string;
  discoveryReason?: string;
  /** Ce que la resolution inverse a rendu, quand elle a ete faite. */
  rdnsName?: string;
  /** Le TTL de la reponse de decouverte, ce que `--reason` ecrit apres elle. */
  replyTtl?: number;
  ports: PortResult[];
  notShown?: NotShown;
  /** Ce que `--traceroute` a releve, quand il a ete demande. */
  trace?: HostTrace;
}

export interface NmapReport {
  startedAt: string;
  elapsedMs: number;
  targetsScanned: number;
  hostsUp: number;
  hosts: HostReport[];
  unresolved: string[];
  /** Ce que `-v` rend visible : les phases traversees, dans l'ordre. */
  phases: ScanPhase[];
  /** Ce que `--packet-trace` rend visible, dans l'ordre des paquets. */
  packetTrace: string[];
  listScan: boolean;
}

const PORTS_SHOWN_PER_STATE = 25;

function versionScanAllowed(options: NmapOptions, port: number): boolean {
  return options.allPorts || !versionScanExcludes(port);
}

export function effectivePorts(options: NmapOptions): number[] {
  const chosen = options.ports ?? topPorts(DEFAULT_TOP_COUNT);
  if (!options.excludedPorts) return chosen;
  return chosen.filter((p) => !options.excludedPorts!.has(p));
}

/**
 * `scan_engine_raw.cc:1218` : la boucle d'emission construit UNE sonde
 * par leurre, chacune avec SA source, et seule celle de rang `decoyturn`
 * est suivie. C'est ce qui fait qu'un balayage a leurres garde un
 * resultat JUSTE tout en noyant l'origine — une sonde partie d'une
 * adresse forgee ne peut rien recevoir, donc son verdict ne veut rien
 * dire et il est jete.
 */
function rawProbeSourcePort(options: NmapOptions, basePort: number, retransmission: number): number {
  return options.probeShape?.sourcePort ?? scanProbeSourcePort(basePort, retransmission).value;
}

function withDecoys<T>(
  options: NmapOptions, sourcePort: number, emit: (shape: ScanProbeShape) => T,
): T {
  const own: ScanProbeShape = { ...options.probeShape, sourcePort };
  if (!options.decoys) return emit(own);
  let real: T | undefined;
  for (const decoy of options.decoys) {
    const shape = decoy.kind === 'me' ? own : { ...own, sourceIp: decoy.ip };
    const verdict = emit(shape);
    if (decoy.kind === 'me') real = verdict;
  }
  return real as T;
}

interface ProbedPort {
  result: PortResult;
  rttMs?: number;
  serviceUs?: number;
}

const DISCOVERY_ATTEMPTS = 2;

function spentSinceUs(sinceMs: number): number {
  return Math.round((PathClock.now() - sinceMs) * 1000);
}

function probeCount(plan: readonly DiscoveryProbe[] | undefined): number {
  return (plan ?? []).reduce(
    (count, probe) => count + Math.max(1, probe.ports?.length ?? probe.protocols?.length ?? 1), 0) || 1;
}

function discoveryReplies(count: number, rttMs: number | undefined): Array<Array<number | undefined>> {
  const silent = new Array<number | undefined>(DISCOVERY_ATTEMPTS).fill(undefined);
  const replies = Array.from({ length: count }, () => [...silent]);
  if (rttMs !== undefined) replies[0] = [Math.round(rttMs * 1000)];
  return replies;
}

function tcpResult(
  options: NmapOptions, probes: HostProbes, ip: string, port: number,
  sourcePort: number, trace?: TraceContext,
): ProbedPort {
  const kind = statelessKindOf(options.scanType);
  const sent = PathClock.now();
  const stateless = kind && probes.statelessOutcome
    ? withDecoys(options, sourcePort, (shape) =>
      probes.statelessOutcome!(ip, port, kind, options.scanFlags, shape))
    : null;
  let state: PortState;
  let reason: string;
  let replyTtl: number | undefined;
  let reasonFrom: string | undefined;
  if (stateless) {
    state = stateless.state;
    reason = stateless.reason;
    replyTtl = stateless.replyTtl;
    reasonFrom = stateless.reasonFrom;
  } else {
    const outcome = probes.tcpOutcome(ip, port);
    if (trace) {
      trace.lines.push(traceConnectLine(trace.elapsed(), 'TCP', ip, port, outcome));
    }
    // scan_engine_connect.cc : ECONNREFUSED ferme le port, EACCES — que
    // provoque un inatteignable « administrativement interdit » — le
    // FILTRE. Les confondre fait passer une liste de controle pour un
    // service absent.
    state = outcome === 'open' ? 'open' : outcome === 'refused' ? 'closed' : 'filtered';
    reason = TCP_SCAN_REASON[outcome];
  }
  const rttMs = reason === 'no-response' ? undefined : PathClock.now() - sent;
  let service = serviceName(port, 'tcp');
  let version: string | undefined;
  let serviceInfo: PortResult['serviceInfo'];
  let serviceUs: number | undefined;
  if (options.versionScan && state === 'open' && versionScanAllowed(options, port)) {
    const asked = PathClock.now();
    const detected = probes.banner(ip, port, options.versionIntensity);
    serviceUs = spentSinceUs(asked);
    if (detected) {
      service = detected.service;
      version = detected.version;
      serviceInfo = serviceInfoOf(detected);
    }
  }
  return {
    result: { port, protocol: 'tcp', state, service, version, ...(serviceInfo === undefined ? {} : { serviceInfo }), reason, replyTtl, reasonFrom },
    rttMs, serviceUs,
  };
}

function serviceInfoOf(detected: ServiceIdentification): PortResult['serviceInfo'] {
  const { ostype, devicetype, cpes } = detected;
  if (ostype === undefined && devicetype === undefined && cpes === undefined) return undefined;
  return { ...(ostype === undefined ? {} : { ostype }), ...(devicetype === undefined ? {} : { devicetype }), ...(cpes === undefined ? {} : { cpes }) };
}

function udpResult(
  options: NmapOptions, probes: HostProbes, ip: string, port: number, sourcePort: number,
): ProbedPort {
  const sent = PathClock.now();
  const verdict = probes.udpState(ip, port, { ...options.probeShape, sourcePort });
  const { state, replyTtl, reasonFrom } = verdict;
  const rttMs = state === 'open|filtered' ? undefined : PathClock.now() - sent;
  const reason = verdict.reason
    ?? (state === 'open' ? 'udp-response' : state === 'closed' ? 'port-unreach' : 'no-response');
  let service = serviceName(port, 'udp');
  let version: string | undefined;
  let serviceInfo: PortResult['serviceInfo'];
  let serviceUs: number | undefined;
  if (options.versionScan && state === 'open' && versionScanAllowed(options, port)) {
    const asked = PathClock.now();
    const detected = probes.banner(ip, port, options.versionIntensity);
    serviceUs = spentSinceUs(asked);
    if (detected) {
      service = detected.service;
      version = detected.version;
      serviceInfo = serviceInfoOf(detected);
    }
  }
  return { result: { port, protocol: 'udp', state, service, version, ...(serviceInfo === undefined ? {} : { serviceInfo }), reason, replyTtl, reasonFrom }, rttMs, serviceUs };
}

function isSilentRawProbe(options: NmapOptions, probes: HostProbes, probed: ProbedPort): boolean {
  if (probed.result.reason !== 'no-response') return false;
  if (probed.result.protocol === 'udp') return true;
  return statelessKindOf(options.scanType) !== null && probes.statelessOutcome !== undefined;
}

function isIgnoredState(options: NmapOptions, state: PortState, count: number): boolean {
  if (options.debugLevel > 2 || state === 'open') return false;
  if (state === 'open|filtered' && options.verbosity > 2) return false;
  if (options.openOnly && state !== 'open|filtered' && state !== 'unfiltered') return true;
  return count > PORTS_SHOWN_PER_STATE * (options.verbosity + 1 + 20 * options.debugLevel);
}

function partition(options: NmapOptions, all: PortResult[]): Pick<HostReport, 'ports' | 'notShown'> {
  const byState = new Map<PortState, number>();
  for (const p of all) byState.set(p.state, (byState.get(p.state) ?? 0) + 1);

  const collapsed = new Set<PortState>();
  for (const [state, count] of byState) {
    if (isIgnoredState(options, state, count)) collapsed.add(state);
  }

  const ports = all.filter((p) => !collapsed.has(p.state));
  if (collapsed.size === 0) return { ports };

  const hidden = all.filter((p) => collapsed.has(p.state));
  const byGroup = new Map<string, NotShownGroup>();
  for (const p of hidden) {
    const key = `${p.state}|${p.protocol}|${p.reason}`;
    const group = byGroup.get(key);
    if (group) group.ports.push(p.port);
    else {
      byGroup.set(key,
        { state: p.state, protocol: p.protocol, reason: p.reason, ports: [p.port] });
    }
  }
  const groups = [...byGroup.values()].sort((a, b) => {
    const byStateCount = (byState.get(b.state) ?? 0) - (byState.get(a.state) ?? 0);
    return byStateCount !== 0 ? byStateCount : b.ports.length - a.ports.length;
  });
  return { ports, notShown: { count: hidden.length, groups } };
}

/**
 * La phase de decouverte porte le nom du moyen REELLEMENT employe : le
 * lien quand il a repondu, les sondes IP sinon, et rien du tout sous
 * `-Pn`, ou aucune decouverte n'a lieu.
 */
function discoveryPhase(
  ip: string, onLink: { mac: string | null } | null | undefined, skipped: boolean, elapsedMs: number,
): ScanPhase | null {
  if (onLink) {
    return { name: ip.includes(':') ? ND_PING_PHASE : ARP_PING_PHASE, total: 1, unit: 'host', elapsedMs };
  }
  if (skipped) return null;
  return { name: IP_PING_PHASE, total: 1, unit: 'host', elapsedMs };
}

/**
 * Ce que `target->pingprobe` porte a la fin du balayage : la sonde de
 * decouverte qui a repondu, puis chaque port dont la reponse est arrivee
 * — un port muet n'est candidat a rien.
 */
function traceCandidates(info: HostState, ports: readonly PortResult[]): TraceCandidate[] {
  const family: 4 | 6 = info.ip.includes(':') ? 6 : 4;
  const out: TraceCandidate[] = [];
  if (info.reason === 'echo-reply') out.push({ kind: 'icmp-echo', family });
  if ((info.reason === 'syn-ack' || info.reason === 'reset') && info.reasonPort !== undefined) {
    out.push({
      kind: 'tcp', port: info.reasonPort,
      state: info.reason === 'syn-ack' ? 'open' : 'closed',
    });
  }
  for (const port of ports) {
    if (port.protocol !== 'tcp' || port.reason === 'no-response') continue;
    if (port.state === 'open') out.push({ kind: 'tcp', port: port.port, state: 'open' });
    else if (port.state === 'closed') out.push({ kind: 'tcp', port: port.port, state: 'closed' });
    else if (port.state === 'filtered') out.push({ kind: 'tcp', port: port.port, state: 'filtered' });
  }
  return out;
}

async function buildTrace(
  options: NmapOptions, probes: HostProbes, info: HostState,
  times: TimeoutInfo, rdnsName: string | undefined,
  ports: readonly PortResult[], cache: Map<string, string>,
): Promise<HostTrace | undefined> {
  const family: 4 | 6 = info.ip.includes(':') ? 6 : 4;

  if (probes.directlyConnected?.(info.ip)) {
    return {
      probe: { kind: 'none' },
      hops: [{
        ttl: 1, ip: info.ip, rttMs: isMeasured(times) ? times.srtt / 1000 : undefined,
        name: info.hostname ?? rdnsName, tag: info.ip,
      }],
    };
  }

  const walked = await probes.tracePath?.(info.ip);
  if (!walked || walked.length === 0) return undefined;

  const hops: TraceHop[] = [];
  for (const step of walked) {
    if (!step.ip) {
      hops.push({ ttl: step.ttl, tag: info.ip });
      continue;
    }
    const key = `${step.ttl}:${step.ip}`;
    const known = cache.get(key);
    if (known === undefined) cache.set(key, info.ip);
    const name = options.noDns ? undefined : await probes.reverseName?.(step.ip) ?? undefined;
    hops.push({
      ttl: step.ttl, ip: step.ip, rttMs: step.rttMs,
      name, tag: known ?? info.ip,
    });
  }
  return { probe: chooseTraceProbe(traceCandidates(info, ports), family), hops };
}

async function scanHost(
  options: NmapOptions, probes: HostProbes, target: string, phases: ScanPhase[],
  hopCache: Map<string, string>, basePorts: UltraScanBasePorts, timeline: HostTimeline, trace?: TraceContext,
): Promise<HostReport | null> {
  const resolved = await probes.resolveTarget(target);
  if (!resolved) return null;
  // Le filtre de `nmap` ne laisse passer que ce qui concerne ses cibles,
  // et une cible n'est connue qu'une fois resolue.
  trace?.targets.add(resolved.ip);

  // targets.cc, `refresh_hostbatch` : la decouverte de couche lien passe
  // AVANT toute sonde IP, elle les remplace quand elle repond, et le
  // manuel dit qu'elle a lieu « even if other host discovery options such
  // as -Pn or -PE are used » — donc une adresse locale que personne ne
  // porte ressort `down` sous `-Pn` aussi. `--disable-arp-ping` la
  // desarme, et `-Pn` retrouve alors son sens litteral.
  const viaLoopback = options.privileged && probes.routesViaLoopback?.(resolved.ip) === true;
  const onLink = options.disableArpPing || !options.privileged || viaLoopback
    ? null : probes.linkDiscovery?.(resolved.ip);
  const identified = { ip: resolved.ip, hostname: resolved.hostname };
  const discoveryBase = onLink || !(options.skipDiscovery || viaLoopback) ? basePorts.forDiscovery() : null;
  const info: HostState = onLink
    ? {
        ...identified, up: onLink.mac !== null, mac: onLink.mac ?? undefined,
        reason: onLink.reason, latencyMs: onLink.rttMs,
      }
    : options.skipDiscovery
      ? { ...identified, up: true, reason: 'user-set' }
      : viaLoopback
        ? { ...identified, up: true, reason: 'localhost-response' }
        : await probes.hostState(resolved, options.discovery, rawProbeSourcePort(options, discoveryBase!, 0));

  const { timing } = options;
  if (onLink) {
    timeline.link = {
      times: unmeasuredLink(timing), probes: discoveryReplies(1, info.up ? info.latencyMs ?? 0 : undefined),
      doneAtFirstReply: true, answersTimingPings: false,
    };
  } else if (!options.skipDiscovery && !viaLoopback) {
    timeline.ping = {
      times: unmeasured(timing),
      probes: discoveryReplies(probeCount(options.discovery), info.up ? info.latencyMs ?? 0 : undefined),
      doneAtFirstReply: true, answersTimingPings: false,
    };
  }
  const discovery = discoveryPhase(resolved.ip, onLink, options.skipDiscovery || viaLoopback,
    scanDurationMs([{ ...newHostTimeline(), link: timeline.link, ping: timeline.ping }], timing, false));
  if (discovery) phases.push(discovery);

  const untimed = unmeasured(timing);
  let times = info.latencyMs === undefined ? untimed : adjustTimeouts(untimed, info.latencyMs, timing);
  const fingerprintAsked = PathClock.now();
  const osGuess = options.osScan
    ? info.osHint ?? await probes.fingerprint?.(info.ip)
    : undefined;
  timeline.afterPortsUs = spentSinceUs(fingerprintAsked);
  const osClass = osGuess === undefined ? undefined : OS_CLASS_BY_NAME[osGuess];
  const distanceHops = !options.osScan
    ? undefined
    : viaLoopback ? 0 : hopDistance(probes, info);

  // docs/nmap.1 : la resolution inverse est faite par defaut sur les hotes
  // trouves EN LIGNE, `-n` l'interdit et `-R` l'etend a ceux qui ne
  // repondent pas.
  const nameAsked = PathClock.now();
  const rdnsName = options.noDns || !(info.up || options.alwaysResolve)
    ? undefined
    : await probes.reverseName?.(info.ip) ?? undefined;
  timeline.nameUs = spentSinceUs(nameAsked);

  if (!info.up) {
    return {
      ip: info.ip, hostname: info.hostname, up: false, times,
      downReason: 'no-response', rdnsName, ports: [],
    };
  }

  const identity = {
    mac: info.mac, discoveryReason: info.reason, rdnsName, replyTtl: info.replyTtl,
  };

  const tracedAfter = async (ports: readonly PortResult[]): Promise<HostTrace | undefined> => {
    if (!options.traceroute || viaLoopback) return undefined;
    const asked = PathClock.now();
    const walked = await buildTrace(options, probes, info, times, rdnsName, ports, hopCache);
    timeline.afterPortsUs += spentSinceUs(asked);
    return walked;
  };
  if (options.pingOnly) {
    return {
      ip: info.ip, hostname: info.hostname, up: true, times, osGuess,
      osClass, distanceHops,
      ...identity, ports: [],
      trace: await tracedAfter([]),
    };
  }

  const scanned = effectivePorts(options);
  const portPhase: ScanPhase = {
    name: SCAN_PHASE_NAME[options.scanType],
    total: scanned.length, unit: 'port',
    scanning: { target: info.ip, probes: scanned.length }, elapsedMs: 0,
  };
  phases.push(portPhase);

  const all: PortResult[] = [];
  const scanBase = basePorts.forPortScan();
  const probe = (port: number, retransmission: number) => {
    const sourcePort = rawProbeSourcePort(options, scanBase, retransmission);
    return options.scanType === 'udp'
      ? udpResult(options, probes, info.ip, port, sourcePort)
      : tcpResult(options, probes, info.ip, port, sourcePort, trace);
  };
  const silent: number[] = [];
  const timesBeforePorts = times;
  const replies: Array<Array<number | undefined>> = [];
  const settle = (index: number, probed: ProbedPort): void => {
    all[index] = probed.result;
    (replies[index] ??= []).push(probed.rttMs === undefined ? undefined : Math.round(probed.rttMs * 1000));
    if (probed.serviceUs !== undefined) timeline.serviceUs.push(probed.serviceUs);
    if (probed.rttMs !== undefined) times = adjustTimeouts(times, probed.rttMs, timing);
  };
  for (const [index, port] of scanned.entries()) {
    const probed = probe(port, 0);
    settle(index, probed);
    if (isSilentRawProbe(options, probes, probed)) silent.push(index);
    await yieldWhenSliceIsSpent();
  }
  if (silent.length > 0) {
    const waitedMs = Math.min(times.timeout, UNMEASURED.timeout) / 1000;
    await probes.pause?.(waitedMs / 1000);
    PathClock.wait(waitedMs);
    for (const index of silent) {
      settle(index, probe(scanned[index], 1));
      await yieldWhenSliceIsSpent();
    }
  }
  timeline.ports = {
    times: timesBeforePorts, probes: replies, doneAtFirstReply: false,
    answersTimingPings: info.reasonPort !== undefined,
  };
  portPhase.elapsedMs = scanDurationMs(
    [{ ...newHostTimeline(), ports: timeline.ports }], timing, options.scanType === 'udp');
  const { ports, notShown } = partition(options, all);
  return {
    ip: info.ip, hostname: info.hostname, up: true, times, osGuess,
    osClass, distanceHops,
    ...identity, ports, notShown,
    trace: await tracedAfter(all),
  };

}

async function listedHost(
  options: NmapOptions, probes: HostProbes, target: string, address: string,
): Promise<HostReport | null> {
  const resolved = isIpLiteral(address)
    ? { ip: address, hostname: undefined }
    : await probes.resolveTarget(target === address ? target : address);
  if (!resolved) return null;
  const rdnsName = options.noDns || !probes.reverseName
    ? undefined
    : await probes.reverseName(resolved.ip) ?? undefined;
  return {
    ip: resolved.ip,
    hostname: resolved.hostname,
    rdnsName,
    up: true,
    times: UNMEASURED,
    ports: [],
  };
}

function hopDistance(probes: HostProbes, info: HostState): number | undefined {
  if (probes.directlyConnected?.(info.ip)) return 1;
  if (info.replyTtl === undefined) return undefined;
  return initialTtlOf(info.replyTtl) - info.replyTtl + 1;
}

function isIpLiteral(target: string): boolean {
  return IPAddress.tryParse(target) !== null;
}

export async function scan(
  options: NmapOptions, probes: HostProbes,
): Promise<NmapReport> {
  const hosts: HostReport[] = [];
  const unresolved: string[] = [];
  const phases: ScanPhase[] = [];
  // Le cache de sauts du lot : deux cibles derriere le meme routeur
  // partagent leurs premiers sauts, et c'est ce qui fait ecrire
  // « Hops 1-N are the same as for … » plutot que de les repeter.
  const hopCache = new Map<string, string>();
  const basePorts = new UltraScanBasePorts();
  let targetsScanned = 0;

  const startedAtMs = (probes.nowMs ?? simulationNowMs)();
  const pathStartedMs = PathClock.now();
  const timelines: HostTimeline[] = [];
  const trace: TraceContext | undefined = options.packetTrace ? {
    targets: new Set<string>(),
    lines: [],
    elapsed: () => (PathClock.now() - pathStartedMs) / 1000,
    connectScan: options.scanType === 'tcp',
  } : undefined;
  const stopWire = trace && probes.observeWire
    ? probes.observeWire((direction, frame) => {
        const line = traceFrameLine(
          direction, trace.elapsed(), frame, trace.targets, trace.connectScan);
        if (line) trace.lines.push(line);
      })
    : undefined;

  for (const target of options.targets) {
    for (const address of enumerateTargets(target)) {
      if (options.excluded && addrSetContains(options.excluded, address)) continue;
      if (options.listScan) {
        const listed = await listedHost(options, probes, target, address);
        if (!listed) {
          if (target === address) unresolved.push(address);
          continue;
        }
        targetsScanned++;
        hosts.push(listed);
        continue;
      }
      const timeline = newHostTimeline();
      timelines.push(timeline);
      const report = await scanHost(options, probes, address, phases, hopCache, basePorts, timeline, trace)
        ?? (target === address && isIpLiteral(address)
          ? { ip: address, up: false, times: UNMEASURED, downReason: 'no-response', ports: [] }
          : null);
      if (!report) {
        if (target === address) unresolved.push(address);
        continue;
      }
      targetsScanned++;
      // nmap.cc:2143 : un hote MORT n'est rapporte que sous `-v`
      // (`HOST_UP || (o.verbose && !o.openOnly())`) — un balayage de
      // decouverte ordinaire ne liste que ce qu'il a trouve.
      if (options.pingOnly && !report.up && !options.verbose) continue;
      hosts.push(report);
    }
  }

  stopWire?.();

  return {
    startedAt: new Date(startedAtMs).toISOString(),
    elapsedMs: scanDurationMs(timelines, options.timing, options.scanType === 'udp'),
    targetsScanned,
    hostsUp: options.listScan ? 0 : hosts.filter((h) => h.up).length,
    hosts,
    unresolved,
    phases,
    listScan: options.listScan,
    packetTrace: trace?.lines ?? [],
  };
}
