import { blockPoolsOf, isIppoolListView, renderAllPools, renderBlockPools } from './ippoolRenderer';
import { LOG_FILTER_FIELDS } from '../log/logFilterFields';
import { renderNetlinkInterfaceList } from './kernelViews';
import { conserveModeLines, procMeminfoLines } from './systemLoad';
import { renderArpKernelList, renderSslVpnLoginUsers, renderSslVpnMonitor, sslVpnRowsOf } from './getViews';
import {
  IPv6Address, type IPAddress, type IPv4Packet, type SubnetMask,
} from '../../../../../core/types';
import type { FirewallSession } from '../../../session/SessionTable';
import type { Firewall } from '../../../Firewall';
import type { FirewallLogDraft } from '../../../logging/FirewallLogStore';
import type { PacketContext } from '../../../pipeline/PacketContext';
import {
  portsOf,
} from '../../../diag/PacketCapture';
import { FortiMessages, FORTI_COMMAND_FAIL, commandFailCode } from '../FortiMessages';
import { isValidIPv4, isValidIPv6 } from '../../../../../core/ip';
import { parseAuthFilter, renderAuthList } from './authListRenderer';
import { renderIkeGatewayList, renderVpnTunnelList } from './vpnTunnelRenderer';
import { unquote } from '../runtime/FortiNavigator';
import { referencesTo, renderReference } from '../runtime/references';
import { renderIpv6AddressList, renderIpv6NeighborCache } from './ipv6Renderers';
import type { FortiConfigTree } from '../runtime/FortiConfigTree';
import { formatLogRecord, type FortiLogContext, type FortiLogFormat } from '../log/fortiLogFormat';
import { type LoggedIdentity, trafficDenyLog } from '../log/trafficLog';
import type { FortiDiagnostics } from './FortiDiagnostics';
import { renderDebugFlow } from './debugFlowRenderer';
import { DHCP_DEBUG_APPLICATIONS, isDhcpDebugApplication } from '../../../l3/DhcpDebug';
import { renderDeviceDisks } from './diskViews';
import { isPolicyGroup, renderImplicitGroup, renderIpropeList, renderIpropeShow } from './ipropeRenderer';
import { FLOW_FILTER_HELP, SESSION_FILTER_HELP } from './diagVocabulary';
import { renderSniffer, type SnifferTimestamps } from './snifferRenderer';
import { compileSnifferFilter, type SnifferMatcher } from '../../../diag/SnifferFilter';
import {
  clearFilter, filterIsEmpty, renderSessionList, sessionMatchesFilter,
  type SessionFilter,
} from './sessionListRenderer';
import {
  sessionFamily, type SessionFamily,
} from '../../../session/SessionFamily';

export interface FortiDiagDeps {
  readonly fw: Firewall;
  readonly state: FortiDiagnostics;
  readonly vdom: () => string;
  readonly logFormat: () => FortiLogFormat;
  readonly logContext: () => FortiLogContext;
  readonly configTree: () => FortiConfigTree;
}

import {
  renderSdwanHealthCheck, renderSdwanMembers, renderSdwanService, renderSdwanZones, type SdwanLinkFacts,
} from './sdwanRenderer';
import {
  renderHaChecksum, renderHaChecksumCluster, renderHaStatus, renderStandaloneHaDebug,
} from './haRenderer';
import { renderNtpStatus } from './ntpStatusRenderer';
import { renderLinkMonitorStatus } from './linkMonitorRenderer';
import { renderVipList } from './vipListRenderer';
import { renderDnsProxy } from './dnsProxyRenderer';
import { renderIpConflictCache, renderIpConflictProbes } from './ipConflictRenderer';
import { interfaceType } from '../schema/system';
import type { FortiScope } from '../schema/types';
import { renderIpFrags } from './ipFragsRenderer';
import { renderDeviceList } from './deviceListRenderer';
import { renderSysTop } from './sysTopRenderer';
import { renderBridgeList, renderBridgeHosts } from './brctlRenderer';
import {
  renderAggregateList, renderAggregateDetail, actorStateFlags, type AggregateView,
} from './aggregateRenderer';
import {
  renderLldpNeighborDetails, renderLldpNeighborSummary,
} from './lldpRenderer';
import { selectBundleMemberForFlow } from '@/network/lacp/loadBalance';
import { renderAutodSettings, renderAutodStatistics } from './autodRenderer';
import type { BanCause } from '../../../policy/BannedSources';
import { renderAutoupdateVersions } from './fortiguardRenderer';
import { renderPolicyRoutes, type PolicyRouteFamily, type ProuteContext } from './prouteRenderer';
import { renderRealServers, type VirtualServerView } from './realServerRenderer';
import { renderNic, renderNicList, type NicView } from './nicRenderer';
import {
  renderIfconfigList, type IfconfigAddress, type IfconfigView,
} from './ifconfigRenderer';
import { fortiLogStamp, fortiSystemTime } from './timeCommands';
import {
  describeLogCategories, logFilePrefix, resolveLogCategory, typesOfLogFile,
} from '../log/logCategories';
import { currentLogFile } from '../../../logging/LogRoller';
import { renderLogListing } from '../log/logFileListing';
import type { FirewallLogStore } from '../../../logging/FirewallLogStore';

function vueAgregat(nom: string, deps: FortiDiagDeps): AggregateView | null {
  const spec = deps.fw.getAggregates().get(nom);
  if (!spec) return null;
  const agent = deps.fw.getLacpAgent();
  const membres = spec.members.map((m) => {
    const info = agent.getPortInfo(m);
    const port = deps.fw.getPort(m);
    const synced = info?.bundled === true;
    return {
      name: m,
      up: port?.isOperationallyUp() === true,
      speedMbps: port?.getNegotiatedSpeed() ?? null,
      actorState: actorStateFlags(spec.lacpMode, spec.lacpSpeed, synced),
      partnerState: actorStateFlags(spec.lacpMode, spec.lacpSpeed, synced),
      aggregatorId: info?.groupId ?? 0,
      partnerMac: info?.partner?.systemId ?? '00:00:00:00:00:00',
      linkFailureCount: 0,
      permanentMac: deps.fw.permanentMacOf(m),
    };
  });
  return {
    name: nom,
    up: deps.fw.activeAggregateMembers(nom).length >= Math.max(spec.minLinks, 1),
    lacpMode: spec.lacpMode,
    lacpSpeed: spec.lacpSpeed,
    algorithm: spec.algorithm,
    minLinks: spec.minLinks,
    systemMac: agent.getConfig().systemId,
    members: membres,
  };
}

function diagnoseNetlink(rest: readonly string[], deps: FortiDiagDeps): string {
  const [family, ...tail] = rest;

  if (family === 'aggregate') {
    if (tail[0] === 'list') {
      const vues = [...deps.fw.getAggregates().keys()]
        .map(n => vueAgregat(n, deps))
        .filter((v): v is AggregateView => v !== null);
      return renderAggregateList(vues);
    }
    if (tail[0] === 'name' && tail[1] !== undefined) {
      const vue = vueAgregat(tail[1], deps);
      if (!vue) return `aggregate interface ${tail[1]} does not exist`;
      return renderAggregateDetail(vue);
    }
    return FortiMessages.unknownPath(`netlink aggregate ${tail.join(' ')}`);
  }

  if (family === 'interface' && tail[0] === 'list' && tail.length <= 2) {
    return renderNetlinkInterfaceList(deps.fw, tail[1]);
  }

  if (family === 'port' && tail[0] !== undefined) {
    const vue = vueAgregat(tail[0], deps);
    if (!vue) return `aggregate interface ${tail[0]} does not exist`;
    const actifs = vue.members.filter(m => m.up).map(m => m.name);
    if (actifs.length === 0) return `no member of ${tail[0]} is up`;
    const cle = tail.slice(1).join('|');
    const elu = selectBundleMemberForFlow(actifs, cle || tail[0]);
    return `packet is transmitted from port ${elu}`;
  }

  if (family !== 'brctl') {
    return FortiMessages.unknownPath(`netlink ${rest.join(' ')}`);
  }

  const names = deps.fw.bridgeNames();
  if (tail[0] === 'list') return renderBridgeList(names);

  if (tail[0] === 'name' && tail[1] === 'host' && tail[2] !== undefined) {
    const bridge = tail[2];
    if (!names.includes(bridge)) {
      return `bridge ${bridge} does not exist`;
    }
    const vdom = bridge.slice(0, -'.b'.length);
    return renderBridgeHosts(bridge, deps.fw.getBridge(vdom).entries(), {
      numberOf: (port) => bridgePortNumber(deps, port),
    });
  }

  return FortiMessages.unknownPath(`netlink brctl ${tail.join(' ')}`);
}

