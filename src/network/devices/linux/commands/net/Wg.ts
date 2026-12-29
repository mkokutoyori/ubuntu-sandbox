import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { base64ToBytes, bytesToBase64 } from '@/crypto/encoding';
import { systemRandom } from '@/crypto/random';
import { clampScalar } from '@/crypto/ecc/x25519';
import { WG_BINARY } from '@/network/wireguard/WireGuardFiles';
import { publicKeyOf } from '@/network/wireguard/WireGuardNoise';
import {
  WireGuardDevice, parseAllowedIp, type AllowedIp, type WireGuardPeer, type WireGuardPeerConfig,
} from '@/network/wireguard/WireGuardDevice';

export const WG_TOOLS_VERSION = '1.0.20210914';
const PROG = 'wg';

const SUBCOMMANDS: ReadonlyArray<readonly [string, string]> = [
  ['show', 'Shows the current configuration and device information'],
  ['showconf', "Shows the current configuration of a given WireGuard interface, for use with `setconf'"],
  ['set', 'Change the current configuration, add peers, remove peers, or change peers'],
  ['setconf', 'Applies a configuration file to a WireGuard interface'],
  ['addconf', 'Appends a configuration file to a WireGuard interface'],
  ['syncconf', 'Synchronizes a configuration file to a WireGuard interface'],
  ['genkey', 'Generates a new private key and writes it to stdout'],
  ['genpsk', 'Generates a new preshared key and writes it to stdout'],
  ['pubkey', 'Reads a private key from stdin and writes a public key to stdout'],
];

const KEY_FORMAT = /^[A-Za-z0-9+/]{43}=$/;

interface Outcome { output: string; exitCode: number; stderr?: string }

function usage(): string {
  return [
    `Usage: ${PROG} <cmd> [<args>]`, '', 'Available subcommands:',
    ...SUBCOMMANDS.map(([name, description]) => `  ${name}: ${description}`),
    "You may pass `--help' to any of these subcommands to view usage.",
  ].join('\n');
}

