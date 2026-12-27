/**
 * `ifconfig` — display and configure network interfaces.
 *
 * Supported invocations:
 *   ifconfig                        — show every interface
 *   ifconfig <if>                   — show a single interface
 *   ifconfig <if> [<ip>[/N]] [netmask M] [broadcast B] [mtu N] [hw ether M]
 *                 [[-]promisc] [txqueuelen N] [add|del A[/N]] [up|down] …
 *
 * Output is produced by the shared `LinuxFormatHelpers.formatInterface`
 * so that `LinuxPC` and `LinuxServer` emit exactly the same bytes
 * (including RX/TX counters — fixes the `LinuxServer` regression noted
 * in `linux_gap.md` §3.3).
 *
 * Extracted from `LinuxPC.cmdIfconfig` / `LinuxServer.cmdIfconfig`.
 * See `linux_gap.md` §8.4 (PR 5).
 */

import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { IPAddress, IPv6Address, SubnetMask } from '../../../../core/types';
import { classfulMask } from '@/network/core/ip';
import { executeIpCommand } from '../../LinuxIpCommand';
import { ipCommandContext } from './Ip';

const USAGE = 'ifconfig [interface] [address [netmask mask]]';
const VERSION = 'net-tools 2.10';
const HELP_HINT = "ifconfig: `--help' gives usage information.";
const UNMODELLED_FLAGS: ReadonlySet<string> = new Set([
  'arp', '-arp', 'trailers', '-trailers', 'multicast', '-multicast', 'allmulti', '-allmulti', 'dynamic', '-dynamic',
  '-broadcast', 'pointopoint', '-pointopoint', 'pointtopoint', '-pointtopoint',
]);
const VALUED_WORDS: ReadonlySet<string> = new Set(['mtu', 'netmask', 'txqueuelen', 'hw', 'add', 'del', 'name', 'media', 'mem_start', 'io_addr', 'irq', 'dstaddr', 'tunnel']);

const DENIED_CALLS: Readonly<Record<string, string>> = {
  mtu: 'SIOCSIFMTU', txqueuelen: 'SIOCSIFTXQLEN', hw: 'SIOCSIFHWADDR', netmask: 'SIOCSIFNETMASK', broadcast: 'SIOCSIFBRDADDR',
  add: 'SIOCSIFADDR', del: 'SIOCDIFADDR',
};

interface IfconfigRun { output: string; stderr: string; exitCode: number }

const answered = (output: string): IfconfigRun => ({ output, stderr: '', exitCode: 0 });
const usage = (exitCode: number): IfconfigRun => ({ output: '', stderr: `Usage: ${USAGE}\n`, exitCode });

function linkSettingFailure(ctx: LinuxCommandContext, call: string, words: readonly string[]): string | null {
  const said = String(executeIpCommand(ipCommandContext(ctx), ['link', 'set', 'dev', ...words], false));
  if (said === '') return null;
  const errno = /^RTNETLINK answers: (.*)$/m.exec(said)?.[1];
  return `${call}: ${errno ?? 'Invalid argument'}`;
}

function maskFrom(text: string): SubnetMask | null {
  if (IPAddress.tryParse(text) === null) return null;
  try {
    return new SubnetMask(text);
  } catch {
    return null;
  }
}

function splitPrefix(word: string, limit: number): { host: string; prefix: number | null } | null {
  const slash = word.indexOf('/');
  if (slash < 0) return { host: word, prefix: null };
  const digits = word.slice(slash + 1);
  if (!/^\d+$/.test(digits) || Number(digits) > limit) return null;
  return { host: word.slice(0, slash), prefix: Number(digits) };
}