function diagnoseLldpRx(rest: readonly string[], deps: FortiDiagDeps): string {
  const agent = deps.fw.getLldpAgent();
  const ports = deps.fw.getPorts().map(p => p.getName());
  if (rest[0] === 'neighbor' && rest[1] === 'summary') {
    return renderLldpNeighborSummary(agent, ports);
  }
  if (rest[0] === 'port' && rest[1] === 'neighbor' && rest[2] === 'details'
    && rest[3] !== undefined) {
    const name = rest[3];
    const index = ports.indexOf(name);
    if (index < 0) return `port ${name} does not exist`;
    return renderLldpNeighborDetails(
      agent, name, index + 1,
      deps.fw.getPort(name)?.getMAC().toString() ?? '');
  }
  return FortiMessages.unknownPath(`lldprx ${rest.join(' ')}`);
}

function nicViews(deps: FortiDiagDeps): NicView[] {
  return deps.fw.getPorts().map(port => ({
    name: port.getName(),
    currentMac: port.getMAC().toString(),
    permanentMac: deps.fw.permanentMacOf(port.getName()),
    adminUp: !port.isAdminDown(),
    linkUp: port.isOperationallyUp(),
    speed: port.getNegotiatedSpeed(),
    duplex: port.getNegotiatedDuplex() === 'full' ? 'Full' : 'Half',
    counters: port.getCounters(),
  }));
}

interface AddressedPort {
  getIPAddress(): IPAddress | null;
  getSubnetMask(): SubnetMask | null;
}

function ifconfigAddress(port: AddressedPort): IfconfigAddress | undefined {
  const ip = port.getIPAddress();
  const mask = port.getSubnetMask();
  if (ip === null || mask === null) return undefined;
  if (ip.isUnspecified()) return undefined;
  return { ip, mask };
}

function ifconfigViews(deps: FortiDiagDeps): IfconfigView[] {
  return deps.fw.getPorts().map(port => ({
    name: port.getName(),
    hardwareAddress: port.getMAC().toString().toUpperCase(),
    address: ifconfigAddress(port),
    adminUp: !port.isAdminDown(),
    linkUp: port.isOperationallyUp(),
    mtu: port.getMTU(),
    counters: port.getCounters(),
  }));
}

export function runFnsysctl(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === 'ifconfig') return renderIfconfigList(ifconfigViews(deps));
  return FortiMessages.unknownPath(`fnsysctl ${rest.join(' ')}`, 'fnsysctl');
}

function virtualServers(deps: FortiDiagDeps): VirtualServerView[] {
  const views: VirtualServerView[] = [];
  for (const rule of deps.fw.getNatPolicy().ordered()) {
    const translation = rule.destinationTranslation;
    if (translation?.kind !== 'load-balance') continue;
    if (translation.pool === undefined) continue;

    const pool = deps.fw.getRealServerPool(translation.pool);
    if (!pool) continue;
    views.push({ name: translation.pool, servers: pool.view() });
  }
  return views;
}

function policyRouteContext(deps: FortiDiagDeps): ProuteContext {
  return {
    vdom: deps.vdom(),
    interfaceIndex: (name) => bridgePortNumber(deps, name),
    stamp: (at) => fortiLogStamp(deps.fw, at),
  };
}

export function listPolicyRoutes(family: PolicyRouteFamily, deps: FortiDiagDeps): string {
  const routes = family === 'policy' ? deps.fw.getPolicyRoutes().ordered() : [];
  return renderPolicyRoutes(routes, policyRouteContext(deps), family);
}

function bridgePortNumber(deps: FortiDiagDeps, port: string): number {
  const index = deps.fw.getPorts().findIndex(known => known.getName() === port);
  return index < 0 ? 0 : index + 1;
}

function diagnoseIps(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === 'anomaly' && rest[1] === 'list') {
    return ['list nids meter:', `total # of nids meters: ${deps.fw.dosMeterCount()}.`].join('\n');
  }
  return FortiMessages.unknownPath(`ips ${rest.join(' ')}`);
}

export function runDiagnose(rest: readonly string[], deps: FortiDiagDeps): string {
  const [family, ...tail] = rest;
  if (family === 'sys') return diagnoseSession(tail, deps);
  if (family === 'debug') return diagnoseDebug(tail, deps);
  if (family === 'firewall') return diagnoseIprope(tail, deps);
  if (family === 'sniffer') return diagnoseSniffer(tail, deps);
  if (family === 'vpn') return diagnoseVpn(tail, deps);
  if (family === 'ipv6') return diagnoseIpv6(tail, deps);
  if (family === 'ip') return diagnoseIp(tail, deps);
  if (family === 'test') return diagnoseTest(tail, deps);
  if (family === 'automation') return diagnoseAutomation(tail, deps);
  if (family === 'netlink') return diagnoseNetlink(tail, deps);
  if (family === 'lldprx') return diagnoseLldpRx(tail, deps);
  if (family === 'log') return diagnoseLog(tail, deps);
  if (family === 'snmp') return diagnoseSnmp(tail, deps);
  if (family === 'user') return diagnoseUser(tail, deps);
  if (family === 'ips') return diagnoseIps(tail, deps);
  if (family === 'hardware') {
    if (tail[0] === 'sysinfo' && tail[1] === 'conserve') {
      return conserveModeLines(deps.fw.getSystemLoad()).join('\n');
    }
    if (tail[0] === 'sysinfo' && tail[1] === 'memory') {
      return procMeminfoLines(deps.fw.getSystemLoad()).join('\n');
    }
    if (tail[0] === 'deviceinfo' && tail[1] === 'disk') return renderDeviceDisks(deps.fw.getProfile().logDisk, deps.fw.serialNumber(), deps.fw.logDiskUsedBytes());
    if (tail[0] === 'deviceinfo' && tail[1] === 'nic') {
      const named = tail[2];
      if (named === undefined) return renderNicList(nicViews(deps));

      const nic = nicViews(deps).find(view => view.name === named);
      return nic ? renderNic(nic) : FortiMessages.unknownKey(named);
    }
    return FortiMessages.unknownPath(`hardware ${tail.join(' ')}`);
  }
  if (family === 'autoupdate') {
    if (tail[0] !== 'versions') {
      return FortiMessages.unknownPath(`autoupdate ${tail.join(' ')}`);
    }
    return renderAutoupdateVersions(deps.fw.getFortiGuard().list(),
      at => fortiSystemTime(deps.fw, at));
  }
  return FortiMessages.unknownPath(rest.join(' '));
}

function diagnoseCmdb(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] !== 'refcnt' || rest[1] !== 'show') {
    return FortiMessages.unknownPath(`sys cmdb ${rest.join(' ')}`);
  }

  const datasource = unquote(rest[2] ?? '');
  const given = unquote(rest[3] ?? '');
  if (datasource.length === 0) {
    return FortiMessages.incomplete('`<path.object.attribute> <value>`');
  }

  const words = datasource.split(/[.:]/);
  const tree = deps.configTree();
  for (let take = Math.min(words.length, 4); take >= 1; take--) {
    const path = words.slice(0, take);
    if (!tree.spec(path)) continue;
    const key = given.length > 0 ? given : words.slice(take + 1).join('.');
    if (key.length === 0) {
      return FortiMessages.incomplete('`<path.object.attribute> <value>`');
    }
    return referencesTo(tree, path, key).map(renderReference).join('\n');
  }
  return FortiMessages.unknownPath(datasource);
}

function diagnoseCheckused(rest: readonly string[], deps: FortiDiagDeps): string {
  const datasource = unquote(rest[0] ?? '');
  const key = unquote(rest[1] ?? '');
  if (datasource.length === 0 || key.length === 0) {
    return FortiMessages.incomplete('`<path.object.mkey> <value>`');
  }

  const words = datasource.split('.');
  const tree = deps.configTree();
  for (let take = Math.min(words.length, 4); take >= 1; take--) {
    const path = words.slice(0, take);
    if (!tree.spec(path)) continue;
    const found = referencesTo(tree, path, key).map(renderReference);
    return found.join('\n');
  }
  return FortiMessages.unknownPath(datasource);
}

