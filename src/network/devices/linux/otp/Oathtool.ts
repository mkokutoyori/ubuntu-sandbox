import { base32Decode, base32Encode, hotp, type TotpAlgorithm } from '@/crypto/mac';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { parseDateSpec } from '../system/SystemInfo';

const HELP = `oathtool 2.6.7

Generate and validate OATH one-time passwords.  KEY and OTP is the string '-'
to read from standard input, '@FILE' to read from indicated filename, or a hex
encoded value (not recommended on multi-user systems).

Usage: oathtool [OPTIONS]... [KEY [OTP]]...

  -h, --help                    Print help and exit
  -V, --version                 Print version and exit
      --hotp                    use event-based HOTP mode  (default=on)
      --totp[=MODE]             use time-variant TOTP mode (values "SHA1",
                                  "SHA256", or "SHA512")  (default=\`SHA1')
  -b, --base32                  use base32 encoding of KEY instead of hex
                                  (default=off)
  -c, --counter=COUNTER         HOTP counter value
  -s, --time-step-size=DURATION TOTP time-step duration  (default=\`30s')
  -S, --start-time=TIME         when to start counting time steps for TOTP
                                  (default=\`1970-01-01 00:00:00 UTC')
  -N, --now=TIME                use this time as current time for TOTP
                                  (default=\`now')
  -d, --digits=DIGITS           number of digits in one-time password
  -w, --window=WIDTH            number of additional OTPs to generate or
                                  validate against
  -v, --verbose                 explain what is being done  (default=off)

Report bugs to: oath-toolkit-help@nongnu.org
oathtool home page: <https://www.nongnu.org/oath-toolkit/>
General help using GNU software: <https://www.gnu.org/gethelp/>
`;

const VERSION = `oathtool (OATH Toolkit) 2.6.7
Copyright (C) 2009-2021 Simon Josefsson.
License GPLv3+: GNU GPL version 3 or later <https://gnu.org/licenses/gpl.html>.
This is free software: you are free to change and redistribute it.
There is NO WARRANTY, to the extent permitted by law.

Written by Simon Josefsson.
`;

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false }, { name: 'version', letter: 'V', takesArgument: false },
  { name: 'hotp', letter: 'H', takesArgument: false }, { name: 'totp', letter: 'T', takesArgument: false, optionalArgument: true },
  { name: 'base32', letter: 'b', takesArgument: false }, { name: 'counter', letter: 'c', takesArgument: true },
  { name: 'time-step-size', letter: 's', takesArgument: true }, { name: 'start-time', letter: 'S', takesArgument: true },
  { name: 'now', letter: 'N', takesArgument: true }, { name: 'digits', letter: 'd', takesArgument: true },
  { name: 'window', letter: 'w', takesArgument: true }, { name: 'verbose', letter: 'v', takesArgument: false },
];

const DURATION_UNITS: Readonly<Record<string, number>> = {
  '': 1, s: 1, sec: 1, second: 1, seconds: 1, m: 60, min: 60, minute: 60, minutes: 60, h: 3600, hour: 3600, hours: 3600, d: 86_400, day: 86_400, days: 86_400,
};

const EXIT_OTP_INVALID = 2;

export interface OathtoolHost {
  readonly nowMs: number;
  readonly timezone: string;
  readonly input: string;
  readFile(name: string): { readonly content: string } | { readonly reason: string };
}

export interface OathtoolRun {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

class Failure {
  constructor(readonly message: string, readonly exitCode = 1) {}
}

function durationSeconds(text: string): number | null {
  const parsed = /^(\d+)\s*([a-z]*)$/i.exec(text.trim());
  const unit = parsed === null ? undefined : DURATION_UNITS[parsed[2].toLowerCase()];
  return parsed === null || unit === undefined ? null : Number(parsed[1]) * unit;
}

function numberOf(text: string): number {
  if (!/^\s*[+-]?(0x[0-9a-f]+|\d+)$/i.test(text)) throw new Failure(`invalid numeric value: ${text}`);
  return Number(text);
}

const moment = (seconds: number): string => `${new Date(seconds * 1000).toISOString().slice(0, 19).replace('T', ' ')} UTC (${seconds})`;

class Inputs {
  private stdin: string[];
  private readonly files = new Map<string, string[]>();

  constructor(private readonly host: OathtoolHost) { this.stdin = host.input.split('\n'); }

  read(given: string | undefined): string | null {
    if (given === undefined) return null;
    if (!given.startsWith('-') && !given.startsWith('@')) return given;
    if (given === '-') return this.line(this.stdin);
    let lines = this.files.get(given);
    if (lines === undefined) {
      const opened = this.host.readFile(given.slice(1));
      if ('reason' in opened) throw new Failure(`open file for KEY/OTP: ${opened.reason}`);
      lines = opened.content.split('\n');
      this.files.set(given, lines);
    }
    return this.line(lines);
  }

