import type { AddressObject } from '../../../model/AddressObject';
import type { PortRange, ServiceEntry, ServiceObject } from '../../../model/ServiceObject';
import type { FortiConfigTree } from '../runtime/FortiConfigTree';
import { FIREWALL_ADDRESS, FIREWALL_ADDRESS6, FIREWALL_SERVICE_CUSTOM } from './firewallObjects';
import { PREDEFINED_ADDRESSES, PREDEFINED_SERVICES } from './predefined';
import { SYSTEM_SESSION_HELPER } from './system';
import { ENDPOINT_CONTROL_FCTEMS } from './absentGenerated';
import { SWITCH_CONTROLLER_REMOTE_LOG } from './absentMore';
import { ABSENT_SWITCH_SPECS, SWITCH_PREDEFINED_SEEDS } from './absentSwitch';
import { FIREWALL_MULTICAST_ADDRESS } from './multicastPolicy';
import { PREDEFINED_MULTICAST_ADDRESSES } from '../../../session/MulticastPolicies';
import { schemaIndex } from './index';
import { pathKey, type FortiTableSpec } from './types';
import { WEBFILTER_SEARCH_ENGINE } from './utm';
import { SYSTEM_SDWAN } from './sdwan';
import { FACTORY_HEALTH_CHECKS } from './predefinedSdwan';
import { USER_GROUP } from './user';
import { PREDEFINED_ENTRY_SETTINGS } from './predefinedValues';
import { DLP_FILEPATTERN_GEN2 } from './absentBranches2';
import { VPN_SSL_SETTINGS } from './vpn';
import { PREDEFINED_FILE_PATTERNS } from './predefinedUtmTables';
import { PREDEFINED_PROFILE_SEEDS } from './predefinedProfiles';
import { PREDEFINED_OBJECT_SEEDS } from './predefinedObjects';
import { PREDEFINED_AUTOMATION_SEEDS } from './predefinedAutomation';
import type { PredefinedSeed } from './absentSwitch';
import type { FortiObject } from '../runtime/FortiObject';
import { DEFAULT_SEARCH_ENGINES } from '../../../inspection/SearchEngines';
import { FORTIOS_DEFAULT_SESSION_HELPERS } from '../sessionHelpers';

function rangeText(range: PortRange): string {
  return range.from === range.to ? `${range.from}` : `${range.from}-${range.to}`;
}

function portRanges(entries: readonly ServiceEntry[], protocol: string): string[] {
  return entries
    .filter(entry => entry.protocol === protocol)
    .flatMap(entry => (entry.destinationPorts ?? []).flatMap(destination =>
      (entry.sourcePorts ?? [undefined]).map(source => (source === undefined
        ? rangeText(destination) : `${rangeText(destination)}:${rangeText(source)}`))));
}

function serviceSettings(service: ServiceObject): Array<[string, string[]]> {
  const icmp = service.entries.find(entry => entry.protocol === 'icmp' || entry.protocol === 'icmp6');
  if (icmp) {
    const settings: Array<[string, string[]]> = [['protocol', [icmp.protocol.toUpperCase()]]];
    if (icmp.icmpType !== undefined) settings.push(['icmptype', [String(icmp.icmpType)]]);
    if (icmp.icmpCode !== undefined) settings.push(['icmpcode', [String(icmp.icmpCode)]]);
    return settings;
  }

  const ip = service.entries.find(entry => entry.protocol === 'ip');
  if (ip) {
    return [
      ['protocol', ['IP']],
      ['protocol-number', [String(ip.ipProtocolNumber ?? 0)]],
    ];
  }

  const settings: Array<[string, string[]]> = [];
  const tcp = portRanges(service.entries, 'tcp');
  const udp = portRanges(service.entries, 'udp');
  if (tcp.length > 0) settings.push(['tcp-portrange', tcp]);
  if (udp.length > 0) settings.push(['udp-portrange', udp]);
  return settings;
}

function addressSettings(object: AddressObject): Array<[string, string[]]> {
  if (object.family === 'ipv6') return [['type', ['ipprefix']], ['ip6', ['::/0']]];
  return [['type', ['ipmask']], ['subnet', ['0.0.0.0', '0.0.0.0']]];
}

const FACTORY_SSL_VPN_PORT = '443';

function applySeed(object: FortiObject, seed: PredefinedSeed | undefined): void {
  for (const [name, values] of Object.entries(seed?.settings ?? {})) object.set(name, [...values]);
  for (const [childName, entries] of Object.entries(seed?.children ?? {})) {
    const table = object.child(childName);
    const single = table === undefined ? object.childObject(childName) : undefined;
    for (const [childKey, childSettings] of Object.entries(entries)) {
      const target = table === undefined ? single : table.ensure(childKey);
      for (const [name, values] of Object.entries(childSettings)) target?.set(name, [...values]);
    }
  }
}

