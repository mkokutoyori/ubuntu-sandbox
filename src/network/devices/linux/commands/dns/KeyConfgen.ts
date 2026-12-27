import { bytesToBase64 } from '@/crypto/encoding';
import { systemRandom } from '@/crypto/random';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { RNDC_KEY_PATH, RNDC_PORT } from '../../bind9/Bind9Service';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { shortOptions } from '../Getopt';

const HIGHEST_PORT = 65535;
const DEFAULT_ALGORITHM = 'hmac-sha256';
const BITS: Readonly<Record<string, number>> = { 'hmac-md5': 128, 'hmac-sha1': 160, 'hmac-sha224': 224, 'hmac-sha256': 256, 'hmac-sha384': 384, 'hmac-sha512': 512 };
const LARGE_KEYS = new Set(['hmac-sha384', 'hmac-sha512']);
const OWNER_ONLY = 0o177;

interface Outcome {
  readonly output: string;
  readonly exitCode: number;
  readonly stderr?: string;
}

class Refusal extends Error {
  constructor(readonly text: string, readonly exitCode = 1) {
    super(text);
  }
}

const rndcUsage = (): string => `Usage:
 rndc-confgen [-a] [-b bits] [-c keyfile] [-k keyname] [-p port] [-s addr] [-t chrootdir] [-u user]
  -a:\t\t generate just the key clause and write it to keyfile (${RNDC_KEY_PATH})
  -A alg:\t algorithm (default hmac-sha256)
  -b bits:\t from 1 through 512, default 256; total length of the secret
  -c keyfile:\t specify an alternate key file (requires -a)
  -k keyname:\t the name as it will be used  in named.conf and rndc.conf
  -p port:\t the port named will listen on and rndc will connect to
  -q:\t\t suppress printing written key path
  -s addr:\t the address to which rndc should connect
  -t chrootdir:\t write a keyfile in chrootdir as well (requires -a)
  -u user:\t set the keyfile owner to "user" (requires -a)
`;

const ddnsUsage = (): string => `Usage:
 ddns-confgen [-a alg] [-k keyname] [-q] [-s name | -z zone]
  -a alg:        algorithm (default hmac-sha256)
  -k keyname:    name of the key as it will be used in named.conf
  -s name:       domain name to be updated using the created key
  -z zone:       name of the zone as it will be used in named.conf
  -q:            quiet mode: print the key, with no explanatory text
`;

const tsigUsage = (): string => `Usage:
 tsig-keygen [-a alg] [keyname]
  -a alg:        algorithm (default hmac-sha256)

`;

function algorithmNamed(program: string, text: string): string {
  const name = text.toLowerCase().replace(/^(?!hmac-)/, 'hmac-');
  if (BITS[name] === undefined) throw new Refusal(`${program}: Unsupported algorithm '${text}'\n`);
  return name;
}

function newSecret(program: string, algorithm: string, bits: number): string {
  const most = LARGE_KEYS.has(algorithm) ? 1024 : 512;
  if (bits < 1 || bits > most) throw new Refusal(`${program}: keysize ${bits} out of range (must be 1-${most})\n\n`);
  const bytes = systemRandom(Math.ceil(bits / 8));
  if (bits % 8 !== 0) bytes[bytes.length - 1] &= 0xff << (8 - (bits % 8));
  return bytesToBase64(bytes);
}

const keyClause = (name: string, algorithm: string, secret: string): string => `key "${name}" {\n\talgorithm ${algorithm};\n\tsecret "${secret}";\n};\n`;

function* options(program: string, args: readonly string[], letters: string, usage: string): Generator<{ readonly letter: string; readonly value: string } | { readonly operand: string }> {
  for (const found of shortOptions(args, `+${letters}`)) {
    if (found.kind === 'operand') {
      for (const operand of args.slice(found.index)) yield { operand };
      return;
    }
    if (found.kind !== 'option') {
      const letter = found.kind === 'invalid' || found.kind === 'missing-argument' ? found.letter : '-';
      if (letter === '?') throw new Refusal(usage, 0);
      throw new Refusal(`${program}: invalid argument -${letter}\n${usage}`);
    }
    if (found.letter === 'h') throw new Refusal(usage, 0);
    if (found.letter === 'r') throw new Refusal(`${program}: The -r option has been deprecated.\n`);
    yield { letter: found.letter, value: found.argument ?? '' };
  }
}

