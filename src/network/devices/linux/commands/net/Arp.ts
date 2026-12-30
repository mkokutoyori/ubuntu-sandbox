import { MACAddress, type IPAddress } from '@/network/core/types';
import { strerror } from '@/network/core/Errno';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { ARPEntry } from '../../../EndHost';
import { ReverseNames } from '../../network/ReverseName';
import { getoptDiagnostic, shortOptions, type LongOption } from '../Getopt';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { NetToolsExit, resolveOperand, settled, spoken, type NetToolsResult } from './NetToolsHost';
import { ARP_USAGE } from './NetToolsUsage';
import { HARDWARE_TYPE_LIST, NET_TOOLS_VERSION_TEXT } from './NetToolsVersion';

const EXIT_BAD_OPTION = 3;
const EXIT_MINUS_ONE = 255;
const ETHERS_FILE = '/etc/ethers';
const TABLE_HEADING = 'Address                  HWtype  HWaddress           Flags Mask            Iface';
const HARDWARE_TYPES: ReadonlySet<string> = new Set(['ash', 'ether', 'ax25', 'netrom', 'rose', 'arcnet', 'dlci', 'fddi', 'hippi', 'irda', 'x25', 'eui64']);
const LONG_OPTIONS: readonly LongOption[] = [
  ['verbose', 'v'], ['version', 'V'], ['all', 'a'], ['delete', 'd'], ['file', 'f'], ['numeric', 'n'], ['set', 's'], ['help', 'h'],
  ['use-device', 'D'], ['symbolic', 'N'],
].map(([name, letter]) => ({ name, letter, takesArgument: false }));
const VALUED_LONG_OPTIONS: readonly LongOption[] = [['protocol', 'A'], ['hw-type', 'H'], ['device', 'i']]
  .map(([name, letter]) => ({ name, letter, takesArgument: true }));

type ArpAction = 'show' | 'list' | 'file' | 'delete' | 'set';

interface ArpOptions {
  readonly action: ArpAction;
  readonly table: boolean;
  readonly numeric: boolean;
  readonly verbose: boolean;
  readonly fromDevice: boolean;
  readonly hardware: string | null;
  readonly device: string;
  readonly operands: readonly string[];
}

const failed = (stderr: string, stdout = ''): NetToolsExit => new NetToolsExit(EXIT_MINUS_ONE, stderr, stdout);
const wrongUsage = (complaint = ''): NetToolsExit => new NetToolsExit(EXIT_BAD_OPTION, `${complaint}${ARP_USAGE}\n${HARDWARE_TYPE_LIST}`);

function parseOptions(args: readonly string[]): ArpOptions {
  let options: ArpOptions = { action: 'show', table: false, numeric: false, verbose: false, fromDevice: false, hardware: null, device: '', operands: [] };
  const operands: string[] = [];
  for (const token of shortOptions(args, 'A:H:adfp:nsei:t:vh?DNV', [...LONG_OPTIONS, ...VALUED_LONG_OPTIONS])) {
    if (token.kind === 'operand') {
      operands.push(token.value);
      continue;
    }
    if (token.kind !== 'option') throw wrongUsage(`${getoptDiagnostic('arp', token)}\n`);
    switch (token.letter) {
      case 'a': options = { ...options, action: 'list' }; break;
      case 'f': options = { ...options, action: 'file' }; break;
      case 'd': options = { ...options, action: 'delete' }; break;
      case 's': options = { ...options, action: 'set' }; break;
      case 'e': options = { ...options, table: true }; break;
      case 'n': options = { ...options, numeric: true }; break;
      case 'D': options = { ...options, fromDevice: true }; break;
      case 'v': options = { ...options, verbose: true }; break;
      case 'A': case 'p':
        if (token.argument !== 'inet') throw failed(`arp: ${token.argument}: ${/^(inet6|ax25|netrom|ipx|ddp|unix|x25|rose)$/.test(token.argument!) ? "kernel only supports 'inet'" : 'unknown address family'}.`);
        break;
      case 'H': case 't':
        if (!HARDWARE_TYPES.has(token.argument!)) throw failed(`arp: ${token.argument}: unknown hardware type.`);
        options = { ...options, hardware: token.argument! };
        break;
      case 'i': options = { ...options, device: token.argument! }; break;
      case 'V': throw new NetToolsExit(0, '', NET_TOOLS_VERSION_TEXT);
      case 'h': throw new NetToolsExit(0, HARDWARE_TYPE_LIST, ARP_USAGE);
      case '?': throw wrongUsage();
      default: break;
    }
  }
  return { ...options, table: options.table || options.action === 'show', operands };
}

interface CacheRow { readonly ip: string; readonly entry: ARPEntry; readonly name: string | null }

