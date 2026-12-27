import { APR1_MAGIC, md5Crypt, MD5_CRYPT_MAGIC, sha256Crypt, sha512Crypt } from '@/crypto/passwords';
import { ITOA64 } from '@/crypto/passwords/itoa64';
import { CommandSession, resultOf } from './CommandSession';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { readInputText } from './OpenSslIo';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import { PASSWD_OPTIONS } from './UtilityOptionTables';

const LONGEST_PASSWORD = 256;
const MD5_SALT_LENGTH = 8;
const SHA_SALT_LENGTH = 16;
const UNLIMITED = Number.MAX_SAFE_INTEGER;
const NO_HASH = '<NULL>';
const ROUNDS_PREFIX = 'rounds=';

interface PasswordScheme { readonly saltLength: number; hash(password: string, salt: string): string }

function shaScheme(crypt: (password: string, salt: string, rounds: number | null) => string): PasswordScheme {
  return {
    saltLength: SHA_SALT_LENGTH,
    hash: (password, given) => {
      const chosen = /^rounds=(\d*)\$/.exec(given);
      if (chosen === null && given.startsWith(ROUNDS_PREFIX)) return NO_HASH;
      const salt = chosen === null ? given : given.slice(chosen[0].length);
      return salt === '' ? NO_HASH : crypt(password, salt, chosen === null ? null : Math.min(Number(chosen[1]), UNLIMITED));
    },
  };
}

const md5Scheme = (magic: string): PasswordScheme => ({ saltLength: MD5_SALT_LENGTH, hash: (password, salt) => md5Crypt(password, salt, magic) });

const SCHEMES: Readonly<Record<string, PasswordScheme>> = {
  1: md5Scheme(MD5_CRYPT_MAGIC), apr1: md5Scheme(APR1_MAGIC), aixmd5: md5Scheme(''), 5: shaScheme(sha256Crypt), 6: shaScheme(sha512Crypt),
};

class PasswordHashCommand extends CommandSession {
  constructor(private readonly host: OpenSslHost, private readonly line: CommandLine) { super(); }

  run(): OpenSslResult {
    const { line } = this;
    const schemes = line.inOrder().filter(([name]) => SCHEMES[name] !== undefined);
    const sources = line.values('in').length + line.values('stdin').length + (line.rest.length > 0 ? 1 : 0);
    if (schemes.length > 1 || sources > 1) return line.usageError();
    const scheme = SCHEMES[schemes[0]?.[0] ?? '1'];
    const output = this.passwords().map((password) => this.row(scheme, password)).join('\n');
    return { output, stderr: this.messages.join('\n'), exitCode: 0 };
  }

  private passwords(): readonly string[] {
    const { line, host } = this;
    if (line.rest.length > 0) return line.rest;
    if (line.has('in') || line.has('stdin')) {
      const text = this.obtained(readInputText(host, line.value('in')));
      return text === '' ? [] : text.replace(/\n$/, '').split('\n');
    }
    return [this.asked()];
  }

  private asked(): string {
    const [first, second] = (this.host.stdin() ?? '').split('\n').slice(0, -1);
    this.say('Password: ');
    if (first === undefined) return this.refuse();
    if (!this.line.has('salt') && !this.line.has('noverify')) {
      this.say('Verifying - Password: ');
      if (second !== first) return this.refuse(...(second === undefined ? [] : ['Verify failure']));
    }
    return first;
  }

  private row(scheme: PasswordScheme, given: string): string {
    const { line } = this;
    const password = given.slice(0, LONGEST_PASSWORD);
    if (password !== given && !line.has('quiet')) this.say(`Warning: truncating password to ${LONGEST_PASSWORD} characters`);
    const salt = line.value('salt') ?? Array.from(this.host.randomBytes(scheme.saltLength), (byte) => ITOA64[byte & 0x3f]).join('');
    const hash = scheme.hash(password, salt);
    if (!line.has('table')) return hash;
    return line.has('reverse') ? `${hash}\t${password}` : `${password}\t${hash}`;
  }
}

export function runPasswd(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(PASSWD_OPTIONS, argv);
  return parsed.ok === false ? parsed.result : resultOf(() => new PasswordHashCommand(host, parsed.line).run());
}