const isAddress = (text: string): boolean => IPAddress.tryParse(text) !== null || IPv6Address.tryParse(text) !== null;

function writeKeyFile(ctx: LinuxCommandContext, program: string, file: string, owner: string | null, content: string): void {
  const { vfs, userMgr } = ctx.executor;
  const path = vfs.normalizePath(file, ctx.executor.getCwd());
  if (vfs.exists(path)) vfs.deleteFile(path);
  if (!vfs.writeFile(path, content, userMgr.currentUid, userMgr.currentGid, OWNER_ONLY)) {
    const reason = vfs.exists(path.slice(0, path.lastIndexOf('/')) || '/') ? 'permission denied' : 'file not found';
    throw new Refusal(`${program}: create keyfile: ${reason}\n`);
  }
  if (owner === null) return;
  const account = userMgr.getUser(owner);
  if (account === undefined) throw new Refusal(`${program}: unable to set file owner\n\n`);
  vfs.chown(path, account.uid, account.gid);
}

function rndcConfgen(ctx: LinuxCommandContext, args: readonly string[]): Outcome {
  const program = 'rndc-confgen';
  let [algorithm, name, address, file] = [DEFAULT_ALGORITHM, 'rndc-key', '127.0.0.1', RNDC_KEY_PATH];
  let [port, bits] = [RNDC_PORT, -1];
  let chroot: string | null = null;
  let user: string | null = null;
  let keyOnly = false;
  for (const option of options(program, args, 'aA:b:c:hk:Mmp:r:s:t:u:Vy', rndcUsage())) {
    if ('operand' in option) throw new Refusal(rndcUsage());
    const { letter, value } = option;
    switch (letter) {
      case 'a': keyOnly = true; break;
      case 'A': algorithm = algorithmNamed(program, value); break;
      case 'b':
        if (!/^\d+$/.test(value)) throw new Refusal(`${program}: -b requires a non-negative number\n`);
        bits = Number(value);
        break;
      case 'c': file = value; break;
      case 'k': name = value; break;
      case 'p':
        if (!/^\d+$/.test(value) || Number(value) > HIGHEST_PORT) throw new Refusal(`${program}: port '${value}' out of range\n`);
        port = Number(value);
        break;
      case 's':
        if (!isAddress(value)) throw new Refusal(`${program}: -s should be an IPv4 or IPv6 address\n`);
        address = value;
        break;
      case 't': chroot = value; break;
      case 'u': user = value; break;
      default:
    }
  }
  const stderr = algorithm === 'hmac-md5' ? 'warning: use of hmac-md5 for RNDC keys is deprecated; hmac-sha256 is now recommended.\n' : '';
  const secret = newSecret(program, algorithm, bits < 0 ? BITS[algorithm] : bits);
  const clause = keyClause(name, algorithm, secret);
  if (keyOnly) {
    const files: (readonly [string, string | null])[] = [[file, chroot === null ? user : null]];
    if (chroot !== null) files.push([`${chroot}${file.startsWith('/') ? '' : '/'}${file}`, user]);
    for (const [path, owner] of files) writeKeyFile(ctx, program, path, owner, clause);
    return { output: files.map(([path]) => `wrote key file "${path}"\n`).join(''), exitCode: 0, stderr };
  }
  return {
    output: `# Start of rndc.conf\n${clause}\noptions {\n\tdefault-key "${name}";\n\tdefault-server ${address};\n\tdefault-port ${port};\n};\n# End of rndc.conf\n\n`
      + '# Use with the following in named.conf, adjusting the allow list as needed:\n'
      + `# key "${name}" {\n# \talgorithm ${algorithm};\n# \tsecret "${secret}";\n# };\n# \n`
      + `# controls {\n# \tinet ${address} port ${port}\n# \t\tallow { ${address}; } keys { "${name}"; };\n# };\n# End of named.conf\n`,
    exitCode: 0, stderr,
  };
}