const RADIUS_TEST_METHODS: ReadonlyMap<string, string> = new Map([
  ['pap', 'pap'], ['chap', 'chap'], ['mschap2', 'ms_chap_v2'],
]);
const RADIUS_SESSION_ID_SPACE = 2 ** 47;
const GROUP_LABEL = 'Group membership(s) - ';

function groupMembership(groups: readonly string[]): string {
  return groups.map((group, index) => `${index === 0 ? GROUP_LABEL : ' '.repeat(GROUP_LABEL.length)}${group}`).join('\n');
}

async function testLdapServer(deps: FortiDiagDeps, server: string, user: string, password: string): Promise<string> {
  const outcome = await deps.fw.remoteAuthenticate(deps.vdom(), server, user, password);
  if (!outcome.accepted) return `authenticate '${user}' against '${server}' failed!`;
  return [`authenticate '${user}' against '${server}' succeeded!`, groupMembership(outcome.groups ?? [])]
    .filter(line => line !== '').join('\n');
}

async function testRadiusServer(
  deps: FortiDiagDeps, server: string, asked: string, method: string, user: string, password: string,
): Promise<string> {
  const outcome = await deps.fw.remoteAuthenticate(deps.vdom(), server, user, password, method);
  const session = `assigned_rad_session_id=${Math.floor(Math.random() * RADIUS_SESSION_ID_SPACE)} session_timeout=0 secs idle_timeout=0 secs!`;
  if (!outcome.accepted) return `authenticate '${user}' against '${asked}' failed, ${session}`;
  return [`authenticate '${user}' against '${asked}' succeeded, server=primary ${session}`, groupMembership(outcome.groups ?? [])]
    .filter(line => line !== '').join('\n');
}

export type DiagnosticAnswer = string | { readonly awaiting: Promise<string> };

export function diagnoseAuthserver(typed: readonly string[], deps: FortiDiagDeps): DiagnosticAnswer {
  const rest = typed.map(unquote);
  if (rest.length === 0) return FortiMessages.incompleteSubcommand('a server type');
  if (rest[0] === 'local') {
    return rest.length < 4 ? '<group_name> <username> <password> [more_group_names]...' : FortiMessages.unimplemented('test authserver local', 'the local user database is not tested through this command in this simulator.');
  }
  if (rest[0] === 'ldap') {
    if (rest.length < 4) return '<server_name> <username> <password>';
    if (!(deps.configTree().existingTable(['user', 'ldap'])?.has(rest[1]) ?? false)) return `'${rest[1]}' is not a valid ldap server name`;
    return { awaiting: testLdapServer(deps, rest[1], rest[2], rest[3]) };
  }
  if (rest[0] !== 'radius') return FortiMessages.parseError(rest[0]);
  if (rest.length < 5) return FortiMessages.incompleteSubcommand('a RADIUS test');
  const known = deps.configTree().existingTable(['user', 'radius'])?.has(rest[1]) ?? false;
  if (!known) return `'${rest[1]}' is not a valid radius server name`;
  const method = RADIUS_TEST_METHODS.get(rest[2]);
  if (method === undefined) return FortiMessages.parseError(rest[2]);
  return { awaiting: testRadiusServer(deps, rest[1], rest[2], method, rest[3], rest[4]) };
}

function diagnoseAuthd(rest: readonly string[]): string {
  if (rest.length === 0) return FortiMessages.incompleteSubcommand('a daemon view');
  if (rest[0] !== 'fsso') return FortiMessages.parseError(rest[0]);
  if (rest[1] === 'list') return ['----FSSO logons----', 'Total number of logons listed: 0, filtered: 0', '----end of FSSO logons----'].join('\n');
  if (rest[1] === 'server-status' || rest[1] === 'summary') return '';
  return rest[1] === undefined ? FortiMessages.incompleteSubcommand('an FSSO view') : FortiMessages.parseError(rest[1]);
}

function diagnoseAutomation(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === undefined) return FortiMessages.noAttributeInput();
  if (rest[0] !== 'test') return FortiMessages.parseError(rest[0]);
  const name = rest.slice(1).join(' ').replace(/^"(.*)"$/, '$1');
  if (name === '') return FortiMessages.incompleteSubcommand('an automation stitch');
  if (!deps.fw.getAutomation().test(name)) return FortiMessages.tableEntryNotFound('entry', name);
  return `automation test is done. stitch:${name}`;
}

function diagnoseAutod(level: string | undefined, deps: FortiDiagDeps): string {
  const engine = deps.fw.getAutomation();
  if (level === '1') {
    const dumped = engine.toggleDump();
    if (dumped === null) return 'autod log dumping is enabled';
    const total = [...dumped.values()].reduce((sum, count) => sum + count, 0);
    return ['autod log dumping is disabled', 'autod logs dumping summary:', ...[...dumped].map(([id, count]) => `\tlogid:${id} count:${count}`),
      `autod dumped total:${total} logs, num of logids:${dumped.size}`].join('\n');
  }
  if (level === '2') return renderAutodSettings(engine);
  if (level === '3') return renderAutodStatistics(engine, (at) => (at === null ? '' : fortiSystemTime(deps.fw, at)));
  return FortiMessages.unimplemented(`test application autod ${level ?? ''}`.trim(), 'levels 1, 2 and 3 are documented and modelled.');
}

const BAN_CAUSES: Readonly<Record<string, BanCause>> = Object.freeze({
  administrative: 'Administrative', admin: 'Administrative', ips: 'IPS', app: 'APP', av: 'AV', dlp: 'DLP', dos: 'DOS',
});

function renderBannedSources(deps: FortiDiagDeps, family: 'src4' | 'src6' | 'all'): string {
  const rows = deps.fw.getBannedSources().list().filter(ban => family === 'all' || ban.address.includes(':') === (family === 'src6'));
  return ['src-ip-addr       created expires                  cause', ...rows.map(ban =>
    `${ban.address.padEnd(18)}${fortiSystemTime(deps.fw, ban.createdAt)} `
    + `${(ban.expiresAt === null ? 'indefinite' : fortiSystemTime(deps.fw, ban.expiresAt)).padEnd(24)} ${ban.cause}`)].join('\n');
}

function diagnoseBannedIp(rest: readonly string[], deps: FortiDiagDeps): string {
  const [verb, family, address, expiry = '0', cause = 'administrative'] = rest;
  const bans = deps.fw.getBannedSources();
  if (verb === 'list') {
    const wanted = (['src4', 'src6', 'all'] as const).find(candidate => candidate === (family ?? 'src4'));
    return wanted === undefined ? FortiMessages.parseError(family ?? '') : renderBannedSources(deps, wanted);
  }
  if (verb === 'clear') { bans.clear(); return ''; }
  if (verb !== 'add' && verb !== 'delete') return verb === undefined ? FortiMessages.noAttributeInput() : FortiMessages.parseError(verb);
  if (family !== 'src4' && family !== 'src6') return family === undefined ? FortiMessages.incompleteSubcommand('`src4` or `src6`') : FortiMessages.parseError(family);
  if (address === undefined || !(family === 'src4' ? isValidIPv4(address) : isValidIPv6(address))) return FortiMessages.parseError(address ?? family);
  if (verb === 'delete') { bans.lift(address); return ''; }
  const known = BAN_CAUSES[cause.toLowerCase()];
  if (known === undefined || !/^\d+$/.test(expiry)) return FortiMessages.parseError(known === undefined ? cause : expiry);
  bans.ban(address, { cause: known, seconds: Number(expiry) });
  return '';
}

function diagnoseTest(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] !== 'application') {
    return FortiMessages.unknownPath(`test ${rest.join(' ')}`);
  }
  if (rest[1] === undefined) return FortiMessages.noAttributeInput();
  if (rest[1] === 'dnsproxy') return renderDnsProxy(deps.fw, deps.vdom());
  if (rest[1] === 'autod') return diagnoseAutod(rest[2], deps);
  if (rest[1] === 'miglogd' && rest[2] === '54') {
    return renderIpConflictCache(deps.fw.getIpConflictDetection().cache(),
      (iface) => configuredVlanId(deps, iface));
  }
  if (rest[1] === 'miglogd' && rest[2] === '55') {
    return renderIpConflictProbes(deps.fw.getIpConflictDetection().probe());
  }
  if (rest[1] === 'miglogd') return '';
  if (!isDhcpDebugApplication(rest[1])) return FortiMessages.parseError(rest[1]);
  return FortiMessages.unimplemented(`test application ${rest.slice(1).join(' ')}`,
    'only `dnsproxy` and `miglogd` 54 and 55 are modelled in this simulator.');
}

