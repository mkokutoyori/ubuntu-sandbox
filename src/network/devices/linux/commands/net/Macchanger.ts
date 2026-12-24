import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { MACAddress } from '@/network/core/types';
import { kernelHostname } from '../../KernelHostname';
import { simulatedDigest } from '@/network/dns/dnssec/Digest';
import { MACCHANGER_BINARY, MACCHANGER_LIST_DIR, MACCHANGER_VERSION } from '../../net/MacchangerData';

const HELP = [
  'GNU MAC Changer',
  'Usage: macchanger [options] device',
  '',
  '  -h,  --help                   Print this help',
  '  -V,  --version                Print version and exit',
  '  -s,  --show                   Print the MAC address and exit',
  "  -e,  --ending                 Don't change the vendor bytes",
  '  -a,  --another                Set random vendor MAC of the same kind',
  '  -A                            Set random vendor MAC of any kind',
  '  -p,  --permanent              Reset to original, permanent hardware MAC',
  '  -r,  --random                 Set fully random MAC',
  '  -l,  --list[=keyword]         Print known vendors',
  '  -b,  --bia                    Pretend to be a burned-in-address',
  '  -m,  --mac=XX:XX:XX:XX:XX:XX  Set the MAC XX:XX:XX:XX:XX:XX',
  '',
  'Report bugs to https://github.com/alobbs/macchanger/issues',
].join('\n');

const USAGE = ['GNU MAC Changer', 'Usage: macchanger [options] device', '', "Try `macchanger --help' for more options."].join('\n');

const VERSION_TEXT = [
  `GNU MAC changer ${MACCHANGER_VERSION}`,
  'Written by Alvaro Lopez Ortega <alvaro@gnu.org>',
  '',
  'Copyright (C) 2003,2013 Alvaro Lopez Ortega <alvaro@gnu.org>.',
  'This is free software; see the source for copying conditions.  There is NO',
  'warranty; not even for MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.',
].join('\n');

const LONG_OPTIONS: ReadonlyArray<{ name: string; letter: string; argument: 'none' | 'optional' | 'required' }> = [
  { name: 'help', letter: 'h', argument: 'none' }, { name: 'version', letter: 'V', argument: 'none' },
  { name: 'random', letter: 'r', argument: 'none' }, { name: 'ending', letter: 'e', argument: 'none' },
  { name: 'endding', letter: 'e', argument: 'none' }, { name: 'another', letter: 'a', argument: 'none' },
  { name: 'permanent', letter: 'p', argument: 'none' }, { name: 'show', letter: 's', argument: 'none' },
  { name: 'another_any', letter: 'A', argument: 'none' }, { name: 'bia', letter: 'b', argument: 'none' },
  { name: 'list', letter: 'l', argument: 'optional' }, { name: 'mac', letter: 'm', argument: 'required' },
];

const SHORT_LETTERS = 'VasAbrephl';

interface Parsed {
  letters: Set<string>;
  setMac: string | null;
  keyword: string | null;
  operands: string[];
  diagnostics: string[];
}

function parse(args: readonly string[]): Parsed {
  const parsed: Parsed = { letters: new Set(), setMac: null, keyword: null, operands: [], diagnostics: [] };
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word === '--') {
      parsed.operands.push(...args.slice(index + 1));
      break;
    }
    if (word.startsWith('--')) {
      const [name, inline] = word.slice(2).split(/=(.*)/s, 2);
      const candidates = LONG_OPTIONS.filter((option) => option.name === name);
      const matches = candidates.length > 0 ? candidates : LONG_OPTIONS.filter((option) => option.name.startsWith(name));
      const distinct = new Set(matches.map((option) => option.letter));
      if (matches.length === 0) {
        parsed.diagnostics.push(`macchanger: unrecognized option '${word}'`);
        parsed.letters.add('h');
        continue;
      }
      if (distinct.size > 1) {
        parsed.diagnostics.push(`macchanger: option '${word}' is ambiguous`);
        parsed.letters.add('h');
        continue;
      }
      const option = matches[0];
      parsed.letters.add(option.letter);
      if (option.argument === 'required') {
        const value = inline ?? args[++index];
        if (value === undefined) {
          parsed.diagnostics.push(`macchanger: option '--${option.name}' requires an argument`);
          parsed.letters.add('h');
        } else parsed.setMac = value;
      } else if (option.argument === 'optional') parsed.keyword = inline ?? null;
      continue;
    }
    if (word.startsWith('-') && word.length > 1) {
      for (let at = 1; at < word.length; at++) {
        const letter = word[at];
        if (letter === 'm') {
          const attached = word.slice(at + 1);
          const value = attached !== '' ? attached : args[++index];
          parsed.letters.add('m');
          if (value === undefined) {
            parsed.diagnostics.push("macchanger: option requires an argument -- 'm'");
            parsed.letters.add('h');
          } else parsed.setMac = value;
          break;
        }
        if (SHORT_LETTERS.includes(letter)) parsed.letters.add(letter);
        else {
          parsed.diagnostics.push(`macchanger: invalid option -- '${letter}'`);
          parsed.letters.add('h');
        }
      }
      continue;
    }
    parsed.operands.push(word);
  }
  return parsed;
}