function keyOf(text: string): Uint8Array | null {
  return KEY_FORMAT.test(text) ? base64ToBytes(text) : null;
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

function prettyTime(seconds: number): string {
  const parts: string[] = [];
  const years = Math.floor(seconds / 31_536_000);
  let left = seconds % 31_536_000;
  const days = Math.floor(left / 86_400); left %= 86_400;
  const hours = Math.floor(left / 3_600); left %= 3_600;
  const minutes = Math.floor(left / 60);
  const rest = left % 60;
  if (years) parts.push(plural(years, 'year'));
  if (days) parts.push(plural(days, 'day'));
  if (hours) parts.push(plural(hours, 'hour'));
  if (minutes) parts.push(plural(minutes, 'minute'));
  if (rest) parts.push(plural(rest, 'second'));
  return parts.join(', ');
}

function ago(thenMs: number, nowMs: number): string {
  const delta = Math.floor(nowMs / 1000) - Math.floor(thenMs / 1000);
  if (delta === 0) return 'Now';
  if (delta < 0) return '(System clock wound backward; connection problems may ensue.)';
  return `${prettyTime(delta)} ago`;
}

function transfer(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(2)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(2)} MiB`;
  if (bytes < 1024 ** 4) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  return `${(bytes / 1024 ** 4).toFixed(2)} TiB`;
}

function sortedPeers(device: WireGuardDevice): WireGuardPeer[] {
  return [...device.peers.values()].sort((a, b) => {
    if (a.latestHandshakeMs === 0 && b.latestHandshakeMs !== 0) return 1;
    if (b.latestHandshakeMs === 0 && a.latestHandshakeMs !== 0) return -1;
    return b.latestHandshakeMs - a.latestHandshakeMs;
  });
}

const keyText = (key: Uint8Array): string => bytesToBase64(key);
const endpointText = (peer: WireGuardPeer): string => (peer.endpoint === undefined ? '(none)' : `${peer.endpoint.ip}:${peer.endpoint.port}`);
const allowedText = (peer: WireGuardPeer, separator: string): string => (peer.allowedIps.length === 0 ? '(none)' : peer.allowedIps.map((entry) => entry.text).join(separator));
const hasPsk = (peer: WireGuardPeer): boolean => peer.presharedKey.some((byte) => byte !== 0);

function prettyPrint(device: WireGuardDevice, nowMs: number): string {
  const lines = [`interface: ${device.name}`];
  if (device.publicKey !== null) lines.push(`  public key: ${keyText(device.publicKey)}`);
  if (device.hasPrivateKey()) lines.push('  private key: (hidden)');
  if (device.listenPort) lines.push(`  listening port: ${device.listenPort}`);
  if (device.fwmark) lines.push(`  fwmark: 0x${device.fwmark.toString(16)}`);
  const peers = sortedPeers(device);
  if (peers.length > 0) lines.push('');
  peers.forEach((peer, index) => {
    lines.push(`peer: ${keyText(peer.publicKey)}`);
    if (hasPsk(peer)) lines.push('  preshared key: (hidden)');
    if (peer.endpoint !== undefined) lines.push(`  endpoint: ${endpointText(peer)}`);
    lines.push(`  allowed ips: ${allowedText(peer, ', ')}`);
    if (peer.latestHandshakeMs > 0) lines.push(`  latest handshake: ${ago(peer.latestHandshakeMs, nowMs)}`);
    if (peer.rxBytes > 0 || peer.txBytes > 0) lines.push(`  transfer: ${transfer(peer.rxBytes)} received, ${transfer(peer.txBytes)} sent`);
    if (peer.persistentKeepalive > 0) lines.push(`  persistent keepalive: every ${prettyTime(peer.persistentKeepalive)}`);
    if (index < peers.length - 1) lines.push('');
  });
  return lines.join('\n');
}

function dumpPrint(device: WireGuardDevice, withInterface: boolean): string[] {
  const prefix = withInterface ? `${device.name}\t` : '';
  const priv = device.getPrivateKey();
  const lines = [`${prefix}${priv === null ? '(none)' : keyText(priv)}\t${device.publicKey === null ? '(none)' : keyText(device.publicKey)}\t${device.listenPort}\t${device.fwmark ? `0x${device.fwmark.toString(16)}` : 'off'}`];
  for (const peer of device.peers.values()) {
    lines.push(`${prefix}${keyText(peer.publicKey)}\t${hasPsk(peer) ? keyText(peer.presharedKey) : '(none)'}\t${endpointText(peer)}\t${allowedText(peer, ',')}\t${Math.floor(peer.latestHandshakeMs / 1000)}\t${peer.rxBytes}\t${peer.txBytes}\t${peer.persistentKeepalive || 'off'}`);
  }
  return lines;
}

function uglyPrint(device: WireGuardDevice, parameter: string, withInterface: boolean): string[] | null {
  const prefix = withInterface ? `${device.name}\t` : '';
  const peers = [...device.peers.values()];
  switch (parameter) {
    case 'public-key': return [`${prefix}${device.publicKey === null ? '(none)' : keyText(device.publicKey)}`];
    case 'private-key': { const key = device.getPrivateKey(); return [`${prefix}${key === null ? '(none)' : keyText(key)}`]; }
    case 'listen-port': return [`${prefix}${device.listenPort}`];
    case 'fwmark': return [`${prefix}${device.fwmark ? `0x${device.fwmark.toString(16)}` : 'off'}`];
    case 'endpoints': return peers.map((peer) => `${prefix}${keyText(peer.publicKey)}\t${endpointText(peer)}`);
    case 'allowed-ips': return peers.map((peer) => `${prefix}${keyText(peer.publicKey)}\t${allowedText(peer, ' ')}`);
    case 'latest-handshakes': return peers.map((peer) => `${prefix}${keyText(peer.publicKey)}\t${Math.floor(peer.latestHandshakeMs / 1000)}`);
    case 'transfer': return peers.map((peer) => `${prefix}${keyText(peer.publicKey)}\t${peer.rxBytes}\t${peer.txBytes}`);
    case 'persistent-keepalive': return peers.map((peer) => `${prefix}${keyText(peer.publicKey)}\t${peer.persistentKeepalive || 'off'}`);
    case 'preshared-keys': return peers.map((peer) => `${prefix}${keyText(peer.publicKey)}\t${hasPsk(peer) ? keyText(peer.presharedKey) : '(none)'}`);
    case 'peers': return peers.map((peer) => `${prefix}${keyText(peer.publicKey)}`);
    case 'dump': return dumpPrint(device, withInterface);
    default: return null;
  }
}

function showUsage(subcommand: string): string {
  return `Usage: ${PROG} ${subcommand} { <interface> | all | interfaces } [public-key | private-key | listen-port | fwmark | peers | preshared-keys | endpoints | allowed-ips | latest-handshakes | transfer | persistent-keepalive | dump]`;
}

function show(ctx: LinuxCommandContext, args: string[]): Outcome {
  const wireguard = ctx.wireguard;
  if (args.length > 2) return { output: '', exitCode: 1, stderr: showUsage('show') };
  const names = wireguard?.names() ?? [];
  const nowMs = wireguard?.nowMs() ?? 0;
  if (args.length === 0 || args[0] === 'all') {
    const blocks: string[] = [];
    for (const name of names) {
      const device = wireguard?.device(name);
      if (device === undefined) continue;
      if (args.length === 2) {
        const printed = uglyPrint(device, args[1], true);
        if (printed === null) return { output: blocks.join('\n'), exitCode: 1, stderr: `Invalid parameter: \`${args[1]}'\n${showUsage('show')}` };
        blocks.push(printed.join('\n'));
      } else blocks.push(prettyPrint(device, nowMs));
    }
    return { output: args.length === 2 ? blocks.filter((block) => block !== '').join('\n') : blocks.join('\n\n'), exitCode: 0 };
  }
  if (args[0] === 'interfaces') {
    if (args.length > 1) return { output: '', exitCode: 1, stderr: showUsage('show') };
    return { output: names.join(' '), exitCode: 0 };
  }
  if (args.length === 1 && ['-h', '--help', 'help'].includes(args[0])) return { output: showUsage('show'), exitCode: 0 };
  const device = wireguard?.device(args[0]);
  if (device === undefined) return { output: '', exitCode: 1, stderr: 'Unable to access interface: No such device' };
  if (args.length === 2) {
    const printed = uglyPrint(device, args[1], false);
    if (printed === null) return { output: '', exitCode: 1, stderr: `Invalid parameter: \`${args[1]}'\n${showUsage('show')}` };
    return { output: printed.join('\n'), exitCode: 0 };
  }
  return { output: prettyPrint(device, nowMs), exitCode: 0 };
}