const cacheRows = (ctx: LinuxCommandContext): (readonly [string, ARPEntry])[] => [...ctx.net.getArpTable()];

function tableLine({ ip, entry, name }: CacheRow): string {
  const complete = entry.type !== 'failed';
  const hardware = complete ? `${padToWidth('ether', 8)}${padToWidth(entry.mac.toString(), 20)}` : `${padToWidth('', 8)}${padToWidth('(incomplete)', 20)}`;
  const flags = `${complete ? 'C' : ''}${entry.type === 'static' ? 'M' : ''}`;
  return `${padToWidth((name ?? ip).slice(0, 23), 23)}  ${hardware}${padToWidth(flags, 6)}${padToWidth('', 15)} ${entry.iface}`;
}

function bsdLine({ ip, entry, name }: CacheRow): string {
  const hardware = entry.type === 'failed' ? '<incomplete>' : `${entry.mac} [ether]`;
  return `${name ?? '?'} (${ip}) at ${hardware} ${entry.type === 'static' ? 'PERM ' : ''}on ${entry.iface}`;
}

async function show(ctx: LinuxCommandContext, options: ArpOptions): Promise<string> {
  const typed = options.operands[0];
  const wanted = typed === undefined ? null : (await resolveOperand(ctx, typed, EXIT_MINUS_ONE)).toString();
  const every = cacheRows(ctx);
  const chosen = every.filter(([ip, entry]) => (wanted === null || ip === wanted) && (options.device === '' || entry.iface === options.device)
    && (options.hardware === null || options.hardware === 'ether'));
  const names = new ReverseNames(ctx.executor.nss);
  if (!options.numeric) await names.learn(chosen.map(([ip]) => ip));
  const rows = chosen.map(([ip, entry]) => ({ ip, entry, name: options.numeric ? null : names.nameOf(ip) }));
  const lines = options.table ? [...(rows.length > 0 ? [TABLE_HEADING] : []), ...rows.map(tableLine)] : rows.map(bsdLine);
  if (options.verbose) lines.push(`Entries: ${every.length}\tSkipped: ${every.length - rows.length}\tFound: ${rows.length}`);
  if (rows.length === 0) {
    if (wanted !== null && options.action !== 'list') lines.push(`${typed} (${wanted}) -- no entry`);
    else if (options.hardware !== null || wanted !== null || options.device !== '') lines.push(`arp: in ${every.length} entries no match found.`);
  }
  return lines.join('\n');
}

async function modifiers(ctx: LinuxCommandContext, words: readonly string[], device: string, noun: 'set' | 'delete'): Promise<{ device: string; published: boolean; permanent: boolean }> {
  let state = { device, published: false, permanent: true };
  for (let at = 0; at < words.length; at++) {
    switch (words[at]) {
      case 'temp': state = { ...state, permanent: false }; break;
      case 'pub': state = { ...state, published: true }; break;
      case 'priv': state = { ...state, published: false }; break;
      case 'trail': case 'dontpub': case 'auto': break;
      case 'dev':
        if (words[++at] === undefined) throw wrongUsage();
        state = { ...state, device: words[at] };
        break;
      case 'netmask':
        if (words[++at] === undefined) throw wrongUsage();
        if (words[at] !== '255.255.255.255') {
          await resolveOperand(ctx, words[at], EXIT_MINUS_ONE);
          throw failed(`${noun === 'set' ? 'SIOCSARP' : 'SIOCDARP(dontpub)'}: ${strerror('EINVAL')}`);
        }
        break;
      default: throw wrongUsage();
    }
  }
  return state;
}

function outgoingDevice(ctx: LinuxCommandContext, address: IPAddress): string | null {
  for (const [name, port] of ctx.net.getPorts()) {
    const own = port.getIPAddress();
    const mask = port.getSubnetMask();
    if (own !== null && mask !== null && own.isInSameSubnet(address, mask)) return name;
  }
  return null;
}

function hardwareOperand(ctx: LinuxCommandContext, word: string, options: ArpOptions): MACAddress {
  if (options.fromDevice) {
    const port = ctx.net.getPorts().get(word);
    if (port === undefined) throw failed(`arp: cant get HW-Address for \`${word}': ${strerror('ENODEV')}.`);
    return port.getMAC();
  }
  if (!/^[0-9a-f]{1,2}(?::[0-9a-f]{1,2}){5}$/i.test(word)) throw failed('arp: invalid hardware address');
  return new MACAddress(word.split(':').map((byte) => byte.padStart(2, '0')).join(':'));
}

