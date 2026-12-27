/**
 * HuaweiOspfCommands - OSPF CLI commands for Huawei VRP Shell
 *
 * Handles:
 *   - System view: "ospf <process-id>", "undo ospf", "ospfv3 <process-id>"
 *   - OSPF view: "area", "router-id", "silent-interface", "import-route", "filter-policy",
 *                "spf-schedule-interval", "graceful-restart", "log-peer-change", "stub-router",
 *                "lsa-originate-count", "peer"
 *   - Area view: "network", "stub", "nssa", "abr-summary", "vlink-peer"
 *   - Interface view: "ospf cost", "ospf dr-priority", "ospf timer hello/dead",
 *                     "ospf network-type", "ospf authentication-mode", "ospfv3 <id> area <area>"
 *   - Display commands: "display ospf peer [verbose]", "display ospf lsdb [router|network|summary|external]",
 *                       "display ospf brief", "display ospf interface [brief]",
 *                       "display ospf vlink", "display ospf abr-asbr", "display ospf statistics",
 *                       "display ip routing-table protocol ospf",
 *                       "display ospfv3 peer", "display ospfv3 lsdb", "display ospfv3 interface"
 */

import type { Router } from '../../Router';
import { estAdresseIPv4, refuseMotInattenduVrp } from '../cli-utils';
import { CommandTrie } from '../CommandTrie';
import { IPv6Address, SubnetMask } from '../../../core/types';
import { areasEqual, isBackboneAreaId, parseAreaId, type LSA, type LSAHeader, type OSPFAreaType, type OSPFNeighbor, type OSPFNetworkType } from '@/network/ospf/types';
import type { OSPFv3Engine } from '@/network/ospf/OSPFv3Engine';
import type { DefaultInformationOriginate, OspfInterfaceSettings, Ospfv3InterfaceSettings } from '../../router/RouterOSPFIntegration';
import { resolveHuaweiInterfaceName } from './HuaweiDisplayCommands';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

const VRP_DEFAULT_ROUTE_COST = 1;

const VRP_IMPORTABLE_PROTOCOLS = new Set([
  'direct', 'connected', 'static', 'rip', 'isis', 'bgp', 'ospf', 'unr',
]);

const VRP_OSPF_NETWORK_TYPES = new Set(['broadcast', 'nbma', 'p2mp', 'p2p']);
const VRP_NETWORK_TYPE_NAMES: Readonly<Record<string, OSPFNetworkType>> = {
  broadcast: 'broadcast', nbma: 'nbma', p2mp: 'point-to-multipoint', p2p: 'point-to-point',
};
// ─── Types for Huawei Shell Context ──────────────────────────────────

export type HuaweiOSPFShellMode = 'ospf' | 'ospf-area' | 'ospfv3';

export interface HuaweiOSPFShellContext {
  r(): Router;
  setMode(mode: string): void;
  getMode(): string;
  getSelectedInterface(): string | null;
}

// ─── System View Commands ────────────────────────────────────────────

export function registerOSPFSystemCommands(
  systemTrie: CommandTrie,
  ctx: HuaweiOSPFShellContext,
  setOSPFArea: (area: string | null) => void,
): void {
  systemTrie.registerGreedy('ospf', 'Configure OSPF protocol', (args, raw) => {
    const processId = args.length >= 1 ? parseInt(args[0], 10) : 1;
    if (isNaN(processId) || processId < 1 || processId > 65535) {
      return 'Error: Invalid OSPF process ID.';
    }
    const router = ctx.r();
    // La queue de `ospf <id>` n'admet que deux mots-cles. Tout le reste
    // etait jete : `ospf 1 zzz` entrait en vue OSPF sans un mot.
    //
    // Elle est lue AVANT d'activer le processus : un refus ne doit rien
    // poser, or `_enableOSPF` etait appele en premier et la commande
    // refusee laissait un `ospf 1` dans la configuration.
    let routerId: string | null = null;
    for (let i = 1; i < args.length; i++) {
      const tok = args[i];
      if (tok === 'router-id') {
        const rid = args[++i];
        if (!rid || !estAdresseIPv4(rid)) return 'Error: Wrong parameter.';
        routerId = rid;
      } else if (tok === 'vpn-instance') {
        if (!args[++i]) return 'Error: Incomplete command.';
      } else {
        return refuseMotInattenduVrp(raw ?? `ospf ${args.join(' ')}`, tok);
      }
    }
    if (!router._getOSPFEngineInternal()) {
      router._enableOSPF(processId);
    }
    if (routerId) router._getOSPFEngineInternal()?.setRouterId(routerId);
    ctx.setMode('ospf');
    return '';
  });

  systemTrie.registerGreedy('undo ospf', 'Remove OSPF protocol configuration', (args) => {
    ctx.r()._disableOSPF();
    return '';
  });

  // OSPFv3 system view commands
  systemTrie.registerGreedy('ospfv3', 'Configure OSPFv3 protocol', (args) => {
    const processId = args.length >= 1 ? parseInt(args[0], 10) : 1;
    if (isNaN(processId) || processId < 1 || processId > 65535) {
      return 'Error: Invalid OSPFv3 process ID.';
    }
    const router = ctx.r();
    if (!router._getOSPFv3EngineInternal()) {
      router._enableOSPFv3(processId);
    }
    ctx.setMode('ospfv3');
    return '';
  });

  systemTrie.registerGreedy('undo ospfv3', 'Remove OSPFv3 protocol configuration', () => {
    ctx.r()._disableOSPFv3();
    return '';
  });
}

// ─── OSPF View Commands ──────────────────────────────────────────────