function updatePolicyNote(name: string, domain: string | null, zone: string | null): string {
  if (domain !== null) {
    return `\n# Then, in the "zone" statement for the zone containing the\n# name "${domain}", place an "update-policy" statement\n# like this one, adjusted as needed for your preferred permissions:\n`
      + `update-policy {\n\t  grant ${name} name ${domain} ANY;\n};\n`;
  }
  if (zone !== null) {
    return `\n# Then, in the "zone" definition statement for "${zone}",\n# place an "update-policy" statement like this one, adjusted as \n# needed for your preferred permissions:\n`
      + `update-policy {\n\t  grant ${name} zonesub ANY;\n};\n`;
  }
  return '\n# Then, in the "zone" statement for each zone you wish to dynamically\n# update, place an "update-policy" statement granting update permission\n'
    + '# to this key.  For example, the following statement grants this key\n# permission to update any name within the zone:\n'
    + `update-policy {\n\tgrant ${name} zonesub ANY;\n};\n`;
}

function updateKey(program: 'tsig-keygen' | 'ddns-confgen', args: readonly string[]): Outcome {
  const isConfgen = program === 'ddns-confgen';
  const usage = isConfgen ? ddnsUsage() : tsigUsage();
  let algorithm = DEFAULT_ALGORITHM;
  let name: string | null = null;
  let domain: string | null = null;
  let zone: string | null = null;
  let isQuiet = !isConfgen;
  for (const option of options(program, args, 'a:hk:Mmr:qs:y:z:', usage)) {
    if ('operand' in option) {
      if (isConfgen || name !== null) throw new Refusal(usage);
      name = option.operand;
      continue;
    }
    const { letter, value } = option;
    if (!isConfgen && 'kyqsz'.includes(letter)) throw new Refusal(usage);
    if (letter === 'a') algorithm = algorithmNamed(program, value);
    else if (letter === 'k' || letter === 'y') name = value;
    else if (letter === 'q') isQuiet = true;
    else if (letter === 's') domain = value;
    else if (letter === 'z') zone = value;
  }
  if (domain !== null && zone !== null) throw new Refusal(usage);
  const suffix = domain ?? zone;
  const keyName = name ?? `${isConfgen ? 'ddns-key' : 'tsig-key'}${suffix === null ? '' : `.${suffix}`}`;
  const clause = keyClause(keyName, algorithm, newSecret(program, algorithm, BITS[algorithm]));
  if (isQuiet) return { output: clause, exitCode: 0 };
  return {
    output: '# To activate this key, place the following in named.conf, and\n# in a separate keyfile on the system or systems from which nsupdate\n# will be run:\n'
      + clause + updatePolicyNote(keyName, domain, zone)
      + '\n# After the keyfile has been placed, the following command will\n# execute nsupdate using this key:\nnsupdate -k <keyfile>\n',
    exitCode: 0,
  };
}

function generator(name: string, run: (ctx: LinuxCommandContext, args: readonly string[]) => Outcome, usage: string, help: string): LinuxCommand {
  const attempt = (ctx: LinuxCommandContext, args: readonly string[]): Outcome => {
    try {
      return run(ctx, args);
    } catch (error) {
      if (error instanceof Refusal) return { output: '', stderr: error.text, exitCode: error.exitCode };
      throw error;
    }
  };
  return {
    name, needsNetworkContext: true, manSection: 8, usage, help,
    run: (ctx, args) => attempt(ctx, args).output,
    runWithStatusSync: (ctx, args) => attempt(ctx, args),
  };
}

export const rndcConfgenCommand = generator('rndc-confgen', rndcConfgen,
  'rndc-confgen [-a] [-A algorithm] [-b keysize] [-c keyfile] [-h] [-k keyname] [-p port] [-s address] [-t chrootdir] [-u user]',
  'Generates configuration files for rndc: a key, and the matching controls statement of named.conf.');
export const tsigKeygenCommand = generator('tsig-keygen', (_ctx, args) => updateKey('tsig-keygen', args), 'tsig-keygen [-a algorithm] [-h] [name]',
  'Generates a key for use in TSIG signing, in the format of named.conf.');
export const ddnsConfgenCommand = generator('ddns-confgen', (_ctx, args) => updateKey('ddns-confgen', args), 'ddns-confgen [-a algorithm] [-h] [-k keyname] [-q] [-s name] [-z zone]',
  'Generates a key for use with nsupdate and dynamic DNS updates.');