function configure(ctx: LinuxCommandContext, name: string, words: readonly string[]): IfconfigRun {
  const port = ctx.net.getPorts().get(name);
  const errors: string[] = [];
  const done = (): IfconfigRun => ({ output: '', stderr: errors.map((line) => `${line}\n`).join(''), exitCode: errors.length > 0 ? 1 : 0 });
  const readAddress = (host: string): IPAddress | null => {
    const address = IPAddress.tryParse(host) ?? ctx.net.resolveHostnameSync(host);
    if (address === null) errors.push(`${host}: Unknown host`);
    return address;
  };
  const failing = (failure: string | null): void => { if (failure !== null) errors.push(failure); };
  const denied = !ctx.executor.holdsCapability('CAP_NET_ADMIN');
  let maskGiven = false;
  const queue = words[0] === 'inet' ? words.slice(1) : [...words];
  for (let at = 0; at < queue.length; at++) {
    const word = queue[at];
    if (word === 'up' || word === 'down') {
      if (port === undefined) errors.push(`${name}: ERROR while getting interface flags: No such device`);
      else if (denied) errors.push('SIOCSIFFLAGS: Operation not permitted');
      else ctx.net.setInterfaceAdmin(name, word === 'up');
      continue;
    }
    if (word === 'promisc' || word === '-promisc') {
      if (denied) { errors.push('SIOCSIFFLAGS: Operation not permitted'); continue; }
      failing(linkSettingFailure(ctx, 'SIOCSIFFLAGS', [name, 'promisc', word === 'promisc' ? 'on' : 'off']));
      continue;
    }
    if (UNMODELLED_FLAGS.has(word)) {
      errors.push('SIOCSIFFLAGS: Operation not supported');
      continue;
    }
    if (VALUED_WORDS.has(word) && queue[at + 1] === undefined) return usage(3);
    if (word === 'broadcast') {
      const value = queue[++at];
      if (value !== undefined) readAddress(value);
      continue;
    }
    if (port === undefined) {
      errors.push('SIOCSIFADDR: No such device', `${name}: ERROR while getting interface flags: No such device`);
      return done();
    }
    if (denied) {
      const call = DENIED_CALLS[word];
      if (call !== undefined) {
        errors.push(`${call}: Operation not permitted`);
        if (VALUED_WORDS.has(word) || word === 'broadcast') at += word === 'hw' ? 2 : 1;
      } else if (readAddress(word.split('/')[0]) === null) {
        errors.push(HELP_HINT);
        return done();
      } else errors.push('SIOCSIFADDR: Operation not permitted', 'SIOCSIFFLAGS: Operation not permitted');
      continue;
    }
    if (word === 'mtu' || word === 'txqueuelen') {
      failing(linkSettingFailure(ctx, word === 'mtu' ? 'SIOCSIFMTU' : 'SIOCSIFTXQLEN', [name, word, queue[++at]]));
      continue;
    }
    if (word === 'hw') {
      const type = queue[++at];
      const address = queue[++at];
      if (type !== 'ether' || address === undefined) return usage(3);
      if (!/^([0-9a-f]{1,2}:){5}[0-9a-f]{1,2}$/i.test(address)) errors.push(`${address}: invalid ether address.`);
      else failing(linkSettingFailure(ctx, 'SIOCSIFHWADDR', [name, 'address', address]));
      continue;
    }
    if (word === 'netmask') {
      if (maskGiven) return usage(3);
      const mask = readAddress(queue[++at]);
      maskGiven = true;
      if (mask === null) continue;
      const own = port.getIPAddress();
      const typed = maskFrom(mask.toString());
      if (typed === null) errors.push('SIOCSIFNETMASK: Invalid argument');
      else if (own === null) errors.push('SIOCSIFNETMASK: Cannot assign requested address');
      else ctx.net.configureInterface(name, own, typed);
      continue;
    }
    if (word === 'add' || word === 'del') {
      const outcome = changeExtraAddress(ctx, name, word, queue[++at], errors);
      if (outcome === 'usage') return usage(3);
      continue;
    }
    if (VALUED_WORDS.has(word)) {
      at++;
      errors.push(`${word}: Operation not supported`);
      continue;
    }
    const typed = splitPrefix(word, 32);
    if (typed === null || (typed.prefix !== null && maskGiven)) return usage(3);
    const address = readAddress(typed.host);
    if (address === null) {
      errors.push(HELP_HINT);
      return done();
    }
    if (address.toString() === '0.0.0.0') {
      ctx.net.clearInterfaceIP(name);
      continue;
    }
    const following = queue[at + 1] === 'netmask' && queue[at + 2] !== undefined ? maskFrom(queue[at + 2]) : null;
    if (following !== null) {
      at += 2;
      maskGiven = true;
    }
    const mask = following ?? (typed.prefix === null ? new SubnetMask(classfulMask(address.toString())) : SubnetMask.fromCIDR(typed.prefix));
    if (typed.prefix !== null) maskGiven = true;
    ctx.net.configureInterface(name, address, mask);
  }
  return done();
}