export function buildOSPFViewCommands(
  trie: CommandTrie,
  ctx: HuaweiOSPFShellContext,
  setOSPFArea: (area: string | null) => void,
): void {
  trie.registerGreedy('router-id', 'Set OSPF router ID', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    // Un router-id EST une adresse IPv4 en notation pointee. N'importe
    // quel mot etait accepte, `pasuneadresse` compris.
    // Le message nu suffit : la normalisation du point de sortie (V4)
    // lui donne l'echo de la ligne et le curseur.
    if (!estAdresseIPv4(args[0])) return 'Error: Wrong parameter.';
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    ospf.setRouterId(args[0]);
    return '';
  });

  trie.registerGreedy('area', 'Configure OSPF area', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    const areaId = parseAreaId(args[0]);
    if (areaId === null) return 'Error: Wrong parameter.';
    setOSPFArea(areaId);
    ctx.setMode('ospf-area');
    return '';
  });
  // `area <id>` : forme close.
  trie.allowArgs('area', 1);

  trie.registerGreedy('silent-interface', 'Set interface as silent (passive)', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    ospf.setPassiveInterface(args.join(' '));
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('undo silent-interface', 'Remove silent interface', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    ospf.removePassiveInterface(args.join(' '));
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('default-route-advertise', 'Advertise default route', (args) => {
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    const advertised: DefaultInformationOriginate = { always: false, metric: VRP_DEFAULT_ROUTE_COST, metricType: 2 };
    for (let i = 0; i < args.length; i++) {
      const a = args[i].toLowerCase();
      if (a === 'always') advertised.always = true;
      else if (a === 'cost' && args[i + 1]) {
        const cost = parseInt(args[++i], 10);
        if (!Number.isNaN(cost)) advertised.metric = cost;
      } else if (a === 'type' && args[i + 1]) advertised.metricType = parseInt(args[++i], 10) === 1 ? 1 : 2;
    }
    ctx.r()._getOSPFExtraConfig().defaultInformation = advertised;
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('lsa-arrival-interval', 'Min LSA arrival interval (ms)', (args) => {
    const n = parseInt(args[0] ?? '', 10);
    if (!isNaN(n)) (ctx.r()._getOSPFExtraConfig() as any).lsaArrivalIntervalMs = n;
    return '';
  });

  trie.registerGreedy('lsa-originate-interval', 'Min LSA originate interval (ms)', (args) => {
    const n = parseInt(args[0] ?? '', 10);
    if (!isNaN(n)) (ctx.r()._getOSPFExtraConfig() as any).lsaOriginateIntervalMs = n;
    return '';
  });

  trie.registerGreedy('maximum load-balancing', 'Set ECMP max paths', (args) => {
    const n = parseInt(args[0] ?? '', 10);
    if (!isNaN(n)) {
      const ospf = ctx.r()._getOSPFEngineInternal();
      if (ospf && (ospf as any).setMaximumPaths) (ospf as any).setMaximumPaths(n);
      (ctx.r()._getOSPFExtraConfig() as any).maximumPaths = n;
      ctx.r().setMaximumPaths('ospf', n);
    }
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('preference', 'Set OSPF administrative distance', (args) => {
    const ad = parseInt(args[0] ?? '', 10);
    let ase: number | undefined;
    const aseIdx = args.indexOf('ase');
    if (aseIdx >= 0 && args[aseIdx + 1]) ase = parseInt(args[aseIdx + 1], 10);
    const extra = ctx.r()._getOSPFExtraConfig() as any;
    if (!isNaN(ad)) extra.preference = ad;
    if (ase !== undefined && !isNaN(ase)) extra.preferenceAse = ase;
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('vlink-peer', 'Configure virtual link from OSPF view', (args) => {
    if (args.length < 1) return '';
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.virtualLinks.set('0', args[0]);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('sham-link', 'Configure OSPF sham-link', (args) => {
    if (args.length < 2) return '';
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.shamLinks = extra.shamLinks || new Map();
    extra.shamLinks.set(`${args[0]}-${args[1]}`, { areaId: '0', source: args[0], destination: args[1] });
    return '';
  });

  trie.registerGreedy('bandwidth-reference', 'Set reference bandwidth for cost calculation', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    const bw = parseInt(args[0], 10);
    if (isNaN(bw) || bw < 1) return 'Error: Invalid bandwidth value.';
    ospf.setReferenceBandwidth(bw);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('import-route', 'Redistribute routes from another protocol', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const extra = ctx.r()._getOSPFExtraConfig();
    const protocol = args[0].toLowerCase();
    if (!VRP_IMPORTABLE_PROTOCOLS.has(protocol)) return 'Error: Wrong parameter.';
    if (protocol === 'static') {
      let metricType = 2;
      for (let i = 1; i < args.length - 1; i++) {
        if (args[i].toLowerCase() === 'type') metricType = parseInt(args[i + 1], 10);
      }
      extra.redistributeStatic = { subnets: true, metricType };
    } else if (protocol === 'direct' || protocol === 'connected') {
      extra.redistributeConnected = { subnets: true };
    }
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('undo import-route', 'Stop redistributing routes', (args) => {
    const extra = ctx.r()._getOSPFExtraConfig();
    const protocol = (args[0] ?? '').toLowerCase();
    if (protocol === 'static') extra.redistributeStatic = undefined;
    else if (protocol === 'direct' || protocol === 'connected') extra.redistributeConnected = undefined;
    else { extra.redistributeStatic = undefined; extra.redistributeConnected = undefined; }
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('filter-policy', 'Filter routes in routing updates', (args) => {
    if (args.length < 2) return 'Error: Incomplete command.';
    const extra = ctx.r()._getOSPFExtraConfig();
    const isIpPrefix = args[0].toLowerCase() === 'ip-prefix';
    const filterArg = isIpPrefix ? args[1] : args[0];
    const direction = (isIpPrefix ? args[2] : args[1])?.toLowerCase();
    if (!direction) return 'Error: Incomplete command.';
    extra.distributeList = {
      ...(isIpPrefix ? { prefixListName: filterArg } : { aclId: filterArg }),
      direction: direction === 'export' ? 'out' : direction === 'import' ? 'in' : (direction as 'in' | 'out'),
    };
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('spf-schedule-interval', 'Set SPF computation throttle timers', (args) => {
    const extra = ctx.r()._getOSPFExtraConfig();
    // spf-schedule-interval millisecond <initial> <hold> <max>
    // OR spf-schedule-interval <seconds>
    if (args[0]?.toLowerCase() === 'millisecond' && args.length >= 4) {
      extra.spfThrottle = {
        initial: parseInt(args[1], 10),
        hold: parseInt(args[2], 10),
        max: parseInt(args[3], 10),
      };
    } else if (args.length >= 1) {
      const seconds = parseInt(args[0], 10);
      if (!isNaN(seconds)) {
        extra.spfThrottle = { initial: seconds * 1000, hold: seconds * 1000, max: seconds * 1000 };
      }
    }
    return '';
  });

  trie.registerGreedy('graceful-restart', 'Configure graceful restart', (args) => {
    const extra = ctx.r()._getOSPFExtraConfig();
    let gracePeriod = 120;
    for (let i = 0; i < args.length - 1; i++) {
      if (args[i].toLowerCase() === 'interval') gracePeriod = parseInt(args[i + 1], 10);
    }
    extra.gracefulRestart = { enabled: true, gracePeriod };
    return '';
  });

  trie.register('log-peer-change', 'Log OSPF adjacency changes', () => {
    ctx.r()._getOSPFEngineInternal()?.setAdjacencyLogging(true, false);
    return '';
  });

  trie.registerGreedy('stub-router', 'Configure stub router (max-metric)', (args) => {
    const extra = ctx.r()._getOSPFExtraConfig();
    let onStartup: number | undefined;
    if (args[0]?.toLowerCase() === 'on-startup' && args[1]) {
      onStartup = parseInt(args[1], 10);
    }
    extra.maxMetric = { enabled: true, onStartup };
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('undo stub-router', 'Remove stub router configuration', (_args) => {
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.maxMetric = { enabled: false };
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('lsa-originate-count', 'Set maximum number of LSAs', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.maxLsa = parseInt(args[0], 10);
    return '';
  });

  trie.registerGreedy('peer', 'Configure NBMA neighbor', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const ip = args[0];
    const extra = ctx.r()._getOSPFExtraConfig();
    if (!extra.nbmaNeighbors) extra.nbmaNeighbors = [];
    let priority: number | undefined;
    let pollInterval: number | undefined;
    for (let i = 1; i < args.length - 1; i++) {
      if (args[i].toLowerCase() === 'dr-priority') priority = parseInt(args[i + 1], 10);
      if (args[i].toLowerCase() === 'poll-interval') pollInterval = parseInt(args[i + 1], 10);
    }
    const existing = extra.nbmaNeighbors.findIndex(n => n.ip === ip);
    const entry = { ip, priority, pollInterval };
    if (existing >= 0) extra.nbmaNeighbors[existing] = entry;
    else extra.nbmaNeighbors.push(entry);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('bfd all-interfaces enable', 'Enable BFD on all OSPF interfaces', (_args) => {
    ctx.r()._getOSPFExtraConfig().bfdAllInterfaces = true;
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('asbr-summary', 'Summarize external routes for ASBR', (args) => {
    if (args.length < 2) return 'Error: Incomplete command.';
    const extra = ctx.r()._getOSPFExtraConfig();
    if (!extra.summaryAddresses) extra.summaryAddresses = [];
    extra.summaryAddresses.push({ network: args[0], mask: args[1] });
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.register('opaque-capability enable', 'Enable OSPF opaque capability', () => {
    return '';
  });
}

// ─── OSPF Area View Commands ─────────────────────────────────────────

export function buildOSPFAreaViewCommands(
  trie: CommandTrie,
  ctx: HuaweiOSPFShellContext,
  getOSPFArea: () => string | null,
): void {
  trie.registerGreedy('network', 'Specify network range in area', (args) => {
    if (args.length < 2) return 'Error: Incomplete command.';
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    const areaId = getOSPFArea();
    if (!areaId) return 'Error: Not in area view.';

    const network = args[0];
    const wildcard = args[1];
    if (!estAdresseIPv4(network) || !estAdresseIPv4(wildcard)) {
      return 'Error: Wrong parameter.';
    }
    ospf.addNetwork(network, wildcard, areaId);
    ctx.r()._ospfAutoConverge();
    return '';
  });
  // `network <adresse> <masque-generique>` : forme close.
  trie.allowArgs('network', 2);

  trie.registerGreedy('undo network', 'Remove a network range from the area', (args) => {
    if (args.length < 2) return 'Error: Incomplete command.';
    const areaId = getOSPFArea();
    if (!areaId) return 'Error: Not in area view.';
    if (!estAdresseIPv4(args[0]) || !estAdresseIPv4(args[1])) return 'Error: Wrong parameter.';
    ctx.r()._getOSPFIntegration().removeNetwork(args[0], args[1], areaId);
    return '';
  });
  trie.allowArgs('undo network', 2);

  trie.registerGreedy('stub', 'Configure area as stub', (args) => {
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    const areaId = getOSPFArea();
    if (!areaId) return 'Error: Not in area view.';

    if (args[0]?.toLowerCase() === 'no-summary') {
      ospf.setAreaType(areaId, 'totally-stubby');
    } else {
      ospf.setAreaType(areaId, 'stub');
    }
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('nssa', 'Configure area as NSSA', (args) => {
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    const areaId = getOSPFArea();
    if (!areaId) return 'Error: Not in area view.';
    ospf.setAreaType(areaId, 'nssa');
    const extra = ctx.r()._getOSPFExtraConfig() as any;
    const nssa = extra.areaNssaOptions = extra.areaNssaOptions || new Map<string, any>();
    let opt = nssa.get(areaId) || {};
    for (const a of args) {
      const k = a.toLowerCase();
      if (k === 'default-route-advertise') opt.defaultRouteAdvertise = true;
      else if (k === 'no-summary') opt.noSummary = true;
    }
    nssa.set(areaId, opt);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('default-cost', 'Set default cost for stub/NSSA area', (args) => {
    const areaId = getOSPFArea();
    if (!areaId) return '';
    const n = parseInt(args[0] ?? '', 10);
    if (!isNaN(n)) ctx.r()._getOSPFExtraConfig().areaDefaultCost.set(areaId, n);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('authentication-mode', 'Set area authentication mode', (args) => {
    const areaId = getOSPFArea();
    if (!areaId) return '';
    const mode = (args[0] ?? '').toLowerCase();
    const authMap = ctx.r()._getOSPFExtraConfig().areaAuthentication;
    if (mode === 'md5' || mode === 'hmac-sha256' || mode === 'hmac-md5') authMap.set(areaId, 'message-digest');
    else if (mode === 'simple') authMap.set(areaId, 'simple' as any);
    else if (mode === 'null' || mode === 'none') authMap.set(areaId, 'null');
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('abr-summary', 'Summarize routes at area boundary', (args) => {
    if (args.length < 2) return 'Error: Incomplete command.';
    const areaId = getOSPFArea();
    if (!areaId) return 'Error: Not in area view.';
    const ospf = ctx.r()._getOSPFEngineInternal();
    const advertise = !args.some(a => a.toLowerCase() === 'not-advertise' || a.toLowerCase() === 'suppress-vlink');
    ospf?.addAreaRange(areaId, args[0], args[1], advertise);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('undo abr-summary', 'Remove area route summary', (args) => {
    const areaId = getOSPFArea();
    if (!areaId) return 'Error: Not in area view.';
    ctx.r()._getOSPFEngineInternal()?.removeAreaRange(areaId, args[0], args[1]);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('vlink-peer', 'Configure virtual link to ABR', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const areaId = getOSPFArea();
    if (!areaId) return 'Error: Not in area view.';
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.virtualLinks.set(areaId, args[0]);
    ctx.r()._ospfAutoConverge();
    return '';
  });
}

// ─── OSPFv3 View Commands ───────────────────────────────────────────

const VRP_INCOMPLETE = 'Error: Incomplete command.';
const VRP_WRONG_PARAMETER = "Error: Wrong parameter found at '^' position.";
const VRP_OSPFV3_IMPORTED_COST = 1;

function vrpNumber(text: string | undefined, minimum: number, maximum: number): number | null {
  if (text === undefined || !/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value >= minimum && value <= maximum ? value : null;
}

function ospfv3RouteOptions(args: readonly string[]): { metric?: number; metricType?: 1 | 2; always?: boolean } | string {
  const parsed: { metric?: number; metricType?: 1 | 2; always?: boolean } = {};
  for (let i = 0; i < args.length; i++) {
    const word = args[i].toLowerCase();
    if (word === 'always') { parsed.always = true; continue; }
    if (word !== 'cost' && word !== 'type') return VRP_WRONG_PARAMETER;
    const value = vrpNumber(args[++i], word === 'cost' ? 0 : 1, word === 'cost' ? 16777214 : 2);
    if (value === null) return args[i] === undefined ? VRP_INCOMPLETE : VRP_WRONG_PARAMETER;
    if (word === 'cost') parsed.metric = value;
    else parsed.metricType = value === 1 ? 1 : 2;
  }
  return parsed;
}

export function buildOSPFv3ViewCommands(
  trie: CommandTrie,
  ctx: HuaweiOSPFShellContext,
  enterArea: (areaId: string) => void,
): void {
  const settings = () => ctx.r()._getOSPFExtraConfig().v3;
  const converge = () => { ctx.r()._ospfAutoConverge(); return ''; };

  trie.registerGreedy('router-id', 'Set OSPFv3 router ID', (args) => {
    if (args.length < 1) return VRP_INCOMPLETE;
    if (!estAdresseIPv4(args[0])) return VRP_WRONG_PARAMETER;
    ctx.r()._getOSPFIntegration().setV3RouterId(args[0]);
    return '';
  });

  trie.registerGreedy('area', 'OSPFv3 area parameters', (args) => {
    if (args.length < 1) return VRP_INCOMPLETE;
    const areaId = parseAreaId(args[0]);
    if (areaId === null) return VRP_WRONG_PARAMETER;
    ctx.r()._getOSPFv3EngineInternal()?.addArea(areaId);
    enterArea(areaId);
    ctx.setMode('ospfv3-area');
    return '';
  });

  trie.registerGreedy('silent-interface', 'Suppress OSPFv3 packets on an interface', (args) => {
    if (args.length < 1) return VRP_INCOMPLETE;
    const name = resolveHuaweiInterfaceName(ctx.r(), args.join(' '));
    if (!name) return VRP_WRONG_PARAMETER;
    ctx.r()._getOSPFv3EngineInternal()?.setPassiveInterface(name);
    return converge();
  });

  trie.registerGreedy('undo silent-interface', 'Resume OSPFv3 packets on an interface', (args) => {
    if (args.length < 1) return VRP_INCOMPLETE;
    const name = resolveHuaweiInterfaceName(ctx.r(), args.join(' '));
    if (!name) return VRP_WRONG_PARAMETER;
    ctx.r()._getOSPFv3EngineInternal()?.removePassiveInterface(name);
    return converge();
  });

  trie.registerGreedy('default-route-advertise', 'Advertise default route in OSPFv3', (args) => {
    const options = ospfv3RouteOptions(args);
    if (typeof options === 'string') return options;
    settings().defaultInformation = {
      always: options.always === true, metric: options.metric ?? VRP_OSPFV3_IMPORTED_COST, metricType: options.metricType ?? 2,
    };
    return converge();
  });

  trie.register('undo default-route-advertise', 'Stop advertising the default route', () => {
    settings().defaultInformation = undefined;
    return converge();
  });

  const imported = { static: 'redistributeStatic', direct: 'redistributeConnected' } as const;
  for (const [source, key] of Object.entries(imported) as Array<[keyof typeof imported, (typeof imported)[keyof typeof imported]]>) {
    trie.registerGreedy(`import-route ${source}`, `Import ${source} routes`, (args) => {
      const options = ospfv3RouteOptions(args);
      if (typeof options === 'string') return options;
      settings()[key] = { metric: options.metric ?? VRP_OSPFV3_IMPORTED_COST, metricType: options.metricType ?? 2 };
      return converge();
    });
    trie.register(`undo import-route ${source}`, `Stop importing ${source} routes`, () => {
      settings()[key] = undefined;
      return converge();
    });
  }

  trie.registerGreedy('filter-policy ipv6-prefix', 'Filter OSPFv3 routes with an IPv6 prefix list', (args) => {
    if (args.length < 2) return VRP_INCOMPLETE;
    const direction = args[1].toLowerCase();
    if (direction !== 'import' && direction !== 'export') return VRP_WRONG_PARAMETER;
    settings().distributeList = { name: args[0], direction: direction === 'import' ? 'in' : 'out' };
    return converge();
  });

  trie.registerGreedy('undo filter-policy', 'Stop filtering OSPFv3 routes', () => {
    settings().distributeList = undefined;
    return converge();
  });

  trie.registerGreedy('graceful-restart', 'Configure OSPFv3 graceful restart', () => {
    settings().gracefulRestart = { enabled: true, gracePeriod: 120 };
    return '';
  });
}

export function buildOSPFv3AreaCommands(
  trie: CommandTrie,
  ctx: HuaweiOSPFShellContext,
  currentArea: () => string | null,
): void {
  const inArea = (action: (engine: OSPFv3Engine, areaId: string) => string | void) => {
    const engine = ctx.r()._getOSPFv3EngineInternal();
    const areaId = currentArea();
    if (!engine || !areaId) return 'Error: Not in area view.';
    const refusal = action(engine, areaId);
    if (refusal) return refusal;
    ctx.r()._ospfAutoConverge();
    return '';
  };
  const type = (areaType: OSPFAreaType) => inArea((engine, areaId) => {
    if (isBackboneAreaId(areaId) && areaType !== 'normal') return 'Error: The backbone area cannot be configured as a stub or NSSA area.';
    engine.changeAreaType(areaId, areaType);
  });

  trie.registerGreedy('stub', 'Configure the area as a stub area', (args) => {
    if (args.length > 0 && args[0].toLowerCase() !== 'no-summary') return VRP_WRONG_PARAMETER;
    return type(args.length > 0 ? 'totally-stubby' : 'stub');
  });
  trie.register('undo stub', 'Restore a normal area', () => type('normal'));
  trie.registerGreedy('nssa', 'Configure the area as an NSSA', (args) => inArea((engine, areaId) => {
    if (isBackboneAreaId(areaId)) return 'Error: The backbone area cannot be configured as a stub or NSSA area.';
    const words = args.map((word) => word.toLowerCase());
    if (words.some((word) => word !== 'no-summary' && word !== 'default-route-advertise')) return VRP_WRONG_PARAMETER;
    engine.changeAreaType(areaId, 'nssa');
    engine.configureNSSA(areaId, {
      noSummary: words.includes('no-summary'), defaultInfoOriginate: words.includes('default-route-advertise'),
    });
    return undefined;
  }));
  trie.register('undo nssa', 'Restore a normal area', () => type('normal'));
  trie.registerGreedy('default-cost', 'Set the cost of the default route sent to a stub area', (args) => inArea((engine, areaId) => {
    const cost = vrpNumber(args[0], 0, 16777214);
    if (cost === null) return args.length === 0 ? VRP_INCOMPLETE : VRP_WRONG_PARAMETER;
    engine.setAreaDefaultCost(areaId, cost);
    return undefined;
  }));
  trie.registerGreedy('abr-summary', 'Summarize routes at the area border', (args) => inArea((engine, areaId) => {
    const [network, length] = args;
    const address = network === undefined ? null : IPv6Address.tryParse(network);
    const bits = vrpNumber(length, 0, 128);
    if (length === undefined) return VRP_INCOMPLETE;
    if (!address || bits === null) return VRP_WRONG_PARAMETER;
    engine.addAreaRange(areaId, address.getNetworkPrefix(bits).toString(), String(bits), args[2]?.toLowerCase() !== 'not-advertise');
    return undefined;
  }));
  trie.registerGreedy('undo abr-summary', 'Remove a border summary', (args) => inArea((engine, areaId) => {
    const address = IPv6Address.tryParse(args[0] ?? '');
    const bits = vrpNumber(args[1], 0, 128);
    if (!address || bits === null) return VRP_WRONG_PARAMETER;
    engine.removeAreaRange(areaId, address.getNetworkPrefix(bits).toString(), String(bits));
    return undefined;
  }));
  trie.registerGreedy('vlink-peer', 'Configure a virtual link', (args) => inArea((_engine, areaId) => {
    if (args.length < 1) return VRP_INCOMPLETE;
    if (!estAdresseIPv4(args[0])) return VRP_WRONG_PARAMETER;
    ctx.r()._getOSPFExtraConfig().v3.virtualLinks.set(areaId, args[0]);
    return undefined;
  }));
  trie.registerGreedy('undo vlink-peer', 'Remove a virtual link', () => inArea((_engine, areaId) => {
    ctx.r()._getOSPFExtraConfig().v3.virtualLinks.delete(areaId);
  }));
}

// ─── OSPF Interface Commands ────────────────────────────────────────

export function registerOSPFInterfaceCommands(
  trie: CommandTrie,
  ctx: HuaweiOSPFShellContext,
): void {
  const setPendingOspfIf = (ifName: string, updates: OspfInterfaceSettings) => {
    ctx.r()._getOSPFIntegration().applyInterfaceSettings(ifName, updates);
  };

  trie.registerGreedy('ospf cost', 'Set OSPF cost on interface', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const cost = parseInt(args[0], 10);
    if (isNaN(cost) || cost < 1 || cost > 65535) return 'Error: Invalid cost value (1-65535).';
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    setPendingOspfIf(ifName, { cost });
    return '';
  });

  trie.registerGreedy('ospf dr-priority', 'Set OSPF DR priority on interface', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const priority = parseInt(args[0], 10);
    if (isNaN(priority) || priority < 0 || priority > 255) return 'Error: Invalid priority value (0-255).';
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    setPendingOspfIf(ifName, { priority });
    return '';
  });

  trie.registerGreedy('ospf timer hello', 'Set OSPF hello interval on interface', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const val = parseInt(args[0], 10);
    if (isNaN(val)) return 'Error: Invalid value.';
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    setPendingOspfIf(ifName, { helloInterval: val });
    return '';
  });

  trie.registerGreedy('ospf timer dead', 'Set OSPF dead interval on interface', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const val = parseInt(args[0], 10);
    if (isNaN(val)) return 'Error: Invalid value.';
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    setPendingOspfIf(ifName, { deadInterval: val });
    return '';
  });

  trie.registerGreedy('ospf network-type', 'Set OSPF network type on interface', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    const genre = args[0].toLowerCase();
    if (!VRP_OSPF_NETWORK_TYPES.has(genre)) return 'Error: Wrong parameter.';
    setPendingOspfIf(ifName, { networkType: genre });
    return '';
  });

  trie.registerGreedy('ospf authentication-mode', 'Set OSPF authentication on interface', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    const mode = args[0].toLowerCase();
    const cle = (depuis: number): string | undefined => {
      const mot = args.findIndex((a, i) => i >= depuis
        && (a.toLowerCase() === 'cipher' || a.toLowerCase() === 'plain'));
      return mot >= 0 ? args[mot + 1] : args[depuis];
    };
    if (mode === 'md5') {
      const keyId = parseInt(args[1] ?? '', 10);
      if (isNaN(keyId)) return 'Error: Incomplete command.';
      setPendingOspfIf(ifName, { authType: 2, md5Keys: new Map([[keyId, cle(2) ?? '']]) });
    } else if (mode === 'simple') {
      setPendingOspfIf(ifName, { authType: 1, authKey: cle(1) });
    } else if (mode === 'null') {
      setPendingOspfIf(ifName, { authType: 0, authKey: undefined });
    } else {
      return 'Error: Wrong parameter found at \'^\' position.';
    }
    return '';
  });

  trie.registerGreedy('ospf retransmit-interval', 'Set OSPF retransmit interval', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const val = parseInt(args[0], 10);
    if (isNaN(val) || val < 1 || val > 65535) return 'Error: Invalid value (1-65535).';
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    setPendingOspfIf(ifName, { retransmitInterval: val });
    return '';
  });

  trie.registerGreedy('ospf transmit-delay', 'Set OSPF transmit delay', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const val = parseInt(args[0], 10);
    if (isNaN(val) || val < 1 || val > 65535) return 'Error: Invalid value (1-65535).';
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    setPendingOspfIf(ifName, { transmitDelay: val });
    return '';
  });

  trie.registerGreedy('undo ospf cost', 'Restore the bandwidth-derived OSPF cost', () => {
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    ctx.r()._getOSPFIntegration().resetInterfaceCost(ifName);
    return '';
  });

  const undoOspfIf: Record<string, OspfInterfaceSettings> = {
    'undo ospf dr-priority': { priority: 1 },
    'undo ospf network-type': { networkType: 'broadcast' },
    'undo ospf authentication-mode': { authType: 0, authKey: '' },
    'undo ospf timer hello': { helloInterval: 10 },
    'undo ospf timer dead': { deadInterval: 40 },
  };
  for (const [cmd, defaults] of Object.entries(undoOspfIf)) {
    trie.registerGreedy(cmd, 'Reset OSPF interface setting', () => {
      const ifName = ctx.getSelectedInterface();
      if (!ifName) return 'Error: No interface selected.';
      setPendingOspfIf(ifName, defaults);
      return '';
    });
  }

  trie.registerGreedy('ospf demand-circuit', 'Configure demand circuit', (_args) => {
    return '';
  });

  trie.registerGreedy('ospf mtu-enable', 'Enable MTU check in DBD packets', () =>
    "Error: This simulator's OSPF engine writes the MTU into a DBD packet but "
    + 'never compares it, so this command would be stored without effect.\nospf mtu-enable');

  trie.registerGreedy('ospf bfd enable', 'Enable BFD on OSPF interface', (_args) => {
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return '';
    setPendingOspfIf(ifName, { bfd: true });
    return '';
  });

  trie.registerGreedy('ospf bfd', 'Set BFD parameters on OSPF interface', (args) => {
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return '';
    const cfg: any = {};
    for (let i = 0; i < args.length; i++) {
      const k = args[i].toLowerCase();
      if (k === 'min-tx-interval' && args[i + 1]) cfg.bfdMinTx = parseInt(args[++i], 10);
      else if (k === 'min-rx-interval' && args[i + 1]) cfg.bfdMinRx = parseInt(args[++i], 10);
      else if (k === 'detect-multiplier' && args[i + 1]) cfg.bfdMultiplier = parseInt(args[++i], 10);
    }
    setPendingOspfIf(ifName, cfg);
    return '';
  });

  trie.registerGreedy('ospf timer retransmit', 'Set OSPF retransmit interval (alias)', (args) => {
    const v = parseInt(args[0] ?? '', 10);
    const ifName = ctx.getSelectedInterface();
    if (!ifName || isNaN(v)) return '';
    setPendingOspfIf(ifName, { retransmitInterval: v });
    return '';
  });

  trie.registerGreedy('ospf trans-delay', 'Set OSPF transmit-delay (alias)', (args) => {
    const v = parseInt(args[0] ?? '', 10);
    const ifName = ctx.getSelectedInterface();
    if (!ifName || isNaN(v)) return '';
    setPendingOspfIf(ifName, { transmitDelay: v });
    return '';
  });

  trie.register('ospf silent-interface', 'Suppress OSPF on this interface', () => {
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return '';
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (ospf) ospf.setPassiveInterface(ifName);
    return '';
  });
  trie.register('undo ospf silent-interface', 'Resume OSPF on this interface', () => {
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return '';
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (ospf) ospf.removePassiveInterface(ifName);
    return '';
  });

  const ospfv3Setting = (
    path: string, description: string, read: (word: string | undefined) => Ospfv3InterfaceSettings | null, initial: Ospfv3InterfaceSettings,
  ) => {
    const apply = (updates: Ospfv3InterfaceSettings) => {
      const ifName = ctx.getSelectedInterface();
      if (!ifName) return 'Error: No interface selected.';
      ctx.r()._getOSPFIntegration().applyV3InterfaceSettings(ifName, updates);
      return '';
    };
    trie.registerGreedy(`ospfv3 ${path}`, description, (args) => {
      if (args.length < 1) return VRP_INCOMPLETE;
      const updates = args.length === 1 ? read(args[0]) : null;
      return updates === null ? VRP_WRONG_PARAMETER : apply(updates);
    });
    trie.register(`undo ospfv3 ${path}`, `Restore the default: ${description}`, () => apply(initial));
  };
  const bounded = (minimum: number, maximum: number, key: keyof Ospfv3InterfaceSettings) => (word: string | undefined) => {
    const value = vrpNumber(word, minimum, maximum);
    return value === null ? null : { [key]: value } as Ospfv3InterfaceSettings;
  };
  ospfv3Setting('cost', 'Set OSPFv3 cost', bounded(1, 65535, 'cost'), { cost: undefined });
  ospfv3Setting('dr-priority', 'Set OSPFv3 DR priority', bounded(0, 255, 'priority'), { priority: 1 });
  ospfv3Setting('timer hello', 'Set OSPFv3 hello interval', bounded(1, 65535, 'helloInterval'), { helloInterval: 10 });
  ospfv3Setting('timer dead', 'Set OSPFv3 dead interval', bounded(1, 65535, 'deadInterval'), { deadInterval: 40 });
  ospfv3Setting('network-type', 'Set OSPFv3 network type', (word) => {
    const networkType = VRP_NETWORK_TYPE_NAMES[word?.toLowerCase() ?? ''];
    return networkType ? { networkType } : null;
  }, { networkType: 'broadcast' });

  trie.registerGreedy('ospfv3', 'Enable OSPFv3 on interface', (args) => {
    if (args.length < 3) return VRP_INCOMPLETE;
    const processId = vrpNumber(args[0], 1, 65535);
    const areaId = parseAreaId(args[2]);
    if (processId === null || args[1].toLowerCase() !== 'area' || areaId === null || args.length > 3) return VRP_WRONG_PARAMETER;
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    ctx.r()._getOSPFIntegration().setV3InterfaceArea(ifName, processId, areaId);
    return '';
  });

  trie.registerGreedy('undo ospfv3', 'Disable OSPFv3 on interface', () => {
    const ifName = ctx.getSelectedInterface();
    if (ifName) ctx.r()._getOSPFIntegration().clearV3InterfaceArea(ifName);
    return '';
  });
}

// ─── Display Commands ────────────────────────────────────────────────

export function registerOSPFDisplayCommands(trie: CommandTrie, getRouter: () => Router): void {
  trie.register('display ospf brief', 'Display OSPF brief information', () => displayOspfBrief(getRouter()));
  trie.register('display ospf peer', 'Display OSPF neighbor information', () => displayOspfPeer(getRouter()));
  trie.register('display ospf peer verbose', 'Display detailed OSPF neighbor information', () => displayOspfPeerVerbose(getRouter()));
  trie.register('display ospf lsdb', 'Display OSPF link-state database', () => displayOspfLsdb(getRouter()));
  trie.registerGreedy('display ospf lsdb router', 'Display Router LSAs', (_args) => displayOspfLsdbTyped(getRouter(), 1));
  trie.registerGreedy('display ospf lsdb network', 'Display Network LSAs', (_args) => displayOspfLsdbTyped(getRouter(), 2));
  trie.registerGreedy('display ospf lsdb summary', 'Display Summary LSAs', (_args) => displayOspfLsdbTyped(getRouter(), 3));
  trie.registerGreedy('display ospf lsdb ase', 'Display External LSAs', (_args) => displayOspfLsdbTyped(getRouter(), 5));
  trie.register('display ospf interface', 'Display OSPF interface information', () => displayOspfInterface(getRouter()));
  trie.register('display ospf interface brief', 'Display OSPF interface brief', () => displayOspfInterfaceBrief(getRouter()));
  trie.register('display ospf vlink', 'Display OSPF virtual links', () => displayOspfVlink(getRouter()));
  trie.register('display ospf abr-asbr', 'Display OSPF border routers', () => displayOspfAbrAsbr(getRouter()));
  trie.register('display ospf statistics', 'Display OSPF statistics', () => displayOspfStatistics(getRouter()));
  trie.register('display ip routing-table protocol ospf', 'Display OSPF routes', () => displayRoutingTableOspf(getRouter()));
  trie.register('display ospf routing', 'Display OSPF routing table', () => displayOspfRouting(getRouter()));

  // OSPFv3 display commands
  trie.register('display ospfv3 peer', 'Display OSPFv3 neighbor information', () => displayOspfv3Peer(getRouter()));
  trie.register('display ospfv3 lsdb', 'Display OSPFv3 link-state database', () => displayOspfv3Lsdb(getRouter()));
  trie.register('display ospfv3 interface', 'Display OSPFv3 interface information', () => displayOspfv3Interface(getRouter()));
  trie.register('display ospfv3 routing-table', 'Display OSPFv3 routing table', () => displayOspfv3Routing(getRouter()));

  trie.register('display ospf cumulative', 'Display OSPF cumulative statistics', () => displayOspfStatistics(getRouter()));
  trie.register('display ospf peer brief', 'Display brief OSPF peer information', () => displayOspfPeer(getRouter()));
  trie.register('display ospf peer last-nbr-down', 'Display last neighbor-down record', () => {
    const ospf = getRouter()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not configured.';
    return [
      `OSPF Process with Router ID ${ospf.getRouterId()}`,
      '          Last Down OSPF Neighbors',
      '',
      ' There is no recorded neighbor down event.',
    ].join('\n');
  });
  trie.registerGreedy('display ospf lsdb nssa', 'Display NSSA LSAs', (_args) => displayOspfLsdbTyped(getRouter(), 7));
  trie.register('display ospf nexthop', 'Display OSPF nexthops', () => {
    const ospf = getRouter()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not configured.';
    return ' OSPF nexthop information: (computed from RIB)';
  });
  trie.register('display ospf sham-link', 'Display OSPF sham-links', () => {
    const links = getRouter()._getOSPFExtraConfig().shamLinks;
    if (!links || links.size === 0) return 'No OSPF sham-links configured.';
    const out: string[] = ['Sham-Link  Area  Source           Destination'];
    for (const [, l] of links) out.push(` ${padToWidth(l.areaId, 10)} ${padToWidth(l.source, 16)} ${l.destination}`);
    return out.join('\n');
  });
  trie.register('display ospf error', 'Display OSPF error statistics', () => 'OSPF errors: 0');
  trie.register('display ospf request-queue', 'Display OSPF request queue',
    () => displayOspfNeighborQueue(getRouter(), 'Request', (_ospf, nbr) => nbr.lsRequestList));
  trie.register('display ospf retrans-queue', 'Display OSPF retransmission queue',
    () => displayOspfNeighborQueue(getRouter(), 'Retransmit', (ospf, nbr) => ospf.lsuRetransmissionOf(nbr).queue));
  trie.registerGreedy('display ospf interface', 'Display OSPF interface (by name)', (args) => {
    if (args.length === 0) return displayOspfInterface(getRouter());
    if ((args[0] || '').toLowerCase() === 'all') return displayOspfInterface(getRouter());
    if ((args[0] || '').toLowerCase() === 'brief') return displayOspfInterfaceBrief(getRouter());
    return displayOspfInterface(getRouter());
  });
  trie.registerGreedy('reset ospf process', 'Restart OSPF process', (_args) => {
    return 'Warning: The OSPF process will be reset. Continue? [Y/N]: Y\nOSPF process reset.';
  });
  trie.registerGreedy('reset ospf', 'Reset OSPF data (counters/process)', (args) => {
    if (args.includes('counters')) return 'OSPF counters reset.';
    if (args.includes('process')) return 'OSPF process reset.';
    return '';
  });
}

type OspfEngineOf = NonNullable<ReturnType<Router['_getOSPFEngineInternal']>>;

const VRP_LSA_TYPE_NAMES: Readonly<Record<number, string>> = {
  1: 'Router', 2: 'Network', 3: 'Sum-Net', 4: 'Sum-Asbr', 5: 'External',
};

function vrpLsaTypeName(lsType: number): string {
  return VRP_LSA_TYPE_NAMES[lsType] ?? String(lsType);
}

function vrpLsdbHeader(ospf: OspfEngineOf): string {
  return `         OSPF Process ${ospf.getProcessId()} with Router ID ${ospf.getRouterId()}`;
}

function displayOspfNeighborQueue(
  router: Router,
  list: 'Request' | 'Retransmit',
  queueOf: (ospf: OspfEngineOf, neighbor: OSPFNeighbor) => readonly LSAHeader[],
): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';
  const lines = ['', vrpLsdbHeader(ospf), `                 OSPF ${list} List`, ''];
  for (const iface of ospf.getInterfaces().values()) {
    for (const neighbor of iface.neighbors.values()) {
      const queue = queueOf(ospf, neighbor);
      if (queue.length === 0) continue;
      lines.push(`  The Router's Neighbor is Router ID ${neighbor.routerId}  Address ${neighbor.ipAddress}`);
      lines.push(`  Interface ${padToWidth(iface.ipAddress, 17)}Area ${iface.areaId}`);
      lines.push(`  ${list} list:`);
      lines.push('       Type       LinkState ID      AdvRouter         Sequence   Age');
      for (const lsa of queue) {
        lines.push(`       ${padToWidth(vrpLsaTypeName(lsa.lsType), 11)}${padToWidth(lsa.linkStateId, 18)}`
          + `${padToWidth(lsa.advertisingRouter, 18)}${padToWidth(lsa.lsSequenceNumber.toString(16).padStart(8, '0'), 11)}${lsa.lsAge}`);
      }
    }
  }
  return lines.join('\n');
}

function displayOspfBrief(router: Router): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';

  const config = ospf.getConfig();
  const lines = [
    `OSPF Process ${config.processId} with Router ID ${config.routerId}`,
    '',
    ' Area    Type   Intf    Adj   LSA',
  ];

  for (const [areaId, area] of config.areas) {
    const areaDB = ospf.getAreaLSDB(areaId);
    const lsaCount = areaDB?.size ?? 0;
    const adjCount = ospf.getFullNeighborCount();
    lines.push(
      ` ${padToWidth(areaId, 8)}${padToWidth(area.type, 7)}${padToWidth(String(area.interfaces.length), 8)}` +
      `${padToWidth(String(adjCount), 6)}${lsaCount}`
    );
  }

  return lines.join('\n');
}

function displayOspfPeer(router: Router): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';

  const neighbors = ospf.getNeighbors();
  const lines = [
    'OSPF Process with Router ID ' + ospf.getRouterId(),
    '                 Neighbor Brief Information',
    '',
    ' Area ID    Interface       Neighbor ID     State',
  ];

  for (const n of neighbors) {
    const iface = ospf.getInterface(n.iface);
    lines.push(
      ` ${padToWidth(iface?.areaId ?? '-', 11)}${padToWidth(n.iface, 16)}${padToWidth(n.routerId, 16)}${n.state}`
    );
  }

  return lines.join('\n');
}

function displayOspfLsdb(router: Router): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';

  const lsdb = ospf.getLSDB();
  const lines = [
    vrpLsdbHeader(ospf),
    `                  Link State Database`,
    '',
  ];

  for (const [areaId, areaDB] of lsdb.areas) {
    lines.push(`                     Area: ${areaId}`);
    lines.push(' Type      LinkState ID    AdvRouter       Age   Len   Sequence');

    for (const [, lsa] of areaDB) {
      lines.push(
        ` ${padToWidth(vrpLsaTypeName(lsa.lsType), 10)}` +
        `${padToWidth(lsa.linkStateId, 16)}${padToWidth(lsa.advertisingRouter, 16)}` +
        `${padToWidth(String(lsa.lsAge), 6)}${padToWidth(String(lsa.length), 6)}` +
        `0x${lsa.lsSequenceNumber.toString(16)}`
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

function displayOspfInterface(router: Router): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';

  const lines: string[] = [];
  for (const [name, iface] of ospf.getInterfaces()) {
    lines.push(` ${name} (${iface.ipAddress})`);
    lines.push(`   Area: ${iface.areaId}  Cost: ${iface.cost}  State: ${iface.state}`);
    lines.push(`   Type: ${iface.networkType}  Priority: ${iface.priority}`);
    lines.push(`   DR: ${iface.dr}  BDR: ${iface.bdr}`);
    lines.push(`   Hello: ${iface.helloInterval}s  Dead: ${iface.deadInterval}s`);
    lines.push(`   Neighbors: ${iface.neighbors.size}`);
    if (iface.passive) lines.push(`   (Passive interface)`);
    lines.push('');
  }

  return lines.join('\n');
}

function displayOspfPeerVerbose(router: Router): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';

  const neighbors = ospf.getNeighbors();
  if (neighbors.length === 0) {
    return `OSPF Process with Router ID ${ospf.getRouterId()}\n\n (No neighbors)`;
  }

  const lines = [
    `OSPF Process with Router ID ${ospf.getRouterId()}`,
    '           Neighbor Detail Information',
    '',
  ];

  for (const n of neighbors) {
    const iface = ospf.getInterface(n.iface);
    const deadInterval = iface ? iface.deadInterval : 40;
    lines.push(` Neighbor ${n.routerId}, address ${n.ipAddress}`);
    lines.push(`   Area ${iface?.areaId ?? '0.0.0.0'} via interface ${n.iface}`);
    lines.push(`   State: ${n.state.toUpperCase()}, Priority: ${n.priority}`);
    const drId = iface?.dr && iface.dr !== '0.0.0.0' ? iface.dr : n.neighborDR;
    const bdrId = iface?.bdr && iface.bdr !== '0.0.0.0' ? iface.bdr : n.neighborBDR;
    lines.push(`   DR: ${drId}  BDR: ${bdrId}`);
    lines.push(`   Dead timer remaining: ${deadInterval}s`);
    lines.push(`   Neighbor up for 00:00:00`);
    lines.push('');
  }

  return lines.join('\n');
}

function displayOspfLsdbTyped(router: Router, lsType: number): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';

  const lsdb = ospf.getLSDB();
  const lines = [
    vrpLsdbHeader(ospf),
    `                  Link State Database`,
    '',
    `                     Type: ${vrpLsaTypeName(lsType)}`,
    ' Type      LinkState ID    AdvRouter       Age   Len   Sequence',
  ];

  for (const [areaId, areaDB] of lsdb.areas) {
    for (const [, lsa] of areaDB) {
      if (lsa.lsType !== lsType) continue;
      lines.push(
        ` ${padToWidth(vrpLsaTypeName(lsa.lsType), 10)}` +
        `${padToWidth(lsa.linkStateId, 16)}${padToWidth(lsa.advertisingRouter, 16)}` +
        `${padToWidth(String(lsa.lsAge), 6)}${padToWidth(String(lsa.length), 6)}` +
        `0x${lsa.lsSequenceNumber.toString(16)}`
      );
    }
  }

  return lines.join('\n');
}

function displayOspfInterfaceBrief(router: Router): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';

  const lines = [
    'Interface       PID   Area            IP Address/Mask    Cost  State Nbrs',
  ];

  for (const [name, iface] of ospf.getInterfaces()) {
    const pid = ospf.getProcessId();
    const area = iface.areaId;
    const ipMask = `${iface.ipAddress}/${maskToCIDR(iface.mask)}`;
    const cost = iface.cost;
    const state = iface.state;
    const nbrs = iface.neighbors.size;
    lines.push(
      `${padToWidth(name, 16)}${padToWidth(String(pid), 6)}${padToWidth(area, 16)}${padToWidth(ipMask, 19)}${padToWidth(String(cost), 6)}${padToWidth(state, 6)}${nbrs}`
    );
  }

  return lines.join('\n');
}

function displayOspfVlink(router: Router): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';

  const extra = router._getOSPFExtraConfig();
  const configVLs = extra.virtualLinks;
  const engineVLs = ospf.getVirtualLinks();

  if (configVLs.size === 0 && engineVLs.size === 0) {
    return `OSPF Process with Router ID ${ospf.getRouterId()}\n\n No virtual links configured`;
  }

  const lines: string[] = [];
  let vlIndex = 0;

  if (engineVLs.size > 0) {
    for (const [peerRid, vl] of engineVLs) {
      const vlIface = vl.iface;
      const neighbor = vlIface.neighbors.get(peerRid);
      const isUp = neighbor?.state === 'Full';
      lines.push(`Virtual Link to router ${peerRid} is ${isUp ? 'up' : 'down'}`);
      lines.push(`  Transit area ${vl.transitAreaId}, Cost ${vlIface.cost}`);
      lines.push(`  State: ${isUp ? 'POINT_TO_POINT' : 'DOWN'}`);
      lines.push(`  Timer: Hello ${vlIface.helloInterval}, Dead ${vlIface.deadInterval}`);
      lines.push('');
      vlIndex++;
    }
  } else {
    for (const [transitAreaId, peerRid] of configVLs) {
      lines.push(`Virtual Link to router ${peerRid} is down`);
      lines.push(`  Transit area ${transitAreaId}, Cost 1`);
      lines.push(`  State: DOWN`);
      lines.push(`  Timer: Hello 10, Dead 40`);
      lines.push('');
      vlIndex++;
    }
  }

  return lines.join('\n');
}

function displayOspfAbrAsbr(router: Router): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';

  const lsdb = ospf.getLSDB();
  const lines = [
    `OSPF Process ${ospf.getProcessId()} with Router ID ${ospf.getRouterId()}`,
    '',
  ];

  const borderRouters: Map<string, { isABR: boolean; isASBR: boolean }> = new Map();

  for (const [, areaDB] of lsdb.areas) {
    for (const [, lsa] of areaDB) {
      if (lsa.lsType !== 1) continue;
      const rLSA = lsa as any;
      const flags = rLSA.flags ?? 0;
      const isABR = !!(flags & 0x01);
      const isASBR = !!(flags & 0x02);
      const rid = lsa.advertisingRouter;
      if (rid === ospf.getRouterId()) continue;
      if (isABR || isASBR) {
        const existing = borderRouters.get(rid);
        if (existing) {
          existing.isABR = existing.isABR || isABR;
          existing.isASBR = existing.isASBR || isASBR;
        } else {
          borderRouters.set(rid, { isABR, isASBR });
        }
      }
    }
  }

  if (borderRouters.size === 0) {
    lines.push(' (No border routers known)');
    return lines.join('\n');
  }

  lines.push('Router         Type');
  for (const [rid, info] of borderRouters) {
    const typeStr = info.isABR && info.isASBR ? 'ABR/ASBR' : info.isABR ? 'ABR' : 'ASBR';
    lines.push(`${padToWidth(rid, 15)}${typeStr}`);
  }

  return lines.join('\n');
}

function displayOspfStatistics(router: Router): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Error: OSPF is not configured.';

  const lsdb = ospf.getLSDB();
  let lsaCount = 0;
  for (const [, areaDB] of lsdb.areas) {
    lsaCount += areaDB.size;
  }

  const neighborCount = ospf.getNeighborCount();
  const fullNeighborCount = ospf.getFullNeighborCount();
  const spfRunCount = ospf.getSpfRunCount();

  const lines = [
    `OSPF statistics:`,
    `  LSA: ${lsaCount} total`,
    `  SPF: ${spfRunCount} runs`,
    `  Neighbors: ${neighborCount}, Adjacent: ${fullNeighborCount}`,
    '',
    '  Area statistics:',
  ];

  for (const [areaId, areaDB] of lsdb.areas) {
    const routerLsas = [...areaDB.values()].filter(l => l.lsType === 1).length;
    const networkLsas = [...areaDB.values()].filter(l => l.lsType === 2).length;
    const summaryLsas = [...areaDB.values()].filter(l => l.lsType === 3).length;
    lines.push(`    Area ${areaId}: ${routerLsas} router LSA(s), ${networkLsas} network LSA(s), ${summaryLsas} summary LSA(s)`);
  }

  return lines.join('\n');
}

function displayRoutingTableOspf(router: Router): string {
  const rt = (router as any).routingTable as any[];
  const lines: string[] = ['OSPF Routing Table:'];
  for (const r of rt) {
    if (r.type === 'ospf') {
      const netStr = r.network.toString();
      const cidr = maskToCIDR(r.mask.toString());
      const nh = r.nextHop ? `via ${r.nextHop}` : 'directly connected';
      lines.push(`O    ${netStr}/${cidr} [110/${r.metric}] ${nh}, ${r.iface}`);
    }
  }
  if (lines.length === 1) lines.push('  (No OSPF routes)');
  return lines.join('\n');
}

export function displayOspfRouting(router: Router): string {
  const ospf = router._getOSPFEngineInternal();
  if (!ospf) return 'Info: OSPF is not running.';
  const rt = router.getRoutingTable();
  const rows: string[] = [];
  let count = 0;
  for (const r of rt) {
    if (r.type !== 'ospf') continue;
    count++;
    const dest = `${r.network.toString()}/${maskToCIDR(r.mask.toString())}`;
    const nh = r.nextHop ? r.nextHop.toString() : r.network.toString();
    rows.push(`${padToWidth(dest, 19)}${padToWidth(String(r.metric), 6)}${padToWidth('Transit', 11)}${padToWidth(nh, 16)}${padToWidth(ospf.getRouterId(), 16)}0.0.0.0`);
  }
  const lines = [
    `OSPF Process ${ospf.getProcessId()} with Router ID ${ospf.getRouterId()}`,
    '         Routing Tables',
    '',
    ' Routing for Network',
    ' Destination        Cost  Type       NextHop         AdvRouter       Area',
    ...rows,
    '',
    ` Total Nets: ${count}`,
    ` Intra Area: 0  Inter Area: ${count}  ASE: 0  NSSA: 0`,
  ];
  return lines.join('\n');
}

// OSPFv3 display commands

function displayOspfv3Peer(router: Router): string {
  const v3 = router._getOSPFv3EngineInternal();
  if (!v3) return 'Info: OSPFv3 is not configured.';
  const neighbors = v3.getNeighbors();
  const lines = [
    `OSPFv3 Process ${v3.getProcessId()} with Router ID ${v3.getRouterId()}`,
    '',
    'Neighbor ID     Pri   State           Interface',
  ];
  for (const n of neighbors) {
    lines.push(`${padToWidth(n.routerId, 16)}${padToWidth(String(n.priority), 6)}${padToWidth(n.state.toUpperCase(), 16)}${n.iface}`);
  }
  return lines.join('\n');
}

function ospfv3Header(engine: OSPFv3Engine): string {
  return `OSPFv3 Process ${engine.getProcessId()} with Router ID ${engine.getRouterId()}`;
}

const OSPFV3_LSA_NAMES: Readonly<Record<number, string>> = {
  0x0008: 'Link-LSA', 0x2001: 'Router-LSA', 0x2002: 'Network-LSA', 0x2003: 'Inter-Area-Prefix-LSA', 0x2004: 'Inter-Area-Router-LSA',
  0x2007: 'NSSA-LSA', 0x2009: 'Intra-Area-Prefix-LSA', 0x4005: 'AS-External-LSA',
};

function displayOspfv3Lsdb(router: Router): string {
  const v3 = router._getOSPFv3EngineInternal();
  if (!v3) return 'Info: OSPFv3 is not configured.';
  const lines = [ospfv3Header(v3), '', '  Link State Database', ''];
  const list = (title: string, lsas: readonly LSA[]) => {
    if (lsas.length === 0) return;
    lines.push(`  ${title}`, `  ${padToWidth('Type', 24)}${padToWidth('LinkState ID', 14)}${padToWidth('Origin Router', 17)}${padToWidth('Age', 6)}Seq#`);
    for (const lsa of lsas) {
      lines.push(`  ${padToWidth(OSPFV3_LSA_NAMES[lsa.lsType] ?? String(lsa.lsType), 24)}${padToWidth(lsa.linkStateId, 14)}`
        + `${padToWidth(lsa.advertisingRouter, 17)}${padToWidth(String(lsa.lsAge), 6)}0x${(lsa.lsSequenceNumber >>> 0).toString(16)}`);
    }
    lines.push('');
  };
  for (const [areaId, areaDB] of v3.getLSDB().areas) list(`Area ${areaId}`, [...v3.linkLSAsInArea(areaId), ...areaDB.values()]);
  list('AS scope', [...v3.getLSDB().external.values()]);
  return lines.join('\n');
}

function displayOspfv3Interface(router: Router): string {
  const v3 = router._getOSPFv3EngineInternal();
  if (!v3) return 'Info: OSPFv3 is not configured.';
  const lines: string[] = [];
  for (const [name, iface] of v3.getInterfaces()) {
    lines.push(` ${name} is ${iface.state === 'Down' ? 'down' : 'up'}`);
    lines.push(`   Interface ID ${iface.interfaceId}, Area ${iface.areaId}, State ${iface.state}`);
    lines.push(`   Network Type: ${iface.networkType}, Cost: ${iface.cost}, Priority: ${iface.priority}`);
    lines.push(`   DR ${iface.dr}, BDR ${iface.bdr}, Hello ${iface.helloInterval}, Dead ${iface.deadInterval}`);
    lines.push('');
  }
  return lines.join('\n');
}

function displayOspfv3Routing(router: Router): string {
  const v3 = router._getOSPFv3EngineInternal();
  if (!v3) return 'Error: OSPFv3 is not configured.';
  const routes = v3.getRoutes();
  if (routes.length === 0) return `${ospfv3Header(v3)}\n\nOSPFv3 routes: (none)`;
  return [
    ospfv3Header(v3), '',
    ...routes.flatMap((route) => [
      ` ${route.network}/${route.mask}  ${route.routeType}  cost ${route.cost}`,
      ...(route.nextHops ?? [route.nextHop]).map((nextHop, index) =>
        `   ${nextHop ? `via ${nextHop}, ` : 'directly connected, '}${route.ifaces?.[index] ?? route.iface}`),
    ]),
  ].join('\n');
}

function maskToCIDR(mask: string): number {
  return new SubnetMask(mask).toCIDR();
}

const VRP_NETWORK_TYPE_WORDS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(VRP_NETWORK_TYPE_NAMES).map(([word, type]) => [type, word]));
const VRP_INTERFACE_DEFAULTS: Readonly<Record<string, unknown>> = { priority: 1, helloInterval: 10, deadInterval: 40, networkType: 'broadcast' };

export function ospfv3InterfaceConfigLinesVrp(router: Router, name: string): string[] {
  const settings = router._getOSPFExtraConfig().v3.interfaces.get(name);
  if (!settings) return [];
  const departs = (key: 'priority' | 'helloInterval' | 'deadInterval' | 'networkType') =>
    settings[key] !== undefined && settings[key] !== VRP_INTERFACE_DEFAULTS[key];
  return [
    ...(settings.area !== undefined ? [` ospfv3 ${settings.processId ?? 1} area ${settings.area}`] : []),
    ...(settings.cost !== undefined ? [` ospfv3 cost ${settings.cost}`] : []),
    ...(departs('priority') ? [` ospfv3 dr-priority ${settings.priority}`] : []),
    ...(departs('helloInterval') ? [` ospfv3 timer hello ${settings.helloInterval}`] : []),
    ...(departs('deadInterval') ? [` ospfv3 timer dead ${settings.deadInterval}`] : []),
    ...(departs('networkType') ? [` ospfv3 network-type ${VRP_NETWORK_TYPE_WORDS[settings.networkType ?? ''] ?? settings.networkType}`] : []),
  ];
}

export function ospfv3ProcessConfigLinesVrp(router: Router): string[] {
  const engine = router._getOSPFv3EngineInternal();
  if (!engine) return [];
  const { v3 } = router._getOSPFExtraConfig();
  const routerId = router._getOSPFIntegration().configuredV3RouterId();
  const options = (settings: { metric?: number; metricType?: number }) => [
    ...(settings.metric !== undefined && settings.metric !== VRP_OSPFV3_IMPORTED_COST ? [`cost ${settings.metric}`] : []),
    ...(settings.metricType === 1 ? ['type 1'] : []),
  ];
  const source = (word: string, settings: { metric?: number; metricType?: number } | undefined) =>
    (settings ? [[` import-route ${word}`, ...options(settings)].join(' ')] : []);
  const lines = [
    '#', `ospfv3 ${engine.getProcessId()}`,
    ...(routerId ? [` router-id ${routerId}`] : []),
    ...(v3.defaultInformation
      ? [[' default-route-advertise', ...(v3.defaultInformation.always ? ['always'] : []), ...options(v3.defaultInformation)].join(' ')] : []),
    ...source('direct', v3.redistributeConnected), ...source('static', v3.redistributeStatic),
    ...[...engine.getConfig().passiveInterfaces].sort().map((name) => ` silent-interface ${name}`),
    ...(v3.distributeList ? [` filter-policy ipv6-prefix ${v3.distributeList.name} ${v3.distributeList.direction === 'in' ? 'import' : 'export'}`] : []),
  ];
  for (const area of engine.getConfig().areas.values()) {
    lines.push(` area ${area.areaId}`);
    if (area.type === 'stub') lines.push('  stub');
    if (area.type === 'totally-stubby') lines.push('  stub no-summary');
    if (area.type === 'nssa') lines.push(`  nssa${area.nssaDefaultInfoOriginate ? ' default-route-advertise' : ''}${area.nssaNoSummary ? ' no-summary' : ''}`);
    if (area.defaultCost !== undefined) lines.push(`  default-cost ${area.defaultCost}`);
    for (const range of area.ranges ?? []) lines.push(`  abr-summary ${range.network} ${range.mask}${range.advertise ? '' : ' not-advertise'}`);
    for (const [transit, peer] of v3.virtualLinks) if (areasEqual(transit, area.areaId)) lines.push(`  vlink-peer ${peer}`);
  }
  return lines;
}
