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
 *   - Display commands: "display ospf statistics",
 *                       "display ip routing-table protocol ospf",
 *                       "display ospfv3 peer", "display ospfv3 lsdb", "display ospfv3 interface"
 */

import { OSPF_VIEWS, displayOspf, displayOspfOfProcess, vrpLsaTypeName, type OspfView } from './HuaweiOspfViews';
import type { Router } from '../../Router';
import { estAdresseIPv4, huaweiDisplayInterfaceName, refuseMotInattenduVrp } from '../cli-utils';
import { CommandTrie } from '../CommandTrie';
import { IPAddress, IPv6Address, SubnetMask } from '../../../core/types';
import { isValidIPv4 } from '../../../core/ip';
import type { MaximumMetric } from '../../../ospf/LinkStateEngine';
import type { ExternalSummary } from '../../../ospf/ExternalSummary';
import { areasEqual, isBackboneAreaId, parseAreaId, type LSA, type LSAHeader, type OSPFArea, type OSPFAreaType, type OSPFNeighbor, type OSPFNetworkType } from '@/network/ospf/types';
import type { OSPFv3Engine } from '@/network/ospf/OSPFv3Engine';
import type {
  DefaultInformationOriginate, OspfInterfaceSettings, Ospfv2Redistribution, Ospfv3InterfaceSettings, Ospfv3Redistribution,
} from '../../router/RouterOSPFIntegration';
import { VRP_WRONG_PARAMETER } from './HuaweiConfigCommands';
import { vrpRestart, vrpRestartLines } from './vrpOspfRestart';
import type { OspfRestartConfiguration } from '../../router/RouterOSPFIntegration';
import { resolveHuaweiInterfaceName } from './HuaweiDisplayCommands';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

const VRP_INCOMPLETE = 'Error: Incomplete command.';
const VRP_DEFAULT_ROUTE_COST = 1;
const VRP_IMPORTED_COST = 1;
const VRP_IMPORTED_TAG = 1;

const VRP_IMPORTABLE_PROTOCOLS = new Set([
  'direct', 'static', 'rip', 'isis', 'bgp', 'ospf', 'unr',
]);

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
    if (routerId) router.getOspfIntegration().configureRouterId(routerId);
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

interface VrpImportSource {
  readonly protocol: string;
  readonly id?: string;
  readonly words: number;
}

const VRP_NUMBERED_IMPORTS = new Set(['ospf', 'isis', 'rip']);

function vrpImportSource(args: readonly string[]): VrpImportSource | null {
  const protocol = args[0].toLowerCase();
  if (!VRP_IMPORTABLE_PROTOCOLS.has(protocol)) return null;
  const numbered = VRP_NUMBERED_IMPORTS.has(protocol) && /^\d+$/.test(args[1] ?? '');
  return numbered ? { protocol, id: args[1], words: 2 } : { protocol, words: 1 };
}

function storeVrpImport(router: Router, source: VrpImportSource, settings: Ospfv2Redistribution | undefined): void {
  const extra = router._getOSPFExtraConfig();
  if (source.protocol === 'static') extra.redistributeStatic = settings;
  else if (source.protocol === 'direct') extra.redistributeConnected = settings;
  else if (source.protocol === 'rip') extra.redistributeRip = settings;
  else {
    const protocol = source.protocol as NonNullable<typeof extra.redistributeOther>[number]['protocol'];
    const others = (extra.redistributeOther ?? []).filter((other) => other.protocol !== protocol || other.id !== source.id);
    extra.redistributeOther = settings ? [...others, { protocol, id: source.id, ...settings }] : others;
  }
}

const VRP_STUB_ROUTER_STARTUP_SEC = 500;
const VRP_STUB_ROUTER_METRIC = 16711680;
const VRP_DIGEST_MODES = new Set(['md5', 'hmac-md5']);

