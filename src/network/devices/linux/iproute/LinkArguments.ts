import { MACAddress } from '@/network/core/types';
import { sscanfInt, strtolWhole } from '@/network/core/CRuntime';
import { abbreviates, IprouteArguments, isInterfaceName } from './IprouteArguments';
import { duplicateArgument, duplicateOrGarbage, failure, invalidArgument, IprouteError, onOffExpected, unknownDevice } from './IprouteFailure';
import { BOND_USAGE, LINK_USAGE, VETH_USAGE, VLAN_USAGE } from './IprouteUsage';
import { parseInetAddress } from './InetPrefix';

export interface LinkChange {
  readonly device: string | null;
  readonly up: boolean | null;
  readonly parent: string | null;
  readonly hardwareAddress: MACAddress | null;
  readonly queueLength: number | null;
  readonly mtu: number | null;
  readonly promiscuous: boolean | null;
  readonly master: string | false | null;
  readonly newName: string | null;
  readonly type: string | null;
  readonly typeWords: readonly string[];
  readonly unsupported: readonly string[];
}

const FLAG_WORDS: ReadonlySet<string> = new Set(['multicast', 'allmulticast', 'trailers', 'arp', 'carrier', 'protodown']);
const ALIAS_LIMIT = 256;
const HARDWARE_ADDRESS_BYTES = 6;

const garbageInstead = (word: string): string => `Garbage instead of arguments "${word} ...". Try "ip link help".`;

function hardwareAddress(text: string): readonly number[] {
  const invalid = failure(`"${text}" is invalid lladdr.`);
  if (text.includes('.')) {
    const parsed = parseInetAddress(text, 'inet');
    if (parsed === null || parsed.family !== 'inet') throw invalid;
    return parsed.address.getOctets();
  }
  return text.split(':').map((part) => {
    const value = /^\s*[+-]?(?:0x)?[0-9a-f]/i.test(part) ? sscanfInt(/^0x/i.test(part) ? part : `0x${part}`, true) : null;
    if (value === null || value < 0 || value > 255) throw failure(`"${part}" is invalid lladdr.`);
    return value;
  });
}

export function expectHardwareAddress(text: string): MACAddress {
  const bytes = hardwareAddress(text);
  if (bytes.length !== HARDWARE_ADDRESS_BYTES) {
    throw failure(`Invalid address length ${bytes.length} - must be ${HARDWARE_ADDRESS_BYTES} bytes`);
  }
  return new MACAddress(bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(':'));
}

export function parseLinkChange(words: readonly string[], creating: boolean, hasDevice: (name: string) => boolean): LinkChange {
  const args = new IprouteArguments(words);
  const unsupported: string[] = [];
  let up: boolean | null = null;
  let name: string | null = null;
  let device: string | null = null;
  let parent: string | null = null;
  let hardware: MACAddress | null = null;
  let queueLength: number | null = null;
  let mtu: number | null = null;
  let promiscuous: boolean | null = null;
  let master: string | false | null = null;
  let type: string | null = null;
  let groupGiven = false;
  while (args.remaining && type === null) {
    const word = args.take();
    if (word === 'up' || word === 'down') up = word === 'up';
    else if (word === 'name') {
      const value = args.take();
      if (name !== null) throw duplicateArgument('name', value);
      if (!isInterfaceName(value) || value.length > 15) throw invalidArgument('"name" not a valid ifname', value);
      name = value;
      device ??= value;
    } else if (word === 'index') {
      const value = args.take();
      if ((sscanfInt(value, false) ?? 0) <= 0) throw invalidArgument('Invalid "index" value', value);
      if (!creating) throw new IprouteError('index can be used only when creating devices or when moving device to another netns.');
      unsupported.push(word);
    } else if (abbreviates(word, 'link')) parent = args.take();
    else if (abbreviates(word, 'address')) hardware = expectHardwareAddress(args.take());
    else if (abbreviates(word, 'broadcast') || word === 'brd') {
      expectHardwareAddress(args.take());
      unsupported.push('broadcast');
    } else if (abbreviates(word, 'txqueuelen') || word === 'qlen' || abbreviates(word, 'txqlen')) {
      if (queueLength !== null) throw duplicateArgument('txqueuelen', args.take());
      queueLength = args.integer('Invalid "txqueuelen" value\n');
    } else if (word === 'mtu') {
      if (mtu !== null) throw duplicateArgument('mtu', args.take());
      mtu = args.integer('Invalid "mtu" value\n');
    } else if (word === 'netns') {
      args.take();
      unsupported.push(word);
    } else if (FLAG_WORDS.has(word)) {
      args.onOff(word);
      unsupported.push(word);
    } else if (word === 'promisc') promiscuous = args.onOff(word);
    else if (abbreviates(word, 'master')) {
      const value = args.take();
      if (!hasDevice(value)) throw invalidArgument('Device does not exist\n', value);
      master = value;
    } else if (word === 'vrf') throw invalidArgument('Not a valid VRF name\n', args.take());
    else if (abbreviates(word, 'nomaster')) master = false;
    else if (abbreviates(word, 'dynamic')) {
      args.onOff('dynamic');
      unsupported.push('dynamic');
    } else if (abbreviates(word, 'type')) type = args.take();
    else if (abbreviates(word, 'alias')) {
      const value = args.take();
      if (value.length >= ALIAS_LIMIT) throw invalidArgument('alias too long\n', value);
      unsupported.push('alias');
    } else if (word === 'group') {
      const value = args.take();
      if (groupGiven) throw duplicateArgument('group', value);
      if (value !== 'default' && strtolWhole(value, 0) === null) throw invalidArgument('Invalid "group" value\n', value);
      groupGiven = true;
      if (value !== 'default' && value !== '0') unsupported.push(word);
    } else if (['numtxqueues', 'numrxqueues'].some((full) => abbreviates(word, full))) {
      args.integer(`Invalid "${abbreviates(word, 'numtxqueues') ? 'numtxqueues' : 'numrxqueues'}" value\n`);
      unsupported.push(word);
    } else if (['mode', 'state', 'gso_max_size', 'gso_max_segs', 'gro_max_size', 'parentdev', 'xdp', 'xdpgeneric', 'xdpdrv', 'xdpoffload', 'vf', 'protodown_reason'].includes(word)
      || ['addrgenmode', 'link-netns', 'link-netnsid'].some((full) => abbreviates(word, full))) {
      args.take();
      unsupported.push(word);
    } else {
      if (abbreviates(word, 'help')) throw new IprouteError(LINK_USAGE);
      const value = word === 'dev' ? args.take() : word;
      if (device !== name) throw duplicateOrGarbage('dev', value);
      if (!isInterfaceName(value)) throw invalidArgument('"dev" not a valid ifname', value);
      device = value;
    }
  }
  name ??= device;
  if (!creating) {
    if (device === null) throw new IprouteError('Not enough information: "dev" argument is required.');
    if (!hasDevice(device)) throw unknownDevice(device);
  } else if (name !== device) {
    throw new IprouteError('both "name" and "dev" cannot be used when creating devices.');
  } else if (parent !== null && !hasDevice(parent)) throw unknownDevice(parent);
  return {
    device, up, parent, hardwareAddress: hardware, queueLength, mtu, promiscuous, master,
    newName: name === device ? null : name, type, typeWords: args.rest(), unsupported,
  };
}