function showconf(ctx: LinuxCommandContext, args: string[]): Outcome {
  if (args.length !== 1) return { output: '', exitCode: 1, stderr: `Usage: ${PROG} showconf <interface>` };
  const device = ctx.wireguard?.device(args[0]);
  if (device === undefined) return { output: '', exitCode: 1, stderr: 'Unable to access interface: No such device' };
  const lines = ['[Interface]'];
  if (device.listenPort) lines.push(`ListenPort = ${device.listenPort}`);
  if (device.fwmark) lines.push(`FwMark = 0x${device.fwmark.toString(16)}`);
  const priv = device.getPrivateKey();
  if (priv !== null) lines.push(`PrivateKey = ${keyText(priv)}`);
  lines.push('');
  const peers = [...device.peers.values()];
  peers.forEach((peer, index) => {
    lines.push('[Peer]', `PublicKey = ${keyText(peer.publicKey)}`);
    if (hasPsk(peer)) lines.push(`PresharedKey = ${keyText(peer.presharedKey)}`);
    if (peer.allowedIps.length > 0) lines.push(`AllowedIPs = ${allowedText(peer, ', ')}`);
    if (peer.endpoint !== undefined) lines.push(`Endpoint = ${endpointText(peer)}`);
    if (peer.persistentKeepalive > 0) lines.push(`PersistentKeepalive = ${peer.persistentKeepalive}`);
    if (index < peers.length - 1) lines.push('');
  });
  return { output: lines.join('\n'), exitCode: 0 };
}