function vrpStubRouter(args: readonly string[]): MaximumMetric | string {
  const metrics: { summaryMetric?: number; externalMetric?: number } = {};
  let includeStub = false;
  let onStartupSec: number | undefined;
  const following = (index: number, maximum: number, minimum: number): number | null => vrpNumber(args[index], minimum, maximum);
  for (let i = 0; i < args.length; i++) {
    const word = args[i].toLowerCase();
    if (word === 'include-stub') includeStub = true;
    else if (word === 'on-startup') {
      onStartupSec = following(i + 1, 65535, 5) ?? undefined;
      if (onStartupSec !== undefined) i++;
      else if (/^\d/.test(args[i + 1] ?? '')) return VRP_WRONG_PARAMETER;
      onStartupSec ??= VRP_STUB_ROUTER_STARTUP_SEC;
    } else if (word === 'summary-lsa' || word === 'external-lsa') {
      const metric = following(i + 1, 16777215, 1);
      if (metric !== null) i++;
      metrics[word === 'summary-lsa' ? 'summaryMetric' : 'externalMetric'] = metric ?? VRP_STUB_ROUTER_METRIC;
    } else {
      return VRP_WRONG_PARAMETER;
    }
  }
  return { includeStub, onStartupSec, ...metrics };
}

function vrpSummary(args: readonly string[]): ExternalSummary | string {
  if (args.length < 2) return VRP_INCOMPLETE;
  if (!isValidIPv4(args[0]) || !isValidIPv4(args[1])) return VRP_WRONG_PARAMETER;
  const options: { advertise: boolean; tag: number; cost?: number } = { advertise: true, tag: VRP_IMPORTED_TAG };
  for (let i = 2; i < args.length; i++) {
    const word = args[i].toLowerCase();
    if (word === 'not-advertise') { options.advertise = false; continue; }
    if (word !== 'tag' && word !== 'cost') return VRP_WRONG_PARAMETER;
    const value = vrpNumber(args[++i], 0, word === 'tag' ? 4294967295 : 16777214);
    if (value === null) return args[i] === undefined ? VRP_INCOMPLETE : VRP_WRONG_PARAMETER;
    options[word] = value;
  }
  const mask = new SubnetMask(args[1]);
  return { network: new IPAddress(args[0]).networkAddress(mask).toString(), mask: mask.toString(), ...options };
}

const withoutSummary = (held: readonly ExternalSummary[] | undefined, gone: ExternalSummary): ExternalSummary[] =>
  (held ?? []).filter((summary) => summary.network !== gone.network || summary.mask !== gone.mask);

function vrpAuthentication(args: readonly string[]): { authType: 0 | 1 | 2; authKey?: string; md5Keys?: ReadonlyMap<number, string> } | string {
  const mode = args[0]?.toLowerCase();
  if (mode === undefined) return VRP_INCOMPLETE;
  const secret = (from: number): string | undefined => (/^(cipher|plain)$/i.test(args[from] ?? '') ? args[from + 1] : args[from]);
  if (mode === 'null') return { authType: 0 };
  if (mode === 'simple') return { authType: 1, authKey: secret(1) ?? '' };
  if (!VRP_DIGEST_MODES.has(mode)) return VRP_WRONG_PARAMETER;
  if (args[1] === undefined) return { authType: 2 };
  const keyId = vrpNumber(args[1], 1, 255);
  if (keyId === null) return VRP_WRONG_PARAMETER;
  return { authType: 2, md5Keys: new Map([[keyId, secret(2) ?? '']]) };
}