interface VendorEntry {
  readonly bytes: readonly number[];
  readonly name: string;
}

function readList(ctx: LinuxCommandContext, path: string): VendorEntry[] | null {
  const text = ctx.executor.vfs.readFile(path);
  if (text === null) return null;
  return text.split('\n').filter((line) => line !== '').map((line) => ({
    bytes: [0, 3, 6].map((at) => Number.parseInt(line.slice(at, at + 2), 16) & 0xff),
    name: line.slice(9),
  }));
}

const counters = new WeakMap<object, number>();

function randomSource(ctx: LinuxCommandContext, device: string): () => number {
  return () => {
    const next = (counters.get(ctx.executor.machineExecutor) ?? 0) + 1;
    counters.set(ctx.executor.machineExecutor, next);
    return Number.parseInt(simulatedDigest(`${kernelHostname(ctx.executor.vfs)}:${device}:${next}`).slice(0, 8), 16);
  };
}

function randomise(octets: number[], lastBytes: 3 | 6, bia: boolean, random: () => number): void {
  if (lastBytes === 6) {
    octets[0] = (random() % 255) & 0xfc;
    octets[1] = random() % 255;
    octets[2] = random() % 255;
  }
  octets[3] = random() % 255;
  octets[4] = random() % 255;
  octets[5] = random() % 255;
  octets[0] = bia ? octets[0] & ~2 : octets[0] | 2;
}

function sameOctets(a: readonly number[], b: readonly number[]): boolean {
  return a.every((octet, index) => octet === b[index]);
}

