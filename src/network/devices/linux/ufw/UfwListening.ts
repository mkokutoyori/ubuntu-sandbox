import { UfwRule } from './UfwRule';
import { commandOf } from './UfwCommandLine';
import type { UfwBackend, UfwMachine } from './UfwBackend';
import { IPv6Address } from '../../../core/types';
import { ipv6Text, isInNetwork } from './UfwAddresses';

type ListeningProtocol = 'tcp' | 'tcp6' | 'udp' | 'udp6';

interface Listener {
  readonly protocol: ListeningProtocol;
  readonly port: string;
  readonly address: string;
  readonly program: string;
}

const LISTEN_STATE = '0A';

const littleEndian = (word: string): string => (word.match(/../g) ?? []).reverse().join('');

function addressOfProc(text: string): string {
  if (text.length === 8) return (littleEndian(text).match(/../g) ?? []).map((byte) => parseInt(byte, 16)).join('.');
  const bytes = (text.match(/.{8}/g) ?? []).map(littleEndian).join('');
  return ipv6Text(new IPv6Address((bytes.match(/.{4}/g) ?? []).map((group) => parseInt(group, 16))));
}

function programsByInode({ vfs }: UfwMachine): Map<string, string> {
  const linkOf = (path: string): string | null => {
    const inode = vfs.resolveInode(path, false);
    return inode?.type === 'symlink' ? vfs.linkTarget(inode) : null;
  };
  const programs = new Map<string, string>();
  const pids = (vfs.listDirectory('/proc') ?? []).map(({ name }) => name).filter((name) => /^\d+$/.test(name)).sort();
  for (const pid of pids) {
    const executable = linkOf(`/proc/${pid}/exe`);
    const program = executable === null ? '-' : executable.slice(executable.lastIndexOf('/') + 1);
    for (const { name } of vfs.listDirectory(`/proc/${pid}/fd`) ?? []) {
      const inode = /^socket:\[(\d+)\]$/.exec(linkOf(`/proc/${pid}/fd/${name}`) ?? '')?.[1];
      if (inode !== undefined) programs.set(inode, program);
    }
  }
  return programs;
}

function listenersOf(machine: UfwMachine, protocols: readonly ListeningProtocol[], programs: ReadonlyMap<string, string>): Listener[] {
  return protocols.flatMap((protocol) => (machine.vfs.readFile(`/proc/net/${protocol}`) ?? '').split('\n').slice(1).flatMap((line) => {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 10 || (protocol.startsWith('tcp') && fields[3] !== LISTEN_STATE)) return [];
    const [address, port] = fields[1].split(':');
    return [{ protocol, port: String(parseInt(port, 16)), address: addressOfProc(address), program: programs.get(fields[9]) ?? '-' }];
  }));
}

function interfaceHolding(machine: UfwMachine, address: string): string {
  const v6 = address.includes(':');
  return machine.interfaceNames().find((name) => machine.addressesOf(name, v6)
    .some((own) => own === address || (v6 && own.includes('/') && isInNetwork(address, own, true)))) ?? '';
}

export function listeningReport(machine: UfwMachine, backend: UfwBackend): string {
  const protocols: ListeningProtocol[] = backend.usesIpv6 ? ['tcp', 'tcp6', 'udp', 'udp6'] : ['tcp', 'udp'];
  const listeners = listenersOf(machine, protocols, programsByInode(machine));
  let report = '';
  for (const protocol of protocols) {
    const own = listeners.filter((listener) => listener.protocol === protocol);
    if (own.length === 0) continue;
    report += `${protocol}:\n`;
    for (const port of [...new Set(own.map((listener) => listener.port))].sort()) {
      for (const { address, program } of own.filter((listener) => listener.port === port)) {
        if (address.startsWith('127.') || address.startsWith('::1')) continue;
        const isAny = address === '0.0.0.0' || address === '::';
        const holder = isAny ? '' : interfaceHolding(machine, address);
        report += `  ${port} ${isAny ? '*' : address} (${program})`;
        const rule = new UfwRule('allow', protocol.slice(0, 3), machine.services, { port, destination: isAny ? `${address}/0` : address });
        rule.setV6(protocol.endsWith('6'));
        if (holder !== '') rule.setInterface('in', holder);
        rule.normalize();
        const matching = backend.matching(rule);
        if (matching.length > 0) report += '\n';
        for (const number of matching) report += `   [${String(number).padStart(2)}] ${commandOf(backend.allRules[number - 1])}\n`;
        report += '\n';
      }
    }
  }
  return report;
}