function configuredVlanId(deps: FortiDiagDeps, iface: string): string | undefined {
  const config = deps.configTree().existingTable(['system', 'interface'])?.get(iface);
  return config && interfaceType(config) === 'vlan' ? config.effective('vlanid')[0] : undefined;
}

function diagnoseUser(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === 'banned-ip') return diagnoseBannedIp(rest.slice(1), deps);
  if (rest[0] !== 'device' || rest[1] !== 'list') {
    return FortiMessages.unknownPath(`user ${rest.join(' ')}`);
  }
  return renderDeviceList(deps.fw.getDeviceInventory().list(),
    (vdom) => deps.fw.vdomKernelIndex(vdom), deps.fw.getMonotonicClockMs());
}

function diagnoseSnmp(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] !== 'ip' || rest[1] !== 'frags') {
    return FortiMessages.unknownPath(`snmp ${rest.join(' ')}`);
  }
  return renderIpFrags(deps.fw.getFragmentReassembly().counters());
}

function kernelIndex(deps: FortiDiagDeps, name: string): number {
  const interfaces = deps.fw.getInterfaceTable().names();
  return interfaces.includes(name) ? deps.fw.interfaceIndex(name) : interfaces.length + 1 + deps.fw.vdomKernelIndex(name);
}

function diagnoseIpv6(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === 'address' && rest[1] === 'list') {
    return renderIpv6AddressList({
      indexOf: (iface) => kernelIndex(deps, iface),
      ports: deps.fw.getPorts().filter(port => deps.fw.vdomOfInterface(port.getName()) === deps.vdom()), routes: deps.fw.getIpv6().dataPlane().getRoutingTable(),
      bootMs: deps.fw.getIpv6().dataPlane().neighborCacheNow() - deps.fw.getUptimeMs(), vdom: deps.vdom(),
    });
  }
  if (rest[0] === 'neighbor-cache' && rest[1] === 'list') {
    return renderIpv6NeighborCache(new Map([...deps.fw.getIpv6().dataPlane().getNeighborCache()]
      .filter(([, entry]) => deps.fw.vdomOfInterface(entry.iface) === deps.vdom())));
  }
  return FortiMessages.unknownPath(`ipv6 ${rest.join(' ')}`);
}

function diagnoseIp(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === 'arp' && rest[1] === 'list') {
    return renderArpKernelList(
      deps.fw.getArpService(), (iface) => deps.fw.interfaceIndex(iface), deps.vdom());
  }
  if (rest[0] === 'route' && rest[1] === 'list') return '';
  if (rest[0] !== 'address' || rest[1] !== 'list') {
    return FortiMessages.unknownPath(`ip ${rest.join(' ')}`);
  }
  const lignes: string[] = [];
  for (const iface of deps.fw.listL3Interfaces()) {
    if (!iface.ip || iface.ip === '0.0.0.0') continue;
    lignes.push(`IP=${iface.ip}->${iface.ip}/${iface.mask ?? '255.255.255.255'}`
      + ` index=${deps.fw.interfaceIndex(iface.name)} devname=${iface.name}`);
  }
  return lignes.join('\n');
}

function diagnoseHa(rest: readonly string[], deps: FortiDiagDeps): string {
  const ha = deps.fw.getHa();

  if (rest[0] === 'status' && !ha.isClustered()) return renderStandaloneHaDebug();
  if (rest[0] === 'status') {
    return renderHaStatus(ha, {
      model: deps.fw.getProfile().model,
      hostname: deps.fw.getName(),
      now: deps.fw.now(),
      localStamp: (at) => fortiLogStamp(deps.fw, at),
    });
  }
  if (rest[0] === 'checksum' && rest[1] === 'show') return renderHaChecksum(ha);
  if (rest[0] === 'checksum' && rest[1] === 'cluster') return renderHaChecksumCluster(ha);
  if (rest[0] === 'reset-uptime') { ha.resetUptime(); return ''; }
  if (rest[0] === 'pingsvr-secondary-force-reset') { ha.forgivePingServers(); return ''; }
  return FortiMessages.unknownPath(`sys ha ${rest.join(' ')}`);
}

function renderMonitoredInterface(deps: FortiDiagDeps, name: string): string {
  const statuses = deps.fw.linkMonitorStatuses().filter(status => status.config.srcintf === name);
  const down = statuses.length > 0 && statuses.every(status => !status.alive);
  const sessions = deps.fw.getSessionTable().view().find(session => session.ingressInterface === name || session.egressInterface === name);
  const family = (wanted: string): number => sessions.filter(session => sessionFamily(session) === wanted).length;
  return `Interface(${name}): state(${down ? 'down' : 'up'}, since ${fortiSystemTime(deps.fw, deps.fw.now() - deps.fw.getUptimeMs())}), bandwidth(up:0bps, down:0bps), `
    + `session count(IPv4:${family('ipv4')}, IPv6:${family('ipv6')}), tx(${deps.fw.getPort(name)?.getCounters().bytesOut ?? 0} bytes)`;
}

function diagnoseLinkMonitor(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest.length === 0 || rest[0] === 'status') {
    return renderLinkMonitorStatus(
      deps.fw.linkMonitorStatuses(), deps.fw, (at) => fortiSystemTime(deps.fw, at), rest[1]);
  }
  if (rest[0] === 'interface') {
    if (rest[1] === undefined) return 'Interface name is expected.';
    if (!deps.fw.listL3Interfaces().some(iface => iface.name === rest[1])) return `${rest[1]} is not a valid interface.`;
    return renderMonitoredInterface(deps, rest[1]);
  }
  return FortiMessages.unknownPath(`sys link-monitor ${rest.join(' ')}`);
}

function sdwanLinkFacts(deps: FortiDiagDeps): SdwanLinkFacts {
  const { fw } = deps;
  return {
    interfaceIndex: name => fw.interfaceIndex(name),
    sourceOf: iface => fw.localAddressOf(iface),
    availableKbps: iface => fw.availableBandwidthKbps(iface),
    addressRanges: names => fw.getObjectStore().ipv4RangesOf(names),
  };
}

function renderSdwanNeighborStatus(deps: FortiDiagDeps): string {
  const held = (attribute: string): string => deps.configTree().setting('system sdwan', attribute)[0] ?? '0';
  return [
    `SD-WAN neighbor status: hold-down(${held('neighbor-hold-down')}), hold-down-time(${held('neighbor-hold-down-time')}), hold_boot_time(${held('neighbor-hold-boot-time')})`,
    `\tSelected role(standalone) last_secondary_select_time/current_time in seconds 0/${Math.floor(deps.fw.getUptimeMs() / 1000)}`,
  ].join('\n');
}

function diagnoseSdwan(rest: readonly string[], deps: FortiDiagDeps): string {
  const table = deps.fw.getSdwan().getTable();

  const facts = sdwanLinkFacts(deps);

  if (rest[0] === 'health-check') {
    if (rest[1] !== undefined && rest[1] !== 'status') return FortiMessages.parseError(rest[1]);
    return renderSdwanHealthCheck(table, facts, rest[2]);
  }
  if (rest[0] === 'member') return renderSdwanMembers(table, facts);
  if (rest[0] === 'zone') return renderSdwanZones(table, facts);
  if (rest[0] === 'service4') return renderSdwanService(table, facts, rest[1]);
  if (rest[0] === 'service6') return '';
  if (rest[0] === 'neighbor') return renderSdwanNeighborStatus(deps);
  if (rest[0] === 'sla-log' && rest[2] === undefined) return 'Please input <health-check-name> <seq-num> or <health-check-name> <seq-num> <childname>.';
  return FortiMessages.unknownPath(`sys sdwan ${rest.join(' ')}`);
}

function listLogFiles(raw: string | undefined, deps: FortiDiagDeps): string {
  if (raw === undefined || raw === '?') return `Available categories:\n${describeLogCategories()}`;
  const category = resolveLogCategory(raw);
  if (!category) {
    return FortiMessages.valueError(raw,
      `known categories:\n${describeLogCategories()}`);
  }

  const prefix = logFilePrefix(category.type);
  const current = currentLogFile(deps.fw.getLogStore(), prefix);
  return renderLogListing(
    deps.fw, deps.fw.getLogDisk().listing(prefix, current), category.name);
}

