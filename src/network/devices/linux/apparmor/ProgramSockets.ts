import type { ProgramConfinement, ProgramRefusal } from './ProgramConfinement';

interface SocketNeed {
  readonly family: string;
  readonly type: string;
  readonly protocol: number;
}

interface NetworkProgram {
  needs(args: readonly string[]): SocketNeed;
  refusal(args: readonly string[]): ProgramRefusal;
}

const TCP: SocketNeed = { family: 'inet', type: 'stream', protocol: 6 };
const UDP: SocketNeed = { family: 'inet', type: 'dgram', protocol: 17 };
const ICMP: SocketNeed = { family: 'inet', type: 'raw', protocol: 1 };
const EVERY_FRAME = 768;
const PACKET: SocketNeed = { family: 'packet', type: 'raw', protocol: EVERY_FRAME };

const operandsOf = (args: readonly string[]): string[] => args.filter((word) => !word.startsWith('-'));
const plainly = (text: string, exitCode: number): ProgramRefusal => ({ text, exitCode });

const PROGRAMS: Readonly<Record<string, NetworkProgram>> = {
  curl: { needs: () => TCP, refusal: (args) => plainly(args.some((word) => /^-[a-zA-Z]*s/.test(word) || word === '--silent') ? '' : "curl: (7) Couldn't connect to server", 7) },
  wget: { needs: () => TCP, refusal: () => plainly('failed: Permission denied.', 4) },
  ssh: { needs: () => TCP, refusal: (args) => plainly(`ssh: connect to host ${(operandsOf(args)[0] ?? '').replace(/^.*@/, '')} port 22: failure`, 255) },
  ping: { needs: () => ICMP, refusal: () => plainly('ping: socktype: SOCK_RAW\nping: socket: Permission denied\nping: => missing cap_net_raw+p capability or setuid?', 2) },
  nc: { needs: (args) => (args.some((word) => /^-[a-z]*u/.test(word)) ? UDP : TCP), refusal: () => plainly('nc: socket: Permission denied', 1) },
  dig: { needs: () => UDP, refusal: () => plainly(';; no servers could be reached', 9) },
  traceroute: { needs: () => UDP, refusal: () => plainly('socket: Permission denied', 1) },
  tcpdump: { needs: () => PACKET, refusal: (args) => plainly(`tcpdump: ${args[args.indexOf('-i') + 1] ?? 'eth0'}: You don't have permission to capture on that device\n(socket: Permission denied)`, 1) },
};

export function socketRefusal(confinement: ProgramConfinement, program: string, args: readonly string[]): ProgramRefusal | null {
  const known = PROGRAMS[program];
  const need = known?.needs(args) ?? TCP;
  if (confinement.opensSocket(need.family, need.type, need.protocol)) return null;
  return known?.refusal(args) ?? plainly(`${program}: socket: Permission denied`, 1);
}