interface PeerEdit {
  config: WireGuardPeerConfig;
  remove: boolean;
  keepalive?: number;
  allowedMode?: 'replace' | 'edit';
  removedAllowed: string[];
}

function parseKeyFile(ctx: LinuxCommandContext, path: string): Uint8Array | string {
  const file = ctx.executor.vfs.normalizePath(path, ctx.executor.getCwd());
  const text = ctx.executor.readFile(file);
  if (text === null) return `fopen: ${ctx.executor.vfs.absenceOf(file)}`;
  if (text.length === 0) return new Uint8Array(32);
  const trimmed = text.replace(/\s+$/, '');
  if (trimmed.length < 44) return 'Invalid length key in key file';
  if (trimmed.length > 44) return `Found trailing character in key file: \`${trimmed[44]}'`;
  return keyOf(trimmed) ?? `Key is not the correct length or format: \`${trimmed}'`;
}

function parseEndpoint(ctx: LinuxCommandContext, value: string): { ip: string; port: number } | string {
  if (value === '') return 'Unable to parse empty endpoint';
  const bracket = value.startsWith('[');
  if (bracket && !value.includes(']')) return `Unable to find matching brace of endpoint: \`${value}'`;
  const colon = value.lastIndexOf(':');
  if (colon < 0 || colon === value.length - 1) return `Unable to find port of endpoint: \`${value}'`;
  const host = value.slice(bracket ? 1 : 0, bracket ? value.indexOf(']') : colon);
  const port = Number(value.slice(colon + 1));
  if (!Number.isInteger(port) || port < 0 || port > 65535) return `Servname not supported for ai_socktype: \`${value}'`;
  const address = /^\d+\.\d+\.\d+\.\d+$/.test(host) ? host : ctx.wireguard?.resolve(host) ?? null;
  if (address === null) return `Name or service not known: \`${value}'`;
  return { ip: address, port };
}

interface DeviceChange {
  readonly listenPort?: number;
  readonly fwmark?: number;
  readonly privateKey?: Uint8Array;
  readonly edits: readonly PeerEdit[];
  readonly replacePeers: boolean;
}

function applyChange(ctx: LinuxCommandContext, name: string, change: DeviceChange): Outcome {
  const { listenPort, fwmark, privateKey, edits } = change;
  const fail = (message: string): Outcome => ({ output: '', exitCode: 1, stderr: message });
  const device = ctx.wireguard?.device(name);
  if (device === undefined) return fail('Unable to modify interface: No such device');
  if (privateKey !== undefined) device.setPrivateKey(privateKey.every((byte) => byte === 0) ? null : privateKey);
  if (fwmark !== undefined) device.fwmark = fwmark;
  if (listenPort !== undefined) {
    const refusal = ctx.wireguard?.setListenPort(name, listenPort) ?? null;
    if (refusal !== null) return fail(`Unable to modify interface: ${refusal}`);
  }
  if (change.replacePeers) for (const peer of [...device.peers.values()]) device.removePeer(peer.publicKey);
  for (const edit of edits) {
    if (edit.remove) { device.removePeer(edit.config.publicKey); continue; }
    const peer = device.setPeer(edit.config, { replaceAllowedIps: edit.allowedMode !== 'edit' });
    if (edit.removedAllowed.length > 0) peer.allowedIps = peer.allowedIps.filter((entry) => !edit.removedAllowed.includes(entry.text));
    if (edit.keepalive !== undefined) {
      peer.persistentKeepalive = edit.keepalive;
      if (edit.keepalive > 0 && peer.endpoint !== undefined && device.hasPrivateKey()) device.sendKeepalive(peer);
    }
    device.claimAllowedIps(peer);
  }
  return { output: '', exitCode: 0 };
}


function parseFwmark(value: string): number | string {
  const mark = value.toLowerCase() === 'off' ? 0 : /^(0x[0-9a-f]+|\d+)$/i.test(value) ? Number(value) : Number.NaN;
  return Number.isNaN(mark) || mark > 0xffffffff ? `Fwmark is neither 0/off nor 0-0xffffffff: \`${value}'` : mark;
}