const WHOLE_LOG_SEARCHED = 100;
const NO_FAZ_ENABLED = 'No FAZ is enabled.';
const LOG_VIEW_LINES_MIN = 1;
const LOG_VIEW_LINES_MAX = 1000;
const FORTI_VALUE_RETURN = -651;

export function runExecuteLog(rest: readonly string[], deps: FortiDiagDeps): string {
  const view = deps.state.logFilter;

  if (rest.length === 0) return FortiMessages.incompleteSubcommand('a log operation');
  if (rest[0] === 'fortianalyzer' && rest[1] === 'test-connectivity') return NO_FAZ_ENABLED;
  if (rest[0] === 'list') return listLogFiles(rest[1], deps);
  if (rest[0] === 'filter' && rest.length === 1) return FortiMessages.incompleteSubcommand('a log filter');
  if (rest[0] === 'filter') return setLogFilter(rest.slice(1), deps);
  if (rest[0] !== 'display') return FortiMessages.parseError(rest[0]);

  const selection = {
    type: view.category,
    subtype: view.subtype,
    level: view.level,
    fields: view.fields,
  };
  const found = deps.fw.getLogStore().countMatching(selection);
  const selected = deps.fw.getLogStore().select({ ...selection, viewLines: 0 });
  const first = view.startLine - 1;
  const records = view.viewLines > 0 ? selected.slice(first, first + view.viewLines) : selected.slice(first);

  const entete = [`${found} logs found.`, `${records.length} logs returned.`];
  if (records.length === 0) return entete.join('\n');

  const context = deps.logContext();
  const format = deps.logFormat();
  return [
    ...entete,
    `${WHOLE_LOG_SEARCHED.toFixed(1)}% of logs has been searched.`,
    '',
    ...records.map((record, index) =>
      `${index + 1}: ${formatLogRecord(record, format, context)}`),
  ].join('\n');
}

export function deniedLog(
  context: PacketContext, now: number, identity?: LoggedIdentity,
): FirewallLogDraft {
  const packet = context.originalPacket as IPv4Packet;
  const ports = portsOf(packet);

  return trafficDenyLog({
    now,
    sourceIP: packet.sourceIP.toString(),
    sourcePort: ports.source,
    destIP: packet.destinationIP.toString(),
    destPort: ports.destination,
    protocol: packet.protocol,
    ingressInterface: context.ingressPort,
    egressInterface: context.egressPort ?? '',
    policyId: context.matchedPolicy?.implicit === false
      ? context.matchedPolicy.id
      : '0',
    identity,
  });
}

function diagnoseVxlan(rest: readonly string[], deps: FortiDiagDeps): string {
  const fw = deps.fw;
  const select = (name: string | undefined): readonly string[] | string => {
    if (name === undefined) return fw.vxlanDeviceNames();
    return fw.vxlanDeviceView(name) === undefined ? FortiMessages.unknownKey(name) : [name];
  };
  if (rest[0] === 'device' && rest[1] === 'list') {
    return fw.vxlanDeviceNames().map((name) => {
      const device = fw.vxlanDeviceView(name)!;
      return `${name}: vni=${device.vni} dstport=${device.port} local=${device.localIp || '0.0.0.0'} underlay=${device.underlay}`;
    }).join('\n');
  }
  if (rest[0] === 'fdb' && (rest[1] === 'list' || rest[1] === 'stat')) {
    const names = select(rest[2]);
    if (typeof names === 'string') return names;
    const agent = fw.getVxlanAgent();
    const lines: string[] = [];
    let learned = 0;
    for (const name of names) {
      const device = fw.vxlanDeviceView(name)!;
      for (const ip of agent.listRemoteVteps(device.vni).map((vtep) => vtep.remoteVtepIp)) {
        lines.push(`mac=00:00:00:00:00:00 state=0x00 flags=0x00 remote_ip=${ip} port=${device.port} vni=${device.vni} ifindex=0`);
      }
      for (const entry of agent.listMacTable().filter((row) => row.vni === device.vni)) {
        learned++;
        lines.push(`mac=${entry.mac} state=0x02 flags=0x00 remote_ip=${entry.remoteVtepIp} port=${device.port} vni=${device.vni} ifindex=0`);
      }
    }
    if (rest[1] === 'list') return lines.join('\n');
    return [`total=${lines.length}`, `learned=${learned}`, `static=${lines.length - learned}`].join('\n');
  }
  return FortiMessages.unknownPath(`sys vxlan ${rest.join(' ')}`);
}

function diagnoseSession(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === 'vxlan') return diagnoseVxlan(rest.slice(1), deps);
  if (rest[0] === 'sdwan') return diagnoseSdwan(rest.slice(1), deps);
  if (rest[0] === 'link-monitor') return diagnoseLinkMonitor(rest.slice(1), deps);
  if (rest[0] === 'ha') return diagnoseHa(rest.slice(1), deps);
  if (rest[0] === 'top') return renderSysTop(deps.fw);
  if (rest[0] === 'checkused') return diagnoseCheckused(rest.slice(1), deps);
  if (rest[0] === 'cmdb') return diagnoseCmdb(rest.slice(1), deps);
  if (rest[0] === 'ntp') {
    if (rest[1] !== 'status') return FortiMessages.unknownPath(`sys ${rest.join(' ')}`);
    return renderNtpStatus(deps.fw);
  }

  if (rest[0] !== 'session' && rest[0] !== 'session6') {
    return FortiMessages.unknownPath(`sys ${rest.join(' ')}`);
  }

  const family: SessionFamily = rest[0] === 'session6' ? 'ipv6' : 'ipv4';
  const verb = rest[1];
  const filter = family === 'ipv6'
    ? deps.state.session6Filter : deps.state.sessionFilter;
  const inFamily = (session: FirewallSession) =>
    sessionFamily(session) === family && sessionMatchesFilter(session, filter);

  if (verb === 'stat') {
    const view = deps.fw.getSessionTable().view();
    const active = view.find(session => sessionFamily(session) === family).length;
    const counters = view.statistics().byFamily[family];
    return `misc info: session_count=${active}`
      + ' setup_rate=0 exp_count=0 clash=0\n'
      + `sessions created=${counters.created} closed=${counters.closed}`;
  }

  if (verb === 'filter') return setSessionFilter(rest.slice(2), filter);

  if (verb === 'clear') {
    const cleared = deps.fw.getSessionTable().clearMatching(inFamily);
    return filterIsEmpty(filter)
      ? `${cleared} sessions cleared (no filter set: the whole table)`
      : `${cleared} sessions cleared`;
  }

  const forwarded = deps.fw.getSessionTable().view().find(inFamily);
  const local = family === 'ipv4' ? deps.fw.localOriginatedSessions().filter(inFamily) : [];
  return renderSessionList([...forwarded, ...local], {
    now: () => deps.fw.now(),
    interfaces: deps.fw.getInterfaceTable(),
    routes: deps.fw.getRouteTable(),
    vdom: deps.fw.vdomKernelIndex(deps.vdom()),
    family,
    nextHop6: (destination) => nextHopIpv6(deps, destination),
    interfaceIp6: (iface) => deps.fw.getPort(iface)?.getGlobalIPv6()?.toString() ?? null,
    helperFor: (protocol, port) => deps.fw.getSessionHelpers().helperFor(protocol, port),
  });
}

function nextHopIpv6(
  deps: FortiDiagDeps, destination: string,
): { iface: string; nextHop: string } | null {
  const route = deps.fw.getIpv6().dataPlane().lookupRoute(new IPv6Address(destination));
  if (!route?.nextHop) return null;
  return { iface: route.iface, nextHop: route.nextHop.toString() };
}

export const SESSION_FILTER_FIELDS: readonly string[] =
  Object.freeze(SESSION_FILTER_HELP.map(([keyword]) => keyword));

function invalidAddress(value: string): string {
  return `invalid IP format: "${value}"\n${FORTI_COMMAND_FAIL}`;
}

function invalidPort(): string {
  return `values must be in range 0-65535\n${FORTI_COMMAND_FAIL}`;
}

function validPort(value: string): number | null {
  const port = Number.parseInt(value, 10);
  return /^\d+$/.test(value) && port >= 0 && port <= 65535 ? port : null;
}