  private line(lines: string[]): string {
    if (lines.length === 0 || (lines.length === 1 && lines[0] === '')) throw new Failure('read file for KEY/OTP');
    return lines.shift()!;
  }
}

function secretOf(text: string, base32: boolean): Uint8Array {
  if (base32) {
    if (!/^[A-Z2-7 ]*=*$/i.test(text)) throw new Failure('base32 decoding failed: Base32 string is invalid');
    return base32Decode(text);
  }
  if (text.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(text)) throw new Failure('hex decoding of secret key failed');
  return hexToBytes(text);
}

function run(args: readonly string[], host: OathtoolHost): string {
  const given = new Map<string, string>();
  const operands: string[] = [];
  for (const item of shortOptions(args, 'hVbc:s:S:N:d:w:v', LONG_OPTIONS)) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') throw new Failure(getoptDiagnostic('', item).replace(/^: /, ''));
    if (item.letter === 'h') return HELP;
    if (item.letter === 'V') return VERSION;
    if (given.has(item.letter)) {
      const long = LONG_OPTIONS.find((option) => option.letter === item.letter)!.name;
      throw new Failure(`\`--${long}'${/[HT]/.test(item.letter) ? '' : ` (\`-${item.letter}')`} option given more than once`);
    }
    given.set(item.letter, item.argument ?? '');
  }
  const numeric = (letter: string): number | null => (given.has(letter) ? numberOf(given.get(letter)!) : null);
  const [counter, askedDigits, askedWindow] = [numeric('c') ?? 0, numeric('d'), numeric('w')];
  if (operands.length === 0) return HELP;
  const inputs = new Inputs(host);
  const key = inputs.read(operands[0])!;
  const otp = inputs.read(operands[1]);
  const secret = secretOf(key, given.has('b'));
  const window = askedWindow ?? 0;
  if (askedDigits !== null && askedDigits !== 6 && askedDigits !== 7 && askedDigits !== 8) throw new Failure('only digits 6, 7 and 8 are supported');
  if (operands.length === 2 && otp !== null && askedDigits !== null && askedDigits !== otp.length) {
    throw new Failure(`given one-time password has bad length ${askedDigits} != ${otp.length}`);
  }
  if (operands.length > 2) throw new Failure('too many parameters');
  const digits = otp === null ? askedDigits ?? 6 : otp.length;
  let shown = '';
  const verbose = given.has('v');
  if (verbose) {
    shown += `Hex secret: ${bytesToHex(secret)}\nBase32 secret: ${paddedBase32(secret)}\n`;
    if (otp !== null) shown += `OTP: ${otp}\n`;
    shown += `Digits: ${digits}\nWindow size: ${window}\n`;
  }

  let algorithm: TotpAlgorithm = 'sha1';
  let first = counter;
  const timed = given.has('T');
  if (timed) {
    const seconds = (text: string): number => {
      const parsed = text === 'now' ? new Date(host.nowMs) : parseDateSpec(text, host.nowMs, host.timezone);
      if (parsed === null) throw new Failure(`cannot parse time \`${text}'`);
      return Math.floor(parsed.getTime() / 1000);
    };
    const now = seconds(given.get('N') ?? 'now');
    const start = seconds(given.get('S') ?? '1970-01-01 00:00:00 UTC');
    const step = durationSeconds(given.get('s') ?? '30s');
    if (step === null || step === 0) throw new Failure(`cannot parse time \`${given.get('s')}'`);
    const mode = (given.get('T') || 'SHA1').toUpperCase();
    algorithm = mode === 'SHA256' ? 'sha256' : mode === 'SHA512' ? 'sha512' : 'sha1';
    first = Math.floor((now - start) / step);
    if (verbose) {
      shown += `TOTP mode: ${algorithm.toUpperCase()}\nStep size (seconds): ${step}\nStart time: ${moment(start)}\nCurrent time: ${moment(now)}\n`
        + `Counter: 0x${first.toString(16).toUpperCase()} (${first})\n\n`;
    }
  } else if (verbose) shown += `Start counter: 0x${first.toString(16).toUpperCase()} (${first})\n\n`;

  if (otp === null) {
    for (let index = 0; index <= window; index++) shown += `${hotp(secret, first + index, digits, algorithm)}\n`;
    return shown;
  }
  for (let distance = 0; distance <= window; distance++) {
    if (hotp(secret, first + distance, digits, algorithm) === otp) return `${shown}${distance}\n`;
    if (timed && distance > 0 && hotp(secret, first - distance, digits, algorithm) === otp) return `${shown}${distance}\n`;
  }
  const range = timed ? [first - Math.floor(window / 2), first + Math.floor(window / 2)] : [first, first + window];
  throw new Failure(`password "${otp}" not found in range ${range[0]} .. ${range[1]}`, EXIT_OTP_INVALID);
}

function paddedBase32(bytes: Uint8Array): string {
  const encoded = base32Encode(bytes);
  return encoded.padEnd(Math.ceil(encoded.length / 8) * 8, '=');
}

export function runOathtool(args: readonly string[], host: OathtoolHost): OathtoolRun {
  try {
    return { output: run(args, host), stderr: '', exitCode: 0 };
  } catch (failure) {
    if (!(failure instanceof Failure)) throw failure;
    return { output: '', stderr: `oathtool: ${failure.message}\n`, exitCode: failure.exitCode };
  }
}