export function seedPredefinedConfig(tree: FortiConfigTree): void {
  const specs = schemaIndex();
  const effective = (declared: FortiTableSpec): FortiTableSpec => specs.get(pathKey(declared.path)) ?? declared;
  for (const [path, entries] of Object.entries({ ...PREDEFINED_OBJECT_SEEDS, ...PREDEFINED_AUTOMATION_SEEDS })) {
    const declared = specs.get(path);
    if (declared === undefined || declared.kind !== 'table') continue;
    for (const [entryName, seed] of Object.entries(entries)) {
      const table = tree.table(declared);
      applySeed(table.ensure(entryName), seed);
      table.markSeeded(entryName);
    }
  }
  for (const [entryName, seed] of Object.entries(PREDEFINED_FILE_PATTERNS)) applySeed(tree.table(effective(DLP_FILEPATTERN_GEN2)).ensure(entryName), seed);
  for (const service of PREDEFINED_SERVICES) {
    const object = tree.table(effective(FIREWALL_SERVICE_CUSTOM)).ensure(service.name);
    for (const [name, values] of serviceSettings(service)) object.set(name, values);
  }

  for (const address of PREDEFINED_ADDRESSES) {
    const spec = address.family === 'ipv6' ? FIREWALL_ADDRESS6 : FIREWALL_ADDRESS;
    const object = tree.table(effective(spec)).ensure(address.name);
    for (const [name, values] of addressSettings(address)) object.set(name, values);
  }

  for (const id of SWITCH_CONTROLLER_REMOTE_LOG.predefined ?? []) tree.table(effective(SWITCH_CONTROLLER_REMOTE_LOG)).ensure(id);
  for (const [path, entries] of Object.entries(PREDEFINED_ENTRY_SETTINGS)) {
    const declared = specs.get(path);
    if (declared === undefined || declared.kind !== 'table') continue;
    for (const [entryName, settings] of Object.entries(entries)) {
      const object = tree.table(declared).ensure(entryName);
      for (const [name, values] of Object.entries(settings)) object.set(name, [...values]);
    }
  }
  for (const id of USER_GROUP.predefined ?? []) tree.table(effective(USER_GROUP)).ensure(id);
  for (const [path, entries] of Object.entries(PREDEFINED_PROFILE_SEEDS)) {
    const declared = specs.get(path);
    if (declared !== undefined && declared.kind === 'object') {
      applySeed(tree.singleton(declared), entries['']);
      continue;
    }
    if (declared === undefined || declared.kind !== 'table') continue;
    for (const [entryName, seed] of Object.entries(entries)) {
      const table = tree.table(declared);
      applySeed(table.ensure(entryName), seed);
      table.markSeeded(entryName);
    }
  }
  for (const spec of ABSENT_SWITCH_SPECS) {
    for (const id of spec.predefined ?? []) applySeed(tree.table(effective(spec)).ensure(id), SWITCH_PREDEFINED_SEEDS[pathKey(spec.path)]?.[id]);
  }
  for (const id of ENDPOINT_CONTROL_FCTEMS.predefined ?? []) tree.table(effective(ENDPOINT_CONTROL_FCTEMS)).ensure(id);

  for (const entry of PREDEFINED_MULTICAST_ADDRESSES) {
    const object = tree.table(effective(FIREWALL_MULTICAST_ADDRESS)).ensure(entry.name);
    object.set('start-ip', [entry.start]);
    object.set('end-ip', [entry.end]);
  }

  for (const entry of DEFAULT_SEARCH_ENGINES) {
    const object = tree.table(effective(WEBFILTER_SEARCH_ENGINE)).ensure(entry.name);
    if (entry.hostname !== undefined) object.set('hostname', [entry.hostname]);
    if (entry.url !== undefined) object.set('url', [entry.url]);
    if (entry.query !== undefined) object.set('query', [entry.query]);
    if (entry.safesearch !== undefined) object.set('safesearch', [entry.safesearch]);
    if (entry.safesearchStr !== undefined) object.set('safesearch-str', [entry.safesearchStr]);
  }

  tree.singleton(effective(VPN_SSL_SETTINGS)).set('port', [FACTORY_SSL_VPN_PORT]);

  const healthChecks = tree.singleton(effective(SYSTEM_SDWAN)).child('health-check');
  for (const check of FACTORY_HEALTH_CHECKS) {
    const entry = healthChecks?.ensure(check.name);
    for (const [name, values] of Object.entries(check.settings)) entry?.set(name, [...values]);
    entry?.set('members', []);
    const sla = entry?.child('sla')?.ensure('1');
    sla?.set('latency-threshold', ['250']);
    sla?.set('jitter-threshold', ['50']);
    sla?.set('packetloss-threshold', [check.packetLoss]);
  }

  for (const helper of FORTIOS_DEFAULT_SESSION_HELPERS) {
    const object = tree.table(SYSTEM_SESSION_HELPER).ensure(String(helper.id));
    object.set('name', [helper.name]);
    object.set('protocol', [String(helper.protocol)]);
    object.set('port', [String(helper.port)]);
  }
}