function assignSessionFilter(
  filter: SessionFilter, name: string, value: string,
): string | null {
  switch (name) {
    case 'src':
      if (!isValidIPv4(value) && !isValidIPv6(value)) return invalidAddress(value);
      filter.src = value; return null;
    case 'dst':
      if (!isValidIPv4(value) && !isValidIPv6(value)) return invalidAddress(value);
      filter.dst = value; return null;
    case 'sport':
    case 'dport': {
      const port = validPort(value);
      if (port === null) return invalidPort();
      filter[name] = port; return null;
    }
    case 'proto': filter.proto = Number.parseInt(value, 10); return null;
    case 'policy': filter.policy = value; return null;
    case 'vd': filter.vd = Number.parseInt(value, 10); return null;
    default:
      return FortiMessages.parseError(name,
        `known filters: ${SESSION_FILTER_FIELDS.join(', ')}, clear.`);
  }
}

export function runSessionFilter(
  words: readonly string[], filter: SessionFilter, perFieldClear: boolean,
): string {
  const [name, value] = words;
  if (name === undefined) return renderSessionFilter(filter);
  if (name === 'clear') {
    if (!perFieldClear || value === undefined || value === 'all') {
      clearFilter(filter);
      return '';
    }
    if (!SESSION_FILTER_FIELDS.includes(value)) {
      return FortiMessages.parseError(value,
        `known filters: ${SESSION_FILTER_FIELDS.join(', ')}, all.`);
    }
    delete filter[value as keyof SessionFilter];
    return '';
  }
  if (!SESSION_FILTER_FIELDS.includes(name)) {
    return FortiMessages.parseError(name, `known filters: ${SESSION_FILTER_FIELDS.join(', ')}, clear.`);
  }
  if (value === undefined) {
    return name === 'src' ? `source ip: ${filter.src ?? 'any'}` : FortiMessages.incomplete('the filter value');
  }
  return assignSessionFilter(filter, name, value) ?? '';
}

function setSessionFilter(words: readonly string[], filter: SessionFilter): string {
  return runSessionFilter(words, filter, false);
}

function renderSessionFilter(filter: SessionFilter): string {
  const shown = (value: unknown): string =>
    value === undefined || value === null || Number.isNaN(value) ? 'any' : String(value);

  return [
    'session filter:',
    `\tvd: ${shown(filter.vd)}`,
    '\tsintf: any',
    '\tdintf: any',
    `\tproto: ${shown(filter.proto)}`,
    '\tproto-state: any',
    `\tsource ip: ${shown(filter.src)}`,
    "\tNAT'd source ip: any",
    `\tdest ip: ${shown(filter.dst)}`,
    `\tsource port: ${shown(filter.sport)}`,
    "\tNAT'd source port: any",
    `\tdest port: ${shown(filter.dport)}`,
    `\tpolicy id: ${shown(filter.policy)}`,
    '\texpire: any',
    '\tduration: any',
    '\tstate1: any',
    '\tstate2: any',
  ].join('\n');
}

function diagnoseDebug(rest: readonly string[], deps: FortiDiagDeps): string {
  const state = deps.state.debugFlow;

  if (rest[0] === 'reset') { deps.state.resetDebug(); deps.fw.getDhcpDebug().reset(); deps.fw.clearTraces(); return ''; }
  if (rest[0] === 'authd') return diagnoseAuthd(rest.slice(1));
  if (rest[0] === 'application') return setDebugApplication(rest.slice(1), deps);
  if (rest[0] === 'console') return setDebugConsole(rest.slice(1), deps);
  if (rest[0] === 'enable') {
    deps.fw.getDhcpDebug().setEnabled(true);
    state.enabled = true;
    const text = state.traceCount > 0 ? renderDebugFlow(deps.fw.recentTraces(), state, deps.vdom()) : '';
    state.nextTraceId += Math.max(1, countTraces(text));
    return state.showConsole ? text : '';
  }
  if (rest[0] === 'disable') { state.enabled = false; deps.fw.getDhcpDebug().setEnabled(false); return ''; }
  if (rest[0] !== 'flow') return FortiMessages.unknownPath(rest.join(' '));

  if (rest[1] === 'filter') return setFlowFilter(rest.slice(2), deps);
  if (rest[1] === 'show') return setFlowShow(rest.slice(2), deps);
  if (rest[1] === 'trace') {
    if (rest[2] === 'stop') { state.traceCount = 0; return ''; }
    const count = Number.parseInt(rest[3] ?? '', 10);
    state.traceCount = Number.isFinite(count) ? count : 1;
    return '';
  }
  return FortiMessages.unknownPath(rest.join(' '));
}

function setDebugApplication(words: readonly string[], deps: FortiDiagDeps): string {
  const [name, raw] = words;
  if (name === undefined) return '';
  if (!isDhcpDebugApplication(name)) {
    return FortiMessages.parseError(name, `known daemons: ${DHCP_DEBUG_APPLICATIONS.join(', ')}.`);
  }
  if (raw === undefined) return FortiMessages.incomplete('a debug level');
  const level = Number(raw);
  if (!/^-?\d+$/.test(raw)) return FortiMessages.invalidDebugLevel(raw);
  deps.fw.getDhcpDebug().setLevel(name, level);
  return level === 0 ? '' : FortiMessages.debugTimeout();
}

function setDebugConsole(words: readonly string[], deps: FortiDiagDeps): string {
  if (words.length === 0) return FortiMessages.incomplete('`timestamp`');
  if (words[0] !== 'timestamp') return FortiMessages.unknownPath(`debug console ${words.join(' ')}`.trim());
  const value = words[1];
  if (value !== 'enable' && value !== 'disable') return FortiMessages.incomplete('`enable` or `disable`');
  deps.fw.getDhcpDebug().setTimestamp(value === 'enable');
  return '';
}

const FLOW_SHOW_TEXT = {
  'function-name': (on: boolean): string => (on ? 'show function name' : 'do not show function name'),
  iprope: (on: boolean): string => (on ? 'show trace messages about iprope' : 'do not show trace messages about iprope'),
} as const;

function setFlowShow(words: readonly string[], deps: FortiDiagDeps): string {
  const flow = deps.state.debugFlow;
  const [option, value] = words;
  if (option === undefined) return `${FLOW_SHOW_TEXT['function-name'](flow.showFunctionName)}\n${FLOW_SHOW_TEXT.iprope(flow.showIprope)}`;
  if (option !== 'function-name' && option !== 'iprope') return FortiMessages.parseError(option, 'expected `function-name` or `iprope`.');
  if (value !== undefined && value !== 'enable' && value !== 'disable') return FortiMessages.parseError(value, '`enable` or `disable`.');
  if (value !== undefined) {
    if (option === 'function-name') flow.showFunctionName = value === 'enable';
    else flow.showIprope = value === 'enable';
  }
  return FLOW_SHOW_TEXT[option](option === 'function-name' ? flow.showFunctionName : flow.showIprope);
}

function renderFlowFilter(deps: FortiDiagDeps): string {
  const filter = deps.state.debugFlow.filter;
  const shown = (value: unknown, fallback: string): string =>
    value === undefined || value === null || Number.isNaN(value)
      ? fallback : String(value);

  return [
    `vf: ${shown(filter.vd, 'any')}`,
    `\tproto: ${shown(filter.proto, 'any')}`,
    `\tHost addr: ${shown(filter.addr, 'any')}`,
    `\tHost saddr: ${shown(filter.saddr, 'any')}`,
    `\tHost daddr: ${shown(filter.daddr, 'any')}`,
    `\tport: ${shown(filter.port, 'any')}`,
    `\tsport: ${shown(filter.sport, 'any')}`,
    `\tdport: ${shown(filter.dport, 'any')}`,
  ].join('\n');
}

function setFlowFilter(words: readonly string[], deps: FortiDiagDeps): string {
  const [name, value] = words;
  if (name === undefined) return renderFlowFilter(deps);
  if (name === 'clear') { deps.state.debugFlow.filter = {}; return ''; }
  if (value === undefined) return FortiMessages.incomplete('the filter value');

  const filter = deps.state.debugFlow.filter;
  switch (name) {
    case 'addr':
    case 'saddr':
    case 'daddr':
      if (!isValidIPv4(value)) return invalidAddress(value);
      filter[name] = value; return '';
    case 'port':
    case 'sport':
    case 'dport': {
      const port = validPort(value);
      if (port === null) return invalidPort();
      filter[name] = port; return '';
    }
    case 'proto': filter.proto = Number.parseInt(value, 10); return '';
    case 'vd': filter.vd = value; return '';
    default:
      return FortiMessages.parseError(name,
        `known filters: ${FLOW_FILTER_HELP.map(([keyword]) => keyword).join(', ')}, clear.`);
  }
}