function changeExtraAddress(ctx: LinuxCommandContext, name: string, verb: 'add' | 'del', word: string, errors: string[]): 'usage' | 'done' {
  if (word.includes(':')) {
    const typed = splitPrefix(word, 128);
    if (typed === null) return 'usage';
    const address = IPv6Address.tryParse(typed.host);
    if (address === null) errors.push(`${typed.host}: Resolver Error 0 (no error)`);
    else if (verb === 'add' ? !ctx.net.configureIPv6Interface(name, address, typed.prefix ?? 128) : !ctx.net.removeIPv6Interface(name, address)) {
      errors.push(verb === 'add' ? 'SIOCSIFADDR: File exists' : 'SIOCDIFADDR: Cannot assign requested address');
    }
    return 'done';
  }
  const address = IPAddress.tryParse(word);
  const mask = ctx.net.getPorts().get(name)?.getSubnetMask() ?? null;
  if (address === null) errors.push(`${word}: Unknown host`);
  else if (mask === null) errors.push(`Interface ${name} not initialized`);
  else if (verb === 'add') ctx.net.addSecondaryInterfaceIP(name, address, mask);
  else ctx.net.removeSecondaryInterfaceIP(name, address);
  return 'done';
}

function runIfconfig(ctx: LinuxCommandContext, args: readonly string[]): IfconfigRun {
  const ports = ctx.net.getPorts();
  let at = 0;
  let all = false;
  for (; at < args.length && args[at].startsWith('-'); at++) {
    const option = args[at];
    if (option === '-a') all = true;
    else if (option === '-v') continue;
    else if (['-V', '-version', '--version'].includes(option)) return { output: VERSION, stderr: '', exitCode: 0 };
    else if (['-?', '-h', '-help', '--help'].includes(option)) return answered(`Usage: ${USAGE}`);
    else return { output: '', stderr: `ifconfig: option \`${option}' not recognised.\n${HELP_HINT}\n`, exitCode: 1 };
  }
  const [name, ...words] = args.slice(at);
  if (name === undefined) {
    return answered([...ports.values()].filter((port) => all || port.getIsUp()).map((port) => ctx.fmt.formatInterface(port)).join('\n\n'));
  }
  if (words.length > 0) return configure(ctx, name, words);
  const port = ports.get(name);
  if (port === undefined) return { output: '', stderr: `${name}: error fetching interface information: Device not found\n`, exitCode: 1 };
  return answered(ctx.fmt.formatInterface(port));
}

export const ifconfigCommand: LinuxCommand = {
  name: 'ifconfig',
  needsNetworkContext: true,
  manSection: 8,
  usage: USAGE,
  help:
    'Configure a network interface.\n\n' +
    'If no arguments are given, ifconfig displays the status of all active\n' +
    'interfaces. If a single interface argument is given, it displays the\n' +
    'status of that interface only. If an address is also specified, it\n' +
    'configures the interface with the given IPv4 address and optional\n' +
    'netmask.',

  complete(ctx: LinuxCommandContext, args: string[]): string[] {
    if (args.length <= 1) return Array.from(ctx.net.getPorts().keys());
    return IPAddress.tryParse(args[args.length - 2] ?? '') === null ? [] : ['netmask'];
  },

  run(ctx: LinuxCommandContext, args: string[]): string {
    const result = runIfconfig(ctx, args);
    return `${result.stderr}${result.output}`.replace(/\n$/, '');
  },

  runWithStatusSync(ctx: LinuxCommandContext, args: string[]) {
    return runIfconfig(ctx, args);
  },
};