async function set(ctx: LinuxCommandContext, options: ArpOptions, words: readonly string[]): Promise<string> {
  const [host, hardware, ...rest] = words;
  if (host === undefined) throw failed('arp: need host name');
  const address = await resolveOperand(ctx, host, EXIT_MINUS_ONE);
  if (hardware === undefined) throw failed('arp: need hardware address');
  const mac = hardwareOperand(ctx, hardware, options);
  const { device, published, permanent } = await modifiers(ctx, rest, options.device, 'set');
  const refused = (reason: string): NetToolsExit => failed(`SIOCSARP: ${reason}`);
  if (!ctx.executor.holdsCapability('CAP_NET_ADMIN')) throw refused(strerror('EPERM'));
  if (device !== '' && !ctx.net.getPorts().has(device)) throw refused(strerror('ENODEV'));
  if (published || !permanent) throw refused(strerror('EOPNOTSUPP'));
  const iface = device !== '' ? device : outgoingDevice(ctx, address);
  if (iface === null) throw refused(strerror('ENETUNREACH'));
  ctx.net.addStaticARP(address, mac, iface);
  return '';
}

async function remove(ctx: LinuxCommandContext, options: ArpOptions): Promise<string> {
  const [host, ...rest] = options.operands;
  if (host === undefined) throw failed('arp: need host name');
  const address = await resolveOperand(ctx, host, EXIT_MINUS_ONE);
  const { device } = await modifiers(ctx, rest, options.device, 'delete');
  if (!ctx.executor.holdsCapability('CAP_NET_ADMIN')) throw failed(`SIOCDARP(dontpub): ${strerror('EPERM')}`);
  if (device !== '' && !ctx.net.getPorts().has(device)) throw failed(`SIOCDARP(dontpub): ${strerror('ENODEV')}`);
  const held = ctx.net.getArpTable().get(address.toString());
  if (held === undefined || (device !== '' && held.iface !== device) || !ctx.net.deleteARP(address)) {
    throw failed('', `No ARP entry for ${host}`);
  }
  return '';
}

async function readFile(ctx: LinuxCommandContext, options: ArpOptions): Promise<string> {
  const name = options.operands[0] ?? ETHERS_FILE;
  const text = ctx.executor.readFile(name);
  if (text === null) throw failed(`arp: cannot open etherfile ${name} !`);
  const complaints: string[] = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (line === '' || line.startsWith('#')) continue;
    const words = line.trim().split(/\s+/);
    if (words.length < 2) {
      complaints.push(`arp: format error on line ${index + 1} of etherfile ${name} !`);
      continue;
    }
    const ordered = words[0].includes(':') ? [words[1], words[0], ...words.slice(2)] : words;
    const { stderr, exitCode } = await settled(() => set(ctx, options, ordered));
    if (exitCode !== 0) complaints.push(stderr, `arp: cannot set entry on line ${index + 1} of etherfile ${name} !`);
  }
  if (complaints.length > 0) throw new NetToolsExit(0, complaints.join('\n'));
  return '';
}

async function arp(ctx: LinuxCommandContext, args: readonly string[]): Promise<string> {
  const options = parseOptions(args);
  switch (options.action) {
    case 'set': return set(ctx, options, options.operands);
    case 'delete': return remove(ctx, options);
    case 'file': return readFile(ctx, options);
    default: return show(ctx, options);
  }
}

export const arpCommand: LinuxCommand = {
  name: 'arp',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: 'arp [-a] [-d hostname] [-s hostname hw_addr] [-i interface]',
  help: 'Manipulate the system ARP cache.',
  options: [
    { flag: '-a', description: 'Display all entries in the ARP table.', takesArg: false },
    { flag: '-d', description: 'Delete an entry from the ARP table.', takesArg: true, argName: 'hostname' },
    { flag: '-s', description: 'Create a static ARP entry (requires hw_addr).', takesArg: true, argName: 'hostname' },
    { flag: '-i', description: 'Limit operation to a specific interface.', takesArg: true, argName: 'interface' },
    { flag: '-n', description: 'Show numerical addresses instead of resolving names.', takesArg: false },
  ],

  complete(ctx: LinuxCommandContext, args: string[]): string[] {
    const partial = args[args.length - 1] ?? '';
    const prev = args.length >= 2 ? args[args.length - 2] : '';
    if (partial.startsWith('-')) {
      return ['-a', '-d', '-s', '-i', '-n'].filter(f => f.startsWith(partial));
    }
    if (prev === '-d' || prev === '-s') return Array.from(ctx.net.getArpTable().keys());
    if (prev === '-i') return Array.from(ctx.net.getPorts().keys());
    return [];
  },

  async run(ctx: LinuxCommandContext, args: string[]): Promise<string> { return spoken(await settled(() => arp(ctx, args))); },
  runWithStatus: (ctx: LinuxCommandContext, args: string[]): Promise<NetToolsResult> => settled(() => arp(ctx, args)),
};