function diagnoseFqdnList(deps: FortiDiagDeps): string {
  const lignes: string[] = [];
  for (const entry of deps.fw.getDnsClient().entries()) {
    lignes.push(`${entry.fqdn}:`);
    for (const address of entry.addresses) {
      lignes.push(`\t${address}\t${entry.ttl}`);
    }
  }
  return lignes.join('\n');
}

function diagnoseIprope(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === 'auth') return diagnoseAuth(rest.slice(1), deps);
  if (rest[0] === 'vip') {
    if (rest[1] === 'list') {
      return renderVipList(deps.fw.getNatPolicy().ordered(), deps.vdom());
    }
    if (rest[1] === 'realserver') {
      if (rest[2] === 'list') {
        return renderRealServers(virtualServers(deps), { vdom: deps.vdom() });
      }
      if (rest[2] === 'clear') {
        for (const virtual of virtualServers(deps)) {
          deps.fw.getRealServerPool(virtual.name)?.clearStats();
        }
        return '';
      }
    }
    return FortiMessages.unknownPath(`firewall ${rest.join(' ')}`);
  }
  if (rest[0] === 'ippool-all' && rest[1] === 'list') return renderAllPools(deps.fw.getIpPools().all(), deps.vdom());
  if (rest[0] === 'ippool') {
    const view = rest[2] ?? 'summary';
    if (rest[1] !== 'list' || !isIppoolListView(view)) return FortiMessages.unknownPath(`firewall ${rest.join(' ')}`);
    return renderBlockPools(view, blockPoolsOf(deps.fw.getIpPools()), deps.vdom());
  }
  if (rest[0] === 'fqdn') {
    if (rest[1] !== 'list') return FortiMessages.unknownPath(`firewall ${rest.join(' ')}`);
    return diagnoseFqdnList(deps);
  }
  if (rest[0] === 'proute6' && rest[1] === 'list') return listPolicyRoutes('policy6', deps);
  if (rest[0] === 'proute') {
    if (rest[1] === 'list') return listPolicyRoutes('policy', deps);
    if (rest[1] === 'clear') {
      deps.fw.getPolicyRoutes().clearCounters(rest[2]);
      return '';
    }
    return FortiMessages.unknownPath(`firewall ${rest.join(' ')}`);
  }
  if (rest[0] !== 'iprope') return FortiMessages.unknownPath(rest.join(' '));

  const options = { zones: deps.fw.getZoneTable(), vdom: 0 };
  const rules = deps.fw.getPolicyStore().ordered();

  if (rest[1] === 'list') {
    if (rest[2] !== undefined && !isPolicyGroup(rest[2])) return renderImplicitGroup(rest[2]);
    return renderIpropeList(rules, options);
  }
  if (rest[1] === 'show') {
    const shown = renderIpropeShow(rest[2] ?? '', rest[3] ?? '', rules, options);
    return shown ?? FortiMessages.unknownKey(`${rest[2] ?? ''} ${rest[3] ?? ''}`.trim());
  }
  return FortiMessages.unknownPath(rest.join(' '));
}

const AUTH_FILTER_CRITERIA: readonly string[] = ['user', 'group', 'policy'];

function renderAuthFilter(filter: { user?: string; group?: string; policyId?: string }): string {
  return [
    'Current filters used to list authenticated policies:',
    `\tPolicy ID: ${filter.policyId ?? 'any'}`,
    `\tUser: ${filter.user ?? 'any'}`,
    `\tGroup: ${filter.group ?? 'any'}`,
    '\tSource(IPv4): any',
    '\tSource(IPv6): any',
    '\tMAC: any',
    '\tMethod: any',
  ].join('\n');
}

function diagnoseAuth(rest: readonly string[], deps: FortiDiagDeps): string {
  const identities = deps.fw.getIdentityTable();

  if (rest[0] === 'list') {
    return renderAuthList(identities, deps.state.authFilter ?? {});
  }
  if (rest[0] === 'clear') {
    identities.clear();
    return '----- all cleared ------';
  }
  if (rest[0] === 'filter') {
    if (rest[1] === 'clear') {
      deps.state.authFilter = {};
      return '';
    }
    if (rest.length === 1) return renderAuthFilter(deps.state.authFilter ?? {});
    const unknown = AUTH_FILTER_CRITERIA.includes(rest[1]) ? undefined : rest[1];
    if (unknown !== undefined) return FortiMessages.parseError(unknown);
    deps.state.authFilter = parseAuthFilter(rest.slice(1));
    return '';
  }
  return FortiMessages.unknownPath(`firewall auth ${rest.join(' ')}`);
}

function tunnelNameOf(rest: readonly string[]): string | undefined {
  return rest.length >= 5 ? rest[3] : rest[2];
}

const SSL_MUX_COUNTERS: readonly string[] = [
  'mux count', 'mux tunnel count', 'mux dat count', 'tx dropped', 'queue dropped', 'unwanted dropped', 'multicast dropped', 'addr not found',
  'dtls found', 'dtls pkt length err', 'dtls pkt decrypt err', 'dtls pkt encrypt err', 'dtls pkt framing err', 'dtls non-ip payload', 'dtls multiple payload',
  'dtls src-ip spoofing', 'max queue length observed', 'total queue length observed',
];
const SSL_MUX_LABEL_WIDTH = 28;

function renderSslMuxStatistics(tunnels: number): string {
  const held: Readonly<Record<string, number>> = { 'mux count': 1, 'mux tunnel count': tunnels };
  return ['name=ssl.root id=0x0', ...SSL_MUX_COUNTERS.map(label => `  ${label.padEnd(SSL_MUX_LABEL_WIDTH)}= ${held[label] ?? 0}`)].join('\n');
}

function diagnoseSsl(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === 'list') return renderSslVpnMonitor(deps.fw);
  if (rest[0] === 'user-session') return renderSslVpnLoginUsers(sslVpnRowsOf(deps.fw));
  if (rest[0] === 'statistics') {
    const web = sslVpnRowsOf(deps.fw, 'web').length;
    const tunnel = sslVpnRowsOf(deps.fw, 'tunnel').length;
    if (web + tunnel === 0) return 'No data yet.';
    return [`SSL VPN statistics:`, `web sessions: ${web}`, `tunnel sessions: ${tunnel}`, `total sessions: ${web + tunnel}`].join('\n');
  }
  if (rest[0] === 'info') return '';
  if (rest[0] === 'mux-stat') return renderSslMuxStatistics(sslVpnRowsOf(deps.fw, 'tunnel').length);
  return FortiMessages.unknownPath(`vpn ssl ${rest.join(' ')}`);
}

function diagnoseVpn(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === 'ike') return diagnoseIke(rest.slice(1), deps);
  if (rest[0] === 'ssl') return diagnoseSsl(rest.slice(1), deps);
  if (rest[0] !== 'tunnel') return FortiMessages.unknownPath(`vpn ${rest.join(' ')}`);

  const tunnels = deps.fw.getTunnelTable();
  if (rest[1] === 'list' && rest[2] === 'name') {
    const wanted = rest[3];
    if (wanted === undefined) return FortiMessages.incomplete('a tunnel name');
    if (!tunnels.getPhase1(wanted)) return 'list ipsec tunnel by names in vd 0';
    return renderVpnTunnelList(tunnels, deps.fw.now(), deps.fw, wanted);
  }
  if (rest[1] === 'list') {
    return tunnels.all().length === 0 ? 'list all ipsec tunnel in vd 0' : renderVpnTunnelList(tunnels, deps.fw.now(), deps.fw);
  }
  if (rest[1] === 'down') {
    const name = tunnelNameOf(rest);
    if (name === undefined) return FortiMessages.incomplete('the tunnel name');
    if (!tunnels.getPhase1(name)) return FortiMessages.unknownPhase2(name);
    deps.fw.bringDownIpsecTunnel(name);
    return '';
  }
  if (rest[1] === 'up') {
    const name = tunnelNameOf(rest);
    if (name === undefined) return FortiMessages.incomplete('the tunnel name');
    if (!tunnels.getPhase1(name)) return FortiMessages.unknownPhase2(name);
    if (deps.fw.bringUpIpsecTunnel(name)) return '';

    const failure = tunnels.stateOf(name)?.failure;
    return FortiMessages.commandFail(failure === undefined || failure === null
      ? `tunnel \`${name}\` did not come up.`
      : `tunnel \`${name}\` did not come up: ${failure}.`);
  }
  if (rest[1] === 'flush') {
    for (const tunnel of tunnels.all()) deps.fw.clearIpsecGateway(tunnel.name);
    return '';
  }
  return FortiMessages.unknownPath(`vpn tunnel ${rest.slice(1).join(' ')}`);
}