function parseListenPort(value: string): number | string {
  if (value === '') return 'Unable to parse empty port';
  const port = Number(value);
  return Number.isInteger(port) && port >= 0 && port <= 65535 ? port : `Servname not supported for ai_socktype: \`${value}'`;
}

function parseKeepalive(value: string): number | string {
  const seconds = value.toLowerCase() === 'off' ? 0 : /^\d+$/.test(value) ? Number(value) : Number.NaN;
  return Number.isNaN(seconds) || seconds > 65535 ? `Persistent keepalive interval is neither 0/off nor 1-65535: \`${value}'` : seconds;
}

function parseKey(value: string): Uint8Array | string {
  return keyOf(value) ?? `Key is not the correct length or format: \`${value}'`;
}

function parseAllowedIps(value: string): AllowedIp[] | string {
  const allowed: AllowedIp[] = [];
  for (const piece of value.split(',')) {
    if (value === '') break;
    const parsed = parseAllowedIp(piece);
    if (parsed === null) return `Unable to parse IP address: \`${piece.split('/')[0]}'`;
    allowed.push(parsed);
  }
  return allowed;
}

function configurationOf(ctx: LinuxCommandContext, text: string): { listenPort?: number; fwmark?: number; privateKey?: Uint8Array; edits: PeerEdit[] } | string {
  const device: { listenPort?: number; fwmark?: number; privateKey?: Uint8Array } = {};
  const edits: { config: Partial<WireGuardPeerConfig>; keepalive?: number }[] = [];
  let section: 'none' | 'interface' | 'peer' = 'none';
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').replace(/\s+/g, '');
    if (line === '') continue;
    if (/^\[interface\]$/i.test(line)) { section = 'interface'; continue; }
    if (/^\[peer\]$/i.test(line)) { section = 'peer'; edits.push({ config: { allowedIps: [] } }); continue; }
    const equals = line.indexOf('=');
    const key = `${section}.${line.slice(0, Math.max(0, equals)).toLowerCase()}`;
    const value = line.slice(equals + 1);
    const peer = edits[edits.length - 1];
    const refusal = ((): string | null => {
      const take = <T>(parsed: T | string, keep: (accepted: T) => void): string | null => {
        if (typeof parsed === 'string') return parsed;
        keep(parsed);
        return null;
      };
      switch (key) {
        case 'interface.listenport': return take(parseListenPort(value), (port) => { device.listenPort = port; });
        case 'interface.fwmark': return take(parseFwmark(value), (mark) => { device.fwmark = mark; });
        case 'interface.privatekey': return take(parseKey(value), (privateKey) => { device.privateKey = privateKey; });
        case 'peer.publickey': return take(parseKey(value), (publicKey) => { peer.config = { ...peer.config, publicKey }; });
        case 'peer.presharedkey': return take(parseKey(value), (presharedKey) => { peer.config = { ...peer.config, presharedKey }; });
        case 'peer.endpoint': return take(parseEndpoint(ctx, value), (endpoint) => { peer.config = { ...peer.config, endpoint }; });
        case 'peer.allowedips': return take(parseAllowedIps(value), (allowed) => {
          peer.config = { ...peer.config, allowedIps: [...(peer.config.allowedIps ?? []), ...allowed] };
        });
        case 'peer.persistentkeepalive': return take(parseKeepalive(value), (seconds) => { peer.keepalive = seconds; });
        default: return `Line unrecognized: \`${line}'`;
      }
    })();
    if (refusal !== null) return `${refusal}\nConfiguration parsing error`;
  }
  if (edits.some(({ config }) => config.publicKey === undefined)) return 'A peer is missing a public key\nInvalid configuration';
  return { ...device, edits: edits.map(({ config, keepalive }) => ({ config: config as WireGuardPeerConfig, keepalive, remove: false, allowedMode: 'replace', removedAllowed: [] })) };
}