function run(ctx: LinuxCommandContext, args: string[]): { output: string; exitCode: number; stderr?: string } {
  const parsed = parse(args);
  const stderr: string[] = [...parsed.diagnostics];
  const out: string[] = [];
  const finish = (exitCode: number): { output: string; exitCode: number; stderr?: string } =>
    ({ output: out.join('\n'), exitCode, ...(stderr.length > 0 ? { stderr: stderr.join('\n') } : {}) });
  if (parsed.letters.has('V')) { out.push(VERSION_TEXT); return finish(0); }
  if (parsed.letters.has('h')) { out.push(HELP); return finish(0); }
  const others = readList(ctx, `${MACCHANGER_LIST_DIR}/OUI.list`);
  const wireless = readList(ctx, `${MACCHANGER_LIST_DIR}/wireless.list`);
  if (others === null) stderr.push(`[ERROR] Could not read data file: ${MACCHANGER_LIST_DIR}/OUI.list`);
  if (wireless === null) stderr.push(`[ERROR] Could not read data file: ${MACCHANGER_LIST_DIR}/wireless.list`);
  if (others === null || wireless === null) return finish(1);
  if (parsed.letters.has('l')) {
    const section = (title: string, list: VendorEntry[]): void => {
      out.push(title, 'Num    MAC        Vendor', '---    ---        ------');
      list.forEach((entry, position) => {
        if (parsed.keyword !== null && !entry.name.includes(parsed.keyword)) return;
        const hex = entry.bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(':');
        out.push(`${String(position).padStart(4, '0')} - ${hex} - ${entry.name}`);
      });
    };
    section('Misc MACs:', others);
    out.push('');
    section('Wireless MACs:', wireless);
    return finish(0);
  }
  if (parsed.operands.length === 0) { out.push(USAGE); return finish(0); }
  const device = parsed.operands[0];
  const port = ctx.net.getPorts().get(device);
  if (port === undefined) {
    stderr.push('[ERROR] Set device name: No such device');
    return finish(1);
  }
  const lookup = (octets: readonly number[], list: VendorEntry[]): string | null =>
    list.find((entry) => entry.bytes.every((byte, index) => byte === octets[index]))?.name ?? null;
  const describe = (label: string, mac: MACAddress): string => {
    const octets = mac.getOctets();
    const wirelessName = lookup(octets, wireless);
    return `${label}${mac}${wirelessName === null ? '' : ' [wireless]'} (${wirelessName ?? lookup(octets, others) ?? 'unknown'})`;
  };
  const random = randomSource(ctx, device);
  const current = port.getMAC();
  const permanent = port.getPermanentMAC();
  if (parsed.letters.has('b') && !parsed.letters.has('r')) {
    stderr.push('[WARNING] Ignoring --bia option that can only be used with --random');
  }
  out.push(describe('Current MAC:   ', current), describe('Permanent MAC: ', permanent));
  if (parsed.letters.has('s')) return finish(0);
  const faked = current.getOctets();
  const pickVendor = (list: VendorEntry[]): void => {
    const chosen = list[random() % list.length];
    for (let at = 0; at < 3; at++) faked[at] = chosen.bytes[at];
  };
  if (parsed.setMac !== null) {
    const text = parsed.setMac;
    if (text.length !== 17) {
      stderr.push(`[ERROR] Incorrect format: MAC length should be 17. ${text}(${text.length})`);
      return finish(1);
    }
    if ([2, 5, 8, 11, 14].some((at) => text[at] !== ':')) {
      stderr.push(`[ERROR] Incorrect format: ${text}`);
      return finish(1);
    }
    for (let at = 0; at < 6; at++) faked[at] = Number.parseInt(text.slice(at * 3, at * 3 + 2), 16) & 0xff || 0;
  } else if (parsed.letters.has('r')) randomise(faked, 6, parsed.letters.has('b'), random);
  else if (parsed.letters.has('e')) randomise(faked, 3, true, random);
  else if (parsed.letters.has('a')) {
    pickVendor(lookup(current.getOctets(), wireless) !== null ? wireless : others);
    randomise(faked, 3, true, random);
  } else if (parsed.letters.has('A')) {
    const total = others.length + wireless.length;
    pickVendor(random() % total < others.length ? others : wireless);
    randomise(faked, 3, true, random);
  } else if (parsed.letters.has('p')) permanent.getOctets().forEach((octet, at) => { faked[at] = octet; });
  else return finish(0);

  const refusal = ctx.executor.userMgr.currentUid !== 0 ? 'Operation not permitted'
    : (faked[0] & 1) === 1 || faked.every((octet) => octet === 0) ? 'Cannot assign requested address' : null;
  if (refusal !== null) {
    stderr.push(`[ERROR] Could not change MAC: interface up or insufficient permissions: ${refusal}`);
    return finish(1);
  }
  port.setMAC(new MACAddress(faked));
  ctx.net.announceInterfaceAddresses(device);
  out.push(describe('New MAC:       ', port.getMAC()));
  if (sameOctets(current.getOctets(), port.getMAC().getOctets())) out.push("It's the same MAC!!");
  return finish(0);
}

export const macchangerCommand: LinuxCommand = {
  name: 'macchanger',
  package: 'macchanger',
  needsNetworkContext: true,
  binaryPath: MACCHANGER_BINARY,
  manSection: 1,
  usage: 'macchanger [options] device',
  help: 'GNU MAC Changer: view and manipulate the MAC address of a network interface.',
  helpText: HELP,
  complete: makeArgCompleter({
    flags: ['-h', '-V', '-s', '-e', '-a', '-A', '-p', '-r', '-l', '-b', '-m',
      '--help', '--version', '--show', '--ending', '--another', '--permanent', '--random', '--list', '--bia', '--mac'],
  }),
  options: [
    { flag: '-s', description: 'Print the MAC address and exit', aliases: ['--show'] },
    { flag: '-e', description: "Don't change the vendor bytes", aliases: ['--ending'] },
    { flag: '-a', description: 'Set random vendor MAC of the same kind', aliases: ['--another'] },
    { flag: '-A', description: 'Set random vendor MAC of any kind' },
    { flag: '-p', description: 'Reset to original, permanent hardware MAC', aliases: ['--permanent'] },
    { flag: '-r', description: 'Set fully random MAC', aliases: ['--random'] },
    { flag: '-b', description: 'Pretend to be a burned-in-address', aliases: ['--bia'] },
    { flag: '-m', description: 'Set the MAC XX:XX:XX:XX:XX:XX', takesArg: true, argName: 'XX:XX:XX:XX:XX:XX', aliases: ['--mac'] },
  ],
  run(ctx: LinuxCommandContext, args: string[]): string {
    const outcome = run(ctx, args);
    return [outcome.output, outcome.stderr ?? ''].filter((text) => text.length > 0).join('\n');
  },
  runWithStatusSync(ctx: LinuxCommandContext, args: string[]) {
    return run(ctx, args);
  },
};