const IKE_LOG_FILTER_FIELDS: readonly string[] = [
  'name', 'interface index', 'IPv4 local gw', 'multiple IPv4 local gw', 'IPv4 remote gw',
  'multiple IPv4 remote gw', 'IPv6 local gw', 'multiple IPv6 local gw', 'IPv6 remote gw',
  'multiple IPv6 remote gw', 'dest port',
];

function renderIkeStatus(deps: FortiDiagDeps): string {
  const tunnels = deps.fw.getTunnelTable();
  const established = tunnels.all().filter(tunnel => tunnels.stateOf(tunnel.name)?.establishedAt != null).length;
  return `IKE SA: created ${established}/${established}\nIPsec SA: created ${established}/${established}`;
}

function diagnoseIke(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] === 'status') return renderIkeStatus(deps);
  if (rest[0] === 'counts' || (rest[0] === 'config' && rest[1] === 'list')) return '';
  if (rest[0] === 'log' && rest[1] === 'filter' && rest.length === 2) {
    return ['vd: any', ...IKE_LOG_FILTER_FIELDS.map(field => `\t${field}: any`)].join('\n');
  }
  if (rest[0] !== 'gateway') return FortiMessages.unknownPath(`vpn ike ${rest.join(' ')}`);

  const tunnels = deps.fw.getTunnelTable();
  if (rest[1] === 'list') {
    if (rest[2] === 'name') {
      if (rest[3] === undefined) return FortiMessages.incomplete('a gateway name');
      if (!tunnels.getPhase1(rest[3])) return '';
      return renderIkeGatewayList(tunnels, deps.fw.now(), deps.fw, rest[3]);
    }
    return renderIkeGatewayList(tunnels, deps.fw.now(), deps.fw);
  }
  if (rest[1] === 'flush') {
    for (const tunnel of tunnels.all()) deps.fw.clearIpsecGateway(tunnel.name);
    return '';
  }
  if (rest[1] === 'clear') {
    if (rest.length === 2) return '';
    if (rest[2] !== 'name' || rest[3] === undefined) {
      return FortiMessages.incomplete('`name <gateway>`');
    }
    if (!deps.fw.knowsIpsecGateway(rest[3])) return FortiMessages.unknownKey(rest[3]);
    deps.fw.clearIpsecGateway(rest[3]);
    return '';
  }
  return FortiMessages.unknownPath(`vpn ike gateway ${rest.slice(1).join(' ')}`);
}

export const SNIFFER_SCOPE: FortiScope = 'vdom';

export interface SnifferPlan {
  readonly iface: string;
  readonly expression: string;
  readonly verbosity: number;
  readonly count: number;
  readonly timestamps: SnifferTimestamps;
  readonly matches: SnifferMatcher;
}

export function parseSnifferPlan(
  rest: readonly string[], knownInterface: (name: string) => boolean,
): SnifferPlan | null {
  if (rest[0] !== 'packet') return null;
  const iface = rest[1];
  if (iface === undefined) return null;
  if (iface !== 'any' && !knownInterface(iface)) return null;

  const parsed = splitSnifferArguments(rest.slice(2));
  const filter = compileSnifferFilter(parsed.expression);
  if (filter.ok === false) return null;
  return { iface, matches: filter.matches, ...parsed };
}

function diagnoseSniffer(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] !== 'packet') return FortiMessages.unknownPath(rest.join(' '));

  const iface = rest[1];
  if (iface === undefined) return FortiMessages.incomplete('an interface name');
  if (iface !== 'any' && !deps.fw.capturesOn(iface)) {
    return FortiMessages.unknownKey(iface);
  }

  const parsed = splitSnifferArguments(rest.slice(2));
  const filter = compileSnifferFilter(parsed.expression);
  if (filter.ok === false) {
    return FortiMessages.valueError(parsed.expression, filter.message);
  }

  const { expression, verbosity, count, timestamps } = parsed;
  const frames = deps.fw.getPacketCapture().select({ iface, matches: filter.matches, limit: count });
  const startedAt = frames[0]?.at ?? deps.fw.now();

  return renderSniffer({ iface, expression, verbosity, count, timestamps }, frames, startedAt);
}

function setLogFilter(words: readonly string[], deps: FortiDiagDeps): string {
  const view = deps.state.logFilter;
  const [name, ...tail] = words;

  if (name === undefined) return FortiMessages.incomplete('a filter criterion');
  if (name === 'reset') { deps.state.clearLogFilter(); return ''; }

  if (name === 'category') {
    const raw = tail[0];
    if (raw === '?') return describeLogCategories();
    const category = raw === undefined ? undefined : resolveLogCategory(raw);
    if (!category) return `Available categories:\n${describeLogCategories()}`;
    view.category = category.type;
    view.subtype = category.subtype;
    return '';
  }
  if (name === 'start-line') {
    const first = Number(tail[0] ?? '');
    if (!Number.isInteger(first) || first < 1) return commandFailCode(FORTI_VALUE_RETURN);
    view.startLine = first;
    return '';
  }
  if (name === 'dump') {
    return [
      `category: ${view.category}`, 'device: disk', `start-line: ${view.startLine}`,
      `view-lines: ${view.viewLines > 0 ? view.viewLines : 10}`, 'max-checklines: 0', 'HA member:',
      'log search mode: on-demand', 'pre-fetch-pages: 2', 'Oftp search string:',
    ].join('\n');
  }
  if (name === 'view-lines') {
    const lines = Number(tail[0] ?? '');
    if (!Number.isInteger(lines) || lines < LOG_VIEW_LINES_MIN || lines > LOG_VIEW_LINES_MAX) {
      return commandFailCode(FORTI_VALUE_RETURN);
    }
    view.viewLines = lines;
    return '';
  }
  if (name === 'field') {
    const [field, value] = tail;
    if (field === undefined) return ['Available fields:', ...LOG_FILTER_FIELDS].join('\n');
    if (!LOG_FILTER_FIELDS.includes(field)) return `Invalid field: ${field}`;
    if (value === undefined) { view.fields.delete(field); return ''; }
    view.fields.set(field, unquote(value));
    return '';
  }
  return FortiMessages.parseError(name,
    'known filters: category, field, start-line, view-lines, dump, reset.');
}

export function splitSnifferArguments(
  words: readonly string[],
): { expression: string; verbosity: number; count: number; timestamps: SnifferTimestamps } {
  const joined = words.join(' ');
  const quoted = /^\s*(['"])([\s\S]*?)\1\s*/.exec(joined);

  const expression = quoted
    ? quoted[2]
    : (words[0] === undefined ? '' : unquote(words[0]));
  const tail = quoted
    ? joined.slice(quoted[0].length).split(/\s+/).filter(Boolean)
    : words.slice(1);

  const verbosity = Number.parseInt(tail[0] ?? '1', 10) || 1;
  const count = Number.parseInt(tail[1] ?? '0', 10) || 0;
  const timestamps: SnifferTimestamps = tail[2] === 'a' ? 'absolute' : tail[2] === 'l' ? 'local' : 'relative';
  return { expression: expression === 'none' ? '' : expression, verbosity, count, timestamps };
}

function countTraces(rendered: string): number {
  const seen = new Set<string>();
  for (const match of rendered.matchAll(/trace_id=(\d+)/g)) seen.add(match[1]);
  return seen.size;
}

const TEST_LOG_LEVELS = ['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'information', 'debug'] as const;

function diagnoseLog(rest: readonly string[], deps: FortiDiagDeps): string {
  if (rest[0] !== 'test') return FortiMessages.unknownPath(`log ${rest.join(' ')}`);
  for (const level of TEST_LOG_LEVELS) {
    deps.fw.getLogStore().append({
      at: deps.fw.now(), type: 'event', subtype: 'system', level, id: '0100032001',
      fields: { logdesc: 'Log test message', msg: `Test log message with level ${level}` },
    });
  }
  return '';
}