function readConfiguration(ctx: LinuxCommandContext, args: string[]): Outcome {
  const fail = (message: string): Outcome => ({ output: '', exitCode: 1, stderr: message });
  const [verb, name, path] = args;
  if (args.length !== 3) return fail(`Usage: ${PROG} ${verb} <interface> <configuration filename>`);
  const file = ctx.executor.vfs.normalizePath(path, ctx.executor.getCwd());
  const text = ctx.executor.readFile(file);
  if (text === null) return fail(`fopen: ${ctx.executor.vfs.absenceOf(file)}`);
  const read = configurationOf(ctx, text);
  if (typeof read === 'string') return fail(read);
  if (verb === 'addconf') return applyChange(ctx, name, { ...read, replacePeers: false });
  const whole = { listenPort: read.listenPort ?? 0, fwmark: read.fwmark ?? 0, privateKey: read.privateKey ?? new Uint8Array(32) };
  if (verb === 'setconf') return applyChange(ctx, name, { ...whole, edits: read.edits, replacePeers: true });
  const kept = new Set(read.edits.map((edit) => keyText(edit.config.publicKey)));
  const gone: PeerEdit[] = [...ctx.wireguard?.device(name)?.peers.values() ?? []].filter((peer) => !kept.has(keyText(peer.publicKey)))
    .map((peer) => ({ config: { publicKey: peer.publicKey }, remove: true, removedAllowed: [] }));
  return applyChange(ctx, name, { ...whole, edits: read.edits.length === 0 ? [] : [...gone, ...read.edits], replacePeers: read.edits.length === 0 });
}

function set(ctx: LinuxCommandContext, args: string[]): Outcome {
  if (args.length < 2) {
    return { output: '', exitCode: 1, stderr: `Usage: ${PROG} set <interface> [listen-port <port>] [fwmark <mark>] [private-key <file path>] [peer <base64 public key> [remove] [preshared-key <file path>] [endpoint <ip>:<port>] [persistent-keepalive <interval seconds>] [allowed-ips [+|-]<ip1>/<cidr1>[,[+|-]<ip2>/<cidr2>]...] ]...` };
  }
  const fail = (message: string): Outcome => ({ output: '', exitCode: 1, stderr: message });
  let listenPort: number | undefined;
  let fwmark: number | undefined;
  let privateKey: Uint8Array | undefined;
  const edits: PeerEdit[] = [];
  let current: PeerEdit | undefined;
  const rest = args.slice(1);
  for (let index = 0; index < rest.length;) {
    const word = rest[index];
    const value = rest[index + 1];
    if (word === 'listen-port' && value !== undefined && current === undefined) {
      const port = parseListenPort(value);
      if (typeof port === 'string') return fail(port);
      listenPort = port; index += 2;
    } else if (word === 'fwmark' && value !== undefined && current === undefined) {
      const mark = parseFwmark(value);
      if (typeof mark === 'string') return fail(mark);
      fwmark = mark; index += 2;
    } else if (word === 'private-key' && value !== undefined && current === undefined) {
      const parsed = parseKeyFile(ctx, value);
      if (typeof parsed === 'string') return fail(parsed);
      privateKey = parsed; index += 2;
    } else if (word === 'peer' && value !== undefined) {
      const key = keyOf(value);
      if (key === null) return fail(`Key is not the correct length or format: \`${value}'`);
      current = { config: { publicKey: key }, remove: false, removedAllowed: [] };
      edits.push(current); index += 2;
    } else if (word === 'remove' && current !== undefined) {
      current.remove = true; index += 1;
    } else if (word === 'endpoint' && value !== undefined && current !== undefined) {
      const endpoint = parseEndpoint(ctx, value);
      if (typeof endpoint === 'string') return fail(endpoint);
      current.config = { ...current.config, endpoint }; index += 2;
    } else if (word === 'allowed-ips' && value !== undefined && current !== undefined) {
      const added: AllowedIp[] = [];
      let editing = false;
      for (const piece of value.replace(/\s+/g, '').split(',').filter((entry) => entry !== '')) {
        const sign = piece.startsWith('+') || piece.startsWith('-') ? piece[0] : '';
        const parsed = parseAllowedIp(sign === '' ? piece : piece.slice(1));
        if (parsed === null) return fail(`Unable to parse IP address: \`${piece}'`);
        if (sign !== '') editing = true;
        if (sign === '-') current.removedAllowed.push(parsed.text); else added.push(parsed);
      }
      current.config = { ...current.config, allowedIps: added };
      current.allowedMode = editing ? 'edit' : 'replace'; index += 2;
    } else if (word === 'persistent-keepalive' && value !== undefined && current !== undefined) {
      const seconds = parseKeepalive(value);
      if (typeof seconds === 'string') return fail(seconds);
      current.keepalive = seconds; index += 2;
    } else if (word === 'preshared-key' && value !== undefined && current !== undefined) {
      const parsed = parseKeyFile(ctx, value);
      if (typeof parsed === 'string') return fail(parsed);
      current.config = { ...current.config, presharedKey: parsed }; index += 2;
    } else return fail(`Invalid argument: ${word}`);
  }
  return applyChange(ctx, args[0], { listenPort, fwmark, privateKey, edits, replacePeers: false });
}