export const vrpAuthenticationLine = (settings: { authType?: number; authKey?: string; md5Keys?: ReadonlyMap<number, string> }): string | null => {
  if (settings.authType === 0) return 'authentication-mode null';
  if (settings.authType === 1) return `authentication-mode simple${settings.authKey ? ` cipher ${settings.authKey}` : ''}`;
  if (settings.authType !== 2) return null;
  const [key] = [...(settings.md5Keys ?? [])];
  return `authentication-mode md5${key ? ` ${key[0]}${key[1] ? ` cipher ${key[1]}` : ''}` : ''}`;
};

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
    if (!ctx.r()._getOSPFEngineInternal()) return 'Error: OSPF is not enabled.';
    ctx.r().getOspfIntegration().configureRouterId(args[0]);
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
    const name = resolveHuaweiInterfaceName(ctx.r(), args.join(' '));
    if (!name) return VRP_WRONG_PARAMETER;
    ospf.setPassiveInterface(name);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('undo silent-interface', 'Remove silent interface', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    const name = resolveHuaweiInterfaceName(ctx.r(), args.join(' '));
    if (!name) return VRP_WRONG_PARAMETER;
    ospf.removePassiveInterface(name);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('default-route-advertise', 'Advertise default route', (args) => {
    const ospf = ctx.r()._getOSPFEngineInternal();
    if (!ospf) return 'Error: OSPF is not enabled.';
    const options = vrpRouteOptions(args, ['always']);
    if (typeof options === 'string') return options;
    const advertised: DefaultInformationOriginate = {
      always: options.always === true, metric: options.metric ?? VRP_DEFAULT_ROUTE_COST, metricType: options.metricType ?? 2,
    };
    ctx.r()._getOSPFExtraConfig().defaultInformation = advertised;
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('lsa-arrival-interval', 'Min LSA arrival interval (ms)', (args) => {
    const interval = vrpNumber(args[0], 0, 10000);
    if (interval === null) return args.length === 0 ? VRP_INCOMPLETE : VRP_WRONG_PARAMETER;
    ctx.r()._getOSPFExtraConfig().timersLsaArrivalMs = interval;
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('lsa-originate-interval', 'Min LSA originate interval (ms)', (args) => {
    const interval = vrpNumber(args[0], 0, 10000);
    if (interval === null) return args.length === 0 ? VRP_INCOMPLETE : VRP_WRONG_PARAMETER;
    ctx.r()._getOSPFExtraConfig().timersLsaIntervalMs = interval;
    ctx.r()._ospfAutoConverge();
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
    const external = args[0]?.toLowerCase() === 'ase';
    const typed = external ? args[1] : args[0];
    const value = vrpNumber(typed, 1, 255);
    if (value === null) return typed === undefined ? VRP_INCOMPLETE : VRP_WRONG_PARAMETER;
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.distance = { ...extra.distance, ...(external ? { external: value } : { intraArea: value, interArea: value }) };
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

  trie.registerGreedy('import-route', 'Import routes from another protocol', (args) => {
    if (args.length < 1) return VRP_INCOMPLETE;
    const source = vrpImportSource(args);
    if (source === null) return VRP_WRONG_PARAMETER;
    const options = vrpRouteOptions(args.slice(source.words), ['tag', 'route-policy']);
    if (typeof options === 'string') return options;
    const settings: Ospfv2Redistribution = {
      subnets: true, metric: options.metric ?? VRP_IMPORTED_COST, metricType: options.metricType ?? 2,
      tag: options.tag ?? VRP_IMPORTED_TAG, ...(options.routePolicy === undefined ? {} : { routePolicy: options.routePolicy }),
    };
    storeVrpImport(ctx.r(), source, settings);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('undo import-route', 'Stop importing routes', (args) => {
    if (args.length < 1) return VRP_INCOMPLETE;
    const source = vrpImportSource(args);
    if (source === null) return VRP_WRONG_PARAMETER;
    storeVrpImport(ctx.r(), source, undefined);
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

  const settleRestart = (restart: OspfRestartConfiguration | undefined): string => {
    ctx.r()._getOSPFExtraConfig().restart = restart;
    ctx.r().getOspfIntegration().tuneRestart();
    return '';
  };
  trie.registerGreedy('graceful-restart', 'Configure graceful restart', (args) => {
    const wanted = vrpRestart(args, ctx.r()._getOSPFExtraConfig().restart);
    return typeof wanted === 'string' ? wanted : settleRestart(wanted);
  });
  trie.registerGreedy('undo graceful-restart', 'Disable graceful restart', (args) => {
    const { restart } = ctx.r()._getOSPFExtraConfig();
    if (args[0]?.toLowerCase() !== 'helper-role') return settleRestart(undefined);
    return settleRestart(restart?.periodSec === undefined ? undefined : { periodSec: restart.periodSec, helper: { enabled: true } });
  });

  trie.register('log-peer-change', 'Log OSPF adjacency changes', () => {
    ctx.r()._getOSPFEngineInternal()?.setAdjacencyLogging(true, false);
    return '';
  });

  trie.registerGreedy('stub-router', 'Advertise the router as a stub router', (args) => {
    const parsed = vrpStubRouter(args);
    if (typeof parsed === 'string') return parsed;
    ctx.r()._getOSPFExtraConfig().maxMetric = parsed;
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('undo stub-router', 'Remove stub router configuration', (_args) => {
    ctx.r()._getOSPFExtraConfig().maxMetric = undefined;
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
    if (!isValidIPv4(args[0])) return VRP_WRONG_PARAMETER;
    const priority = args[1]?.toLowerCase() === 'dr-priority' ? vrpNumber(args[2], 0, 255) : undefined;
    if (priority === null || args.length > (priority === undefined ? 1 : 3)) return VRP_WRONG_PARAMETER;
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.nbmaNeighbors = [...(extra.nbmaNeighbors ?? []).filter((neighbor) => neighbor.ip !== args[0]), { ip: args[0], priority }];
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('undo peer', 'Remove the NBMA neighbor', (args) => {
    if (args.length < 1) return VRP_INCOMPLETE;
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.nbmaNeighbors = (extra.nbmaNeighbors ?? []).filter((neighbor) => neighbor.ip !== args[0]);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('bfd all-interfaces enable', 'Enable BFD on all OSPF interfaces', (_args) => {
    ctx.r()._getOSPFExtraConfig().bfdAllInterfaces = true;
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('asbr-summary', 'Summarize the imported routes', (args) => {
    const summary = vrpSummary(args);
    if (typeof summary === 'string') return summary;
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.summaryAddresses = [...withoutSummary(extra.summaryAddresses, summary), summary];
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('undo asbr-summary', 'Stop summarizing the imported routes', (args) => {
    const summary = vrpSummary(args.slice(0, 2));
    if (typeof summary === 'string') return summary;
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.summaryAddresses = withoutSummary(extra.summaryAddresses, summary);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  const opaqueCapability = (opaque: boolean): string => {
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.capabilities = { ...extra.capabilities, opaque };
    ctx.r().getOspfIntegration().tuneRestart();
    return '';
  };
  trie.register('opaque-capability enable', 'Enable OSPF opaque capability', () => opaqueCapability(true));
  trie.register('undo opaque-capability', 'Disable OSPF opaque capability', () => opaqueCapability(false));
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
    const words = args.map((word) => word.toLowerCase());
    if (words.some((word) => word !== 'no-summary' && word !== 'default-route-advertise')) return VRP_WRONG_PARAMETER;
    ospf.configureNSSA(areaId, {
      noSummary: words.includes('no-summary'), defaultInfoOriginate: words.includes('default-route-advertise'),
    });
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
    if (!areaId) return 'Error: Not in area view.';
    const parsed = vrpAuthentication(args);
    if (typeof parsed === 'string') return parsed;
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.areaAuthentication.set(areaId, (['null', 'simple', 'message-digest'] as const)[parsed.authType]);
    extra.areaKeys.set(areaId, { authKey: parsed.authKey, md5Keys: parsed.md5Keys });
    ctx.r()._getOSPFEngineInternal()?.setAreaAuthentication(areaId, (['null', 'simple', 'message-digest'] as const)[parsed.authType]);
    ctx.r()._ospfAutoConverge();
    return '';
  });

  trie.registerGreedy('undo authentication-mode', 'Remove the area authentication', () => {
    const areaId = getOSPFArea();
    if (!areaId) return 'Error: Not in area view.';
    const extra = ctx.r()._getOSPFExtraConfig();
    extra.areaAuthentication.delete(areaId);
    extra.areaKeys.delete(areaId);
    ctx.r()._getOSPFEngineInternal()?.setAreaAuthentication(areaId, 'null');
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


function vrpNumber(text: string | undefined, minimum: number, maximum: number): number | null {
  if (text === undefined || !/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value >= minimum && value <= maximum ? value : null;
}

interface VrpRouteOptions {
  metric?: number;
  metricType?: 1 | 2;
  tag?: number;
  routePolicy?: string;
  always?: boolean;
}

function vrpRouteOptions(args: readonly string[], accepted: ReadonlyArray<'always' | 'tag' | 'route-policy'>): VrpRouteOptions | string {
  const parsed: VrpRouteOptions = {};
  for (let i = 0; i < args.length; i++) {
    const word = args[i].toLowerCase();
    if (word === 'cost' || word === 'type' || (word === 'tag' && accepted.includes('tag'))) {
      const value = vrpNumber(args[++i], word === 'type' ? 1 : 0, { cost: 16777214, type: 2, tag: 4294967295 }[word]);
      if (value === null) return args[i] === undefined ? VRP_INCOMPLETE : VRP_WRONG_PARAMETER;
      if (word === 'cost') parsed.metric = value;
      else if (word === 'tag') parsed.tag = value;
      else parsed.metricType = value === 1 ? 1 : 2;
    } else if (word === 'always' && accepted.includes('always')) {
      parsed.always = true;
    } else if (word === 'route-policy' && accepted.includes('route-policy')) {
      if (args[++i] === undefined) return VRP_INCOMPLETE;
      parsed.routePolicy = args[i];
    } else {
      return VRP_WRONG_PARAMETER;
    }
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
    const options = vrpRouteOptions(args, ['always']);
    if (typeof options === 'string') return options;
    settings().defaultInformation = {
      always: options.always === true, metric: options.metric ?? VRP_IMPORTED_COST, metricType: options.metricType ?? 2,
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
      const options = vrpRouteOptions(args, ['tag']);
      if (typeof options === 'string') return options;
      settings()[key] = {
        metric: options.metric ?? VRP_IMPORTED_COST, metricType: options.metricType ?? 2, tag: options.tag ?? VRP_IMPORTED_TAG,
      };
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

  const settleRestart = (restart: OspfRestartConfiguration | undefined): string => {
    settings().restart = restart;
    ctx.r().getOspfIntegration().tuneRestart();
    return '';
  };
  trie.registerGreedy('graceful-restart', 'Configure OSPFv3 graceful restart', (args) => {
    const wanted = vrpRestart(args, settings().restart);
    return typeof wanted === 'string' ? wanted : settleRestart(wanted);
  });
  trie.registerGreedy('undo graceful-restart', 'Disable OSPFv3 graceful restart', () => settleRestart(undefined));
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
    const networkType = VRP_NETWORK_TYPE_NAMES[args[0].toLowerCase()];
    if (networkType === undefined) return 'Error: Wrong parameter.';
    setPendingOspfIf(ifName, { networkType });
    return '';
  });

  trie.registerGreedy('ospf authentication-mode', 'Set OSPF authentication on interface', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const ifName = ctx.getSelectedInterface();
    if (!ifName) return 'Error: No interface selected.';
    const parsed = vrpAuthentication(args);
    if (typeof parsed === 'string') return parsed;
    setPendingOspfIf(ifName, parsed);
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
    'undo ospf authentication-mode': { authType: undefined, authKey: undefined, md5Keys: undefined },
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
    'Error: This simulator does not check the MTU of a DBD packet on a VRP router, '
    + 'so this command would be stored without effect.\nospf mtu-enable');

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
  for (const [view, description] of Object.entries(OSPF_VIEWS) as [OspfView, string][]) {
    trie.registerGreedy(`display ospf ${view}`, description, (args) => displayOspf(getRouter(), view, args));
  }
  trie.registerGreedy('display ospf', 'Display OSPF information', (args) => (args.length === 0 ? VRP_INCOMPLETE : displayOspfOfProcess(getRouter(), args)));
  trie.requireArgs('display ospf', 1);
  for (const [view, words] of OSPF_VIEW_KEYWORDS) {
    for (const [word, description] of words) {
      trie.registerGreedy(`display ospf ${view} ${word}`, description, (args) => displayOspf(getRouter(), view, [word, ...args]));
    }
  }
  trie.register('display ospf statistics', 'Display OSPF statistics', () => displayOspfStatistics(getRouter()));

  // OSPFv3 display commands
  trie.register('display ospfv3 peer', 'Display OSPFv3 neighbor information', () => displayOspfv3Peer(getRouter()));
  trie.register('display ospfv3 lsdb', 'Display OSPFv3 link-state database', () => displayOspfv3Lsdb(getRouter()));
  trie.register('display ospfv3 interface', 'Display OSPFv3 interface information', () => displayOspfv3Interface(getRouter()));
  trie.register('display ospfv3 routing-table', 'Display OSPFv3 routing table', () => displayOspfv3Routing(getRouter()));

  trie.register('display ospf cumulative', 'Display OSPF cumulative statistics', () => displayOspfStatistics(getRouter()));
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
  const resetProcess = (): string => {
    getRouter().getOspfIntegration().resetProcess();
    return 'Warning: The OSPF process will be reset. Continue? [Y/N]:y';
  };
  trie.register('reset ospf process', 'Restart OSPF process', resetProcess);
  trie.registerGreedy('reset ospf', 'Reset OSPF data (counters/process)', (args) => {
    const engine = getRouter()._getOSPFEngineInternal();
    const [first, second] = args;
    const action = /^\d+$/.test(first ?? '') ? second : first;
    if (action !== first && engine?.getProcessId() !== Number(first)) return VRP_WRONG_PARAMETER;
    if (action?.toLowerCase() === 'process') return resetProcess();
    if (action?.toLowerCase() === 'counters') { engine?.resetPacketStats(); return ''; }
    return VRP_WRONG_PARAMETER;
  });
}

const OSPF_VIEW_KEYWORDS: ReadonlyArray<readonly [OspfView, ReadonlyArray<readonly [string, string]>]> = [
  ['peer', [['brief', 'Brief information of neighbors'], ['last-nbr-down', 'Last neighbor that went down']]],
  ['interface', [['all', 'Information about all OSPF interfaces']]],
  ['lsdb', [['router', 'Router-LSAs'], ['network', 'Network-LSAs'], ['summary', 'Network-summary-LSAs'], ['asbr', 'ASBR-summary-LSAs'],
    ['ase', 'AS-external-LSAs'], ['nssa', 'NSSA-external-LSAs'], ['self-originate', 'LSAs of this router'],
    ['originate-router', 'LSAs of one advertising router']]],
];

type OspfEngineOf = NonNullable<ReturnType<Router['_getOSPFEngineInternal']>>;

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

export const VRP_NETWORK_TYPE_WORDS: Readonly<Record<string, string>> = Object.fromEntries(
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

function vrpRouteOptionWords(settings: { metric?: number; metricType?: number; tag?: number; routePolicy?: string }): string[] {
  return [
    ...(settings.metric !== undefined && settings.metric !== VRP_IMPORTED_COST ? [`cost ${settings.metric}`] : []),
    ...(settings.metricType === 1 ? ['type 1'] : []),
    ...(settings.tag !== undefined && settings.tag !== VRP_IMPORTED_TAG ? [`tag ${settings.tag}`] : []),
    ...(settings.routePolicy !== undefined ? [`route-policy ${settings.routePolicy}`] : []),
  ];
}

const vrpImportLine = (source: string, settings: Ospfv3Redistribution | undefined): string[] =>
  (settings ? [[` import-route ${source}`, ...vrpRouteOptionWords(settings)].join(' ')] : []);

function vrpAreaLines(area: OSPFArea, defaultCost: number | undefined, networks: readonly { network: string; wildcard: string }[]): string[] {
  return [
    ` area ${area.areaId}`,
    ...networks.map(({ network, wildcard }) => `  network ${network} ${wildcard}`),
    ...(area.type === 'stub' ? ['  stub'] : []),
    ...(area.type === 'totally-stubby' ? ['  stub no-summary'] : []),
    ...(area.type === 'nssa'
      ? [`  nssa${area.nssaDefaultInfoOriginate ? ' default-route-advertise' : ''}${area.nssaNoSummary ? ' no-summary' : ''}`] : []),
    ...(defaultCost !== undefined ? [`  default-cost ${defaultCost}`] : []),
    ...(area.ranges ?? []).map((range) => `  abr-summary ${range.network} ${range.mask}${range.advertise ? '' : ' not-advertise'}`),
  ];
}

const vrpStubRouterLine = (settings: MaximumMetric): string => [
  ' stub-router', ...(settings.onStartupSec !== undefined ? [`on-startup ${settings.onStartupSec}`] : []),
  ...(settings.includeStub ? ['include-stub'] : []),
  ...(settings.summaryMetric !== undefined ? [`summary-lsa ${settings.summaryMetric}`] : []),
  ...(settings.externalMetric !== undefined ? [`external-lsa ${settings.externalMetric}`] : []),
].join(' ');

const vrpSummaryLine = (summary: ExternalSummary): string => [
  ` asbr-summary ${summary.network} ${summary.mask}`, ...(summary.advertise ? [] : ['not-advertise']),
  ...(summary.tag !== undefined && summary.tag !== VRP_IMPORTED_TAG ? [`tag ${summary.tag}`] : []),
  ...(summary.cost !== undefined ? [`cost ${summary.cost}`] : []),
].join(' ');

const AREA_AUTHENTICATION_TYPES = { null: 0, simple: 1, 'message-digest': 2 } as const;

export function ospfProcessConfigLinesVrp(router: Router): string[] {
  const engine = router._getOSPFEngineInternal();
  if (!engine) return [];
  const config = engine.getConfig();
  const configuredRouterId = router.getOspfIntegration().configuredRouterId();
  const extra = router._getOSPFExtraConfig();
  const { defaultInformation, distance, distributeList, spfThrottle } = extra;
  const loadBalancing = (extra as { maximumPaths?: number }).maximumPaths;
  return [
    '#', `ospf ${config.processId}`,
    ...(configuredRouterId && configuredRouterId !== '0.0.0.0' ? [` router-id ${configuredRouterId}`] : []),
    ...(defaultInformation
      ? [[' default-route-advertise', ...(defaultInformation.always ? ['always'] : []), ...vrpRouteOptionWords(defaultInformation)].join(' ')] : []),
    ...(distance?.intraArea !== undefined ? [` preference ${distance.intraArea}`] : []),
    ...(distance?.external !== undefined ? [` preference ase ${distance.external}`] : []),
    ...vrpImportLine('direct', extra.redistributeConnected), ...vrpImportLine('static', extra.redistributeStatic),
    ...vrpImportLine('rip', extra.redistributeRip),
    ...(extra.redistributeOther ?? []).flatMap((other) => vrpImportLine([other.protocol, ...(other.id ? [other.id] : [])].join(' '), other)),
    ...[...config.passiveInterfaces].sort().map((name) => ` silent-interface ${huaweiDisplayInterfaceName(name)}`),
    ...(distributeList
      ? [` filter-policy ${distributeList.prefixListName !== undefined ? `ip-prefix ${distributeList.prefixListName}` : distributeList.aclId}`
        + ` ${distributeList.direction === 'in' ? 'import' : 'export'}`] : []),
    ...(spfThrottle ? [` spf-schedule-interval millisecond ${spfThrottle.initial} ${spfThrottle.hold} ${spfThrottle.max}`] : []),
    ...(extra.maxMetric ? [vrpStubRouterLine(extra.maxMetric)] : []),
    ...(extra.summaryAddresses ?? []).map(vrpSummaryLine),
    ...(extra.nbmaNeighbors ?? []).map((neighbor) => ` peer ${neighbor.ip}${neighbor.priority === undefined ? '' : ` dr-priority ${neighbor.priority}`}`),
    ...(extra.timersLsaArrivalMs !== undefined ? [` lsa-arrival-interval ${extra.timersLsaArrivalMs}`] : []),
    ...(extra.timersLsaIntervalMs !== undefined ? [` lsa-originate-interval ${extra.timersLsaIntervalMs}`] : []),
    ...(loadBalancing !== undefined ? [` maximum load-balancing ${loadBalancing}`] : []),
    ...(extra.capabilities?.opaque ? [' opaque-capability enable'] : []),
    ...vrpRestartLines(extra.restart),
    ...(extra.bfdAllInterfaces ? [' bfd all-interfaces enable'] : []),
    ...[...config.areas.values()].flatMap((area) => {
      const networks = config.networks.filter((network) => areasEqual(network.areaId, area.areaId));
      const peers = [...extra.virtualLinks].filter(([transit]) => areasEqual(transit, area.areaId)).map(([, peer]) => `  vlink-peer ${peer}`);
      const mode = extra.areaAuthentication.get(area.areaId);
      const authentication = mode === undefined
        ? null : vrpAuthenticationLine({ authType: AREA_AUTHENTICATION_TYPES[mode], ...extra.areaKeys.get(area.areaId) });
      const lines = [
        ...vrpAreaLines(area, extra.areaDefaultCost.get(area.areaId), networks), ...(authentication === null ? [] : [`  ${authentication}`]), ...peers,
      ];
      return lines.length > 1 ? lines : [];
    }),
  ];
}

export function ospfv3ProcessConfigLinesVrp(router: Router): string[] {
  const engine = router._getOSPFv3EngineInternal();
  if (!engine) return [];
  const { v3 } = router._getOSPFExtraConfig();
  const routerId = router._getOSPFIntegration().configuredV3RouterId();
  const lines = [
    '#', `ospfv3 ${engine.getProcessId()}`,
    ...(routerId ? [` router-id ${routerId}`] : []),
    ...(v3.defaultInformation
      ? [[' default-route-advertise', ...(v3.defaultInformation.always ? ['always'] : []), ...vrpRouteOptionWords(v3.defaultInformation)].join(' ')] : []),
    ...vrpImportLine('direct', v3.redistributeConnected), ...vrpImportLine('static', v3.redistributeStatic),
    ...[...engine.getConfig().passiveInterfaces].sort().map((name) => ` silent-interface ${huaweiDisplayInterfaceName(name)}`),
    ...vrpRestartLines(v3.restart),
    ...(v3.distributeList ? [` filter-policy ipv6-prefix ${v3.distributeList.name} ${v3.distributeList.direction === 'in' ? 'import' : 'export'}`] : []),
  ];
  for (const area of engine.getConfig().areas.values()) {
    lines.push(...vrpAreaLines(area, area.defaultCost, []));
    for (const [transit, peer] of v3.virtualLinks) if (areasEqual(transit, area.areaId)) lines.push(`  vlink-peer ${peer}`);
  }
  return lines;
}