export interface VlanOptions {
  readonly id: number | null;
  readonly mvrp: boolean;
  readonly unsupported: readonly string[];
}

const VLAN_FLAGS = ['reorder_hdr', 'gvrp', 'mvrp', 'loose_binding', 'bridge_binding'] as const;
const VLAN_FLAG_DEFAULTS: Readonly<Record<string, boolean>> = { reorder_hdr: true, gvrp: false, loose_binding: false, bridge_binding: false };

export function parseVlanOptions(words: readonly string[]): VlanOptions {
  const args = new IprouteArguments(words);
  const unsupported: string[] = [];
  let id: number | null = null;
  let mvrp = false;
  while (args.remaining) {
    const word = args.take();
    const flag = VLAN_FLAGS.find((name) => abbreviates(word, name));
    if (abbreviates(word, 'protocol')) {
      const value = args.take();
      if (!/^(802\.1q|802\.1ad)$/i.test(value)) throw invalidArgument('protocol is invalid', value);
      if (/ad$/i.test(value)) unsupported.push('protocol');
    } else if (abbreviates(word, 'id')) id = args.number('id is invalid', 0xffff);
    else if (flag !== undefined) {
      const on = args.onOff(flag);
      if (flag === 'mvrp') mvrp = on;
      else if (on !== VLAN_FLAG_DEFAULTS[flag]) unsupported.push(flag);
    } else if (abbreviates(word, 'ingress-qos-map') || abbreviates(word, 'egress-qos-map')) {
      args.take();
      while (/^\d+:\d+$/.test(args.peek() ?? '')) args.take();
      unsupported.push(word);
    } else throw failure(abbreviates(word, 'help') ? VLAN_USAGE : `vlan: unknown command "${word}"?\n${VLAN_USAGE}`);
  }
  return { id, mvrp, unsupported };
}

export function parseVethPeer(words: readonly string[], hasDevice: (name: string) => boolean): LinkChange | null {
  if (words.length === 0) return null;
  if (words[0] !== 'peer') throw failure(VETH_USAGE);
  const peer = parseLinkChange(words.slice(1), true, hasDevice);
  if (peer.type !== null) throw duplicateArgument('type', peer.type);
  return peer;
}

const BOND_OPTIONS = [
  'mode', 'active_slave', 'clear_active_slave', 'miimon', 'updelay', 'downdelay', 'peer_notify_delay', 'use_carrier', 'arp_interval',
  'arp_ip_target', 'ns_ip6_target', 'arp_validate', 'arp_all_targets', 'arp_missed_max', 'primary', 'primary_reselect', 'fail_over_mac',
  'xmit_hash_policy', 'resend_igmp', 'num_grat_arp', 'num_unsol_na', 'all_slaves_active', 'min_links', 'lp_interval', 'packets_per_slave',
  'lacp_rate', 'lacp_active', 'ad_select', 'ad_user_port_key', 'ad_actor_sys_prio', 'ad_actor_system', 'tlb_dynamic_lb',
] as const;
const WHOLE_BOND_WORDS: ReadonlySet<string> = new Set(['ns_ip6_target', 'arp_missed_max', 'lacp_active']);

export interface BondOption { readonly name: string; readonly value: string }

export function parseBondOptions(words: readonly string[]): BondOption[] {
  const args = new IprouteArguments(words);
  const options: BondOption[] = [];
  while (args.remaining) {
    const word = args.take();
    const name = BOND_OPTIONS.find((option) => (WHOLE_BOND_WORDS.has(option) ? word === option : abbreviates(word, option)));
    if (name === undefined) throw failure(abbreviates(word, 'help') ? BOND_USAGE : `bond: unknown command "${word}"?\n${BOND_USAGE}`);
    options.push({ name, value: name === 'clear_active_slave' ? '' : args.take() });
  }
  return options;
}

export function expectNoTypeWords(words: readonly string[]): void {
  if (words.length === 0) return;
  throw abbreviates(words[0], 'help') ? new IprouteError(LINK_USAGE) : failure(garbageInstead(words[0]));
}