function generateKey(args: string[], clamp: boolean): Outcome {
  if (args.length !== 1) return { output: '', exitCode: 1, stderr: `Usage: ${PROG} ${args[0] ?? 'genkey'}` };
  const raw = systemRandom(32);
  return { output: bytesToBase64(clamp ? clampScalar(raw) : raw), exitCode: 0 };
}

function pubkey(args: string[], stdin: string | undefined): Outcome {
  if (args.length !== 1) return { output: '', exitCode: 1, stderr: `Usage: ${PROG} pubkey` };
  const text = stdin ?? '';
  if (text.replace(/\s+$/, '').length < 44) return { output: '', exitCode: 1, stderr: `${PROG}: Key is not the correct length or format` };
  const key = text.slice(0, 44);
  if (text.slice(44).trim() !== '') return { output: '', exitCode: 1, stderr: `${PROG}: Trailing characters found after key` };
  const decoded = keyOf(key);
  if (decoded === null) return { output: '', exitCode: 1, stderr: `${PROG}: Key is not the correct length or format` };
  return { output: bytesToBase64(publicKeyOf(decoded)), exitCode: 0 };
}

function run(ctx: LinuxCommandContext, args: string[], stdin?: string): Outcome {
  if (args.length === 1 && ['-v', '--version', 'version'].includes(args[0])) {
    return { output: `wireguard-tools v${WG_TOOLS_VERSION} - https://git.zx2c4.com/wireguard-tools/`, exitCode: 0 };
  }
  if (args.length === 1 && ['-h', '--help', 'help'].includes(args[0])) return { output: usage(), exitCode: 0 };
  if (args.length === 0) return show(ctx, []);
  const [subcommand, ...rest] = args;
  switch (subcommand) {
    case 'show': return show(ctx, rest);
    case 'showconf': return showconf(ctx, rest);
    case 'set': return set(ctx, rest);
    case 'setconf': case 'addconf': case 'syncconf': return readConfiguration(ctx, args);
    case 'genkey': return generateKey(args, true);
    case 'genpsk': return generateKey(args, false);
    case 'pubkey': return pubkey(args, stdin);
    default: return { output: '', exitCode: 1, stderr: `Invalid subcommand: \`${subcommand}'\n${usage()}` };
  }
}

export const wgCommand: LinuxCommand = {
  name: 'wg',
  package: 'wireguard-tools',
  needsNetworkContext: true,
  binaryPath: WG_BINARY,
  manSection: 8,
  readsStdin: true,
  ownsHelpOption: true,
  usage: 'wg <cmd> [<args>]',
  help: 'Set and retrieve configuration of WireGuard interfaces.',
  helpText: usage(),
  run(ctx: LinuxCommandContext, args: string[], stdin?: string): string {
    const outcome = run(ctx, args, stdin);
    return [outcome.output, outcome.stderr ?? ''].filter((text) => text.length > 0).join('\n');
  },
  runWithStatusSync(ctx: LinuxCommandContext, args: string[], stdin?: string) {
    return run(ctx, args, stdin);
  },
};
