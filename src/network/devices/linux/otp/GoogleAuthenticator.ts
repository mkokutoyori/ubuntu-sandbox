import { base32Encode, base32Decode, hotp } from '@/crypto/mac';
import type { RandomSource } from '@/crypto/random';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { qrCode } from './QrCode';

const SECRET_BYTES = 16;
const DEFAULT_SCRATCH_CODES = 5;
const MAX_SCRATCH_CODES = 10;
const SCRATCH_CODE_BYTES = 4;
const SCRATCH_CODE_MODULUS = 100_000_000;
const DEFAULT_FILE = '/.google_authenticator';
const CHART_URL = 'https://www.google.com/chart?chs=200x200&chld=M|0&cht=qr&chl=';

const USAGE = `google-authenticator [<options>]
 -h, --help                     Print this message
 -c, --counter-based            Set up counter-based (HOTP) verification
 -C, --no-confirm               Don't confirm code. For non-interactive setups
 -t, --time-based               Set up time-based (TOTP) verification
 -d, --disallow-reuse           Disallow reuse of previously used TOTP tokens
 -D, --allow-reuse              Allow reuse of previously used TOTP tokens
 -f, --force                    Write file without first confirming with user
 -l, --label=<label>            Override the default label in "otpauth://" URL
 -i, --issuer=<issuer>          Override the default issuer in "otpauth://" URL
 -q, --quiet                    Quiet mode
 -Q, --qr-mode={NONE,ANSI,UTF8} QRCode output mode
 -r, --rate-limit=N             Limit logins to N per every M seconds
 -R, --rate-time=M              Limit logins to N per every M seconds
 -u, --no-rate-limit            Disable rate-limiting
 -s, --secret=<file>            Specify a non-standard file location
 -S, --step-size=S              Set interval between token refreshes
 -w, --window-size=W            Set window of concurrently valid codes
 -W, --minimal-window           Disable window of concurrently valid codes
 -e, --emergency-codes=N        Number of emergency codes to generate
`;

const REUSE_QUESTION = 'Do you want to disallow multiple uses of the same authentication\n'
  + 'token? This restricts you to one login about every 30s, but it increases\n'
  + 'your chances to notice or even prevent man-in-the-middle attacks';
const WINDOW_QUESTION = 'By default, a new token is generated every 30 seconds by the mobile app.\n'
  + 'In order to compensate for possible time-skew between the client and the server,\n'
  + 'we allow an extra token before and after the current time. This allows for a\n'
  + 'time skew of up to 30 seconds between authentication server and client. If you\n'
  + 'experience problems with poor time synchronization, you can increase the window\n'
  + 'from its default size of 3 permitted codes (one previous code, the current\n'
  + 'code, the next code) to 17 permitted codes (the 8 previous codes, the current\n'
  + 'code, and the 8 next codes). This will permit for a time skew of up to 4 minutes\n'
  + 'between client and server.\nDo you want to do so?';
const COUNTER_WINDOW_QUESTION = 'By default, three tokens are valid at any one time.  This accounts for\n'
  + 'generated-but-not-used tokens and failed login attempts. In order to\n'
  + 'decrease the likelihood of synchronization problems, this window can be\n'
  + 'increased from its default size of 3 to 17. Do you want to do so?';
const RATE_QUESTION = "If the computer that you are logging into isn't hardened against brute-force\n"
  + 'login attempts, you can enable rate-limiting for the authentication module.\n'
  + 'By default, this limits attackers to no more than 3 login attempts every 30s.\n'
  + 'Do you want to enable rate-limiting?';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false }, { name: 'counter-based', letter: 'c', takesArgument: false },
  { name: 'no-confirm', letter: 'C', takesArgument: false }, { name: 'time-based', letter: 't', takesArgument: false },
  { name: 'disallow-reuse', letter: 'd', takesArgument: false }, { name: 'allow-reuse', letter: 'D', takesArgument: false },
  { name: 'force', letter: 'f', takesArgument: false }, { name: 'label', letter: 'l', takesArgument: true },
  { name: 'issuer', letter: 'i', takesArgument: true }, { name: 'quiet', letter: 'q', takesArgument: false },
  { name: 'qr-mode', letter: 'Q', takesArgument: true }, { name: 'rate-limit', letter: 'r', takesArgument: true },
  { name: 'rate-time', letter: 'R', takesArgument: true }, { name: 'no-rate-limit', letter: 'u', takesArgument: false },
  { name: 'secret', letter: 's', takesArgument: true }, { name: 'step-size', letter: 'S', takesArgument: true },
  { name: 'window-size', letter: 'w', takesArgument: true }, { name: 'minimal-window', letter: 'W', takesArgument: false },
  { name: 'emergency-codes', letter: 'e', takesArgument: true },
];

export interface EnrolmentHost {
  readonly user: string;
  readonly home: string | null;
  readonly hostname: string;
  readonly onTerminal: boolean;
  readonly random: RandomSource;
  nowMs(): number;
  writeSecret(path: string, content: string): string | null;
}

export interface EnrolmentScreen {
  readonly text: string;
  readonly diagnostic: string;
}

class Refusal {
  constructor(readonly message: string, readonly usage = false) {}
}

interface Options {
  mode: 'ask' | 'totp' | 'hotp';
  reuse: 'ask' | 'disallow' | 'allow';
  confirm: boolean;
  force: boolean;
  quiet: boolean;
  help: boolean;
  qr: 'unset' | 'none' | 'ansi' | 'utf8';
  label: string | null;
  issuer: string | null;
  secret: string | null;
  attempts: number | null;
  interval: number | null;
  rateDecided: boolean;
  step: number | null;
  window: number | null;
  emergency: number;
}

const refuse = (message: string): never => { throw new Refusal(message); };

function ranged(letter: string, text: string, minimum: number, maximum: number): number {
  const value = /^\s*[+-]?\d+$/.test(text) ? Number(text) : NaN;
  if (!(value >= minimum && value <= maximum)) refuse(`-${letter} requires an argument in the range ${minimum}..${maximum}`);
  return value;
}

function parseOptions(args: readonly string[]): Options {
  const options: Options = {
    mode: 'ask', reuse: 'ask', confirm: true, force: false, quiet: false, help: false, qr: 'unset', label: null, issuer: null, secret: null,
    attempts: null, interval: null, rateDecided: false, step: null, window: null, emergency: DEFAULT_SCRATCH_CODES,
  };
  const seen = new Set<string>();
  const once = (letter: string, shown = `-${letter}`): void => {
    if (seen.has(letter)) refuse(`Duplicate ${shown} option detected`);
    seen.add(letter);
  };
  for (const item of shortOptions(args, '+hcCtdDfl:i:qQ:r:R:us:S:w:We:', LONG_OPTIONS)) {
    if (item.kind === 'operand') throw new Refusal('Failed to parse command line', true);
    if (item.kind !== 'option') throw new Refusal(`${getoptDiagnostic('google-authenticator', item)}\nFailed to parse command line`, true);
    const argument = item.argument ?? '';
    switch (item.letter) {
      case 'h': options.help = true; return options;
      case 'C': options.confirm = false; break;
      case 'c': case 't':
        if (options.mode !== 'ask') refuse('Duplicate -c and/or -t option detected');
        if (item.letter === 'c' && options.reuse !== 'ask') refuse('Reuse of tokens is not a meaningful parameter in counter-based mode');
        options.mode = item.letter === 'c' ? 'hotp' : 'totp';
        break;
      case 'd': case 'D':
        if (options.reuse !== 'ask') refuse('Duplicate -d and/or -D option detected');
        if (options.mode === 'hotp') refuse('Reuse of tokens is not a meaningful parameter in counter-based mode');
        options.reuse = item.letter === 'd' ? 'disallow' : 'allow';
        break;
      case 'f': once('f'); options.force = true; break;
      case 'l': once('l'); options.label = argument; break;
      case 'i': once('i'); options.issuer = argument; break;
      case 'q': once('q'); options.quiet = true; break;
      case 'Q': {
        once('Q');
        const mode = argument.toLowerCase();
        if (mode !== 'none' && mode !== 'ansi' && mode !== 'utf8') return refuse(`Invalid qr-mode "${argument}"`);
        options.qr = mode;
        break;
      }
      case 'r': case 'R':
        once(item.letter);
        if (seen.has('u')) refuse(`-u is mutually exclusive with -${item.letter}`);
        if (item.letter === 'r') options.attempts = ranged('r', argument, 1, 10); else options.interval = ranged('R', argument, 15, 600);
        break;
      case 'u':
        if (options.attempts !== null || options.interval !== null) refuse('-u is mutually exclusive with -r/-R');
        once('u');
        options.rateDecided = true;
        break;
      case 's':
        once('s');
        if (argument === '') refuse('-s must be followed by a filename');
        options.secret = argument;
        break;
      case 'S': once('S'); options.step = ranged('S', argument, 1, 60); break;
      case 'w': once('w', '-w/-W'); options.window = ranged('w', argument, 1, 21); break;
      case 'W': once('w', '-w/-W'); options.window = 0; break;
      case 'e': once('e'); options.emergency = ranged('e', argument, 0, MAX_SCRATCH_CODES); break;
    }
  }
  if (options.reuse !== 'ask' && options.mode !== 'totp') refuse('Must select time-based mode, when using -d or -D');
  if ((options.attempts === null) !== (options.interval === null)) refuse('Must set -r when setting -R, and vice versa');
  return options;
}

const urlEncode = (text: string): string => [...text].map((character) => (/[%&?=]/.test(character) || character <= ' ' || character >= '\x7f'
  ? `%${character.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}` : character)).join('');

export function otpauthUrl(secret: string, label: string, issuer: string, timeBased: boolean): string {
  const url = `otpauth://${timeBased ? 't' : 'h'}otp/${urlEncode(label)}?secret=${secret}`;
  return issuer === '' ? url : `${url}&issuer=${urlEncode(issuer)}`;
}

const RESET = '\x1b[0m';
const BLACK_ON_GREY = '\x1b[30;47;27m';
const WHITE = '\x1b[27m';
const BLACK = '\x1b[7m';

function drawnQrCode(url: string, mode: Options['qr']): string | null {
  const cells = qrCode(url);
  if (cells === null) return null;
  const width = cells.length;
  if (mode === 'utf8') {
    const margin = `${BLACK_ON_GREY}${' '.repeat(width + 4)}${RESET}\n`;
    let drawn = margin;
    for (let row = 0; row < width; row += 2) {
      const line = cells[row].map((top, column) => {
        const bottom = cells[row + 1]?.[column] ?? false;
        return top ? (bottom ? '\u2588' : '\u2580') : (bottom ? '\u2584' : ' ');
      }).join('');
      drawn += `${BLACK_ON_GREY}  ${line}  ${RESET}\n`;
    }
    return drawn + margin;
  }
  const margin = `${BLACK_ON_GREY}${'  '.repeat(width + 4)}${RESET}\n`.repeat(2);
  const lines = cells.map((row) => {
    let line = `${BLACK_ON_GREY}    `;
    let black = false;
    for (const dark of row) {
      if (dark !== black) line += dark ? BLACK : WHITE;
      black = dark;
      line += '  ';
    }
    return `${line}${black ? WHITE : ''}    ${RESET}\n`;
  });
  return margin + lines.join('') + margin;
}

export class GoogleAuthenticatorEnrolment {
  private printed = '';
  private complained = '';
  private waitingFor: string | null = null;
  private status: number | null = null;
  private readonly flow: Generator<string, number, string | null>;

  constructor(args: readonly string[], private readonly host: EnrolmentHost) {
    this.flow = this.enrol(args);
    this.advance(this.flow.next());
  }

  get prompt(): string | null { return this.waitingFor; }

  get exitCode(): number { return this.status ?? 0; }

  answer(text: string | null): void {
    this.waitingFor = null;
    this.advance(this.flow.next(text));
  }

  takeScreen(): EnrolmentScreen {
    const screen = { text: this.printed, diagnostic: this.complained };
    this.printed = '';
    this.complained = '';
    return screen;
  }

  private advance(step: IteratorResult<string, number>): void {
    if (step.done === true) this.status = step.value;
    else this.waitingFor = step.value;
  }

  private *ask(question: string): Generator<string, string, string | null> {
    const answer = yield question;
    if (answer !== null) return answer;
    this.printed += '\n';
    throw new Refusal('');
  }

  private *maybe(question: string): Generator<string, boolean, string | null> {
    this.printed += '\n';
    for (;;) {
      const answer = yield* this.ask(`${question} (y/n) `);
      if (/^[yY]/.test(answer)) return true;
      if (/^[nN]/.test(answer)) return false;
    }
  }

  private *enrol(args: readonly string[]): Generator<string, number, string | null> {
    try {
      return yield* this.enrolWith(parseOptions(args));
    } catch (stop) {
      if (!(stop instanceof Refusal)) throw stop;
      if (stop.usage) this.printed += USAGE;
      if (stop.message !== '') this.complained += `${stop.message}\n`;
      return 1;
    }
  }

  private showEnrolment(secret: string, options: Options, timeBased: boolean): void {
    if (options.qr === 'none') return;
    const url = otpauthUrl(secret, options.label ?? `${this.host.user}@${this.host.hostname}`, options.issuer ?? this.host.hostname, timeBased);
    this.printed += `Warning: pasting the following URL into your browser exposes the OTP secret to Google:\n  ${CHART_URL}${urlEncode(url)}\n`;
    if (!this.host.onTerminal) return;
    this.printed += drawnQrCode(url, options.qr)
      ?? 'Failed to use libqrencode to show QR code visually for scanning.\nConsider typing the OTP secret into your app manually.\n';
  }

  private *confirmCode(secret: Uint8Array, step: number): Generator<string, void, string | null> {
    for (;;) {
      const typed = parseInt(yield* this.ask('Enter code from app (-1 to skip): '), 10) || 0;
      if (typed < 0) { this.printed += 'Code confirmation skipped\n'; return; }
      const correct = hotp(secret, Math.floor(this.host.nowMs() / 1000 / step));
      if (typed === Number(correct)) { this.printed += 'Code confirmed\n'; return; }
      this.printed += `Code incorrect (correct code ${correct}). Try again.\n`;
    }
  }

  private scratchCode(): string {
    for (;;) {
      const value = this.host.random(SCRATCH_CODE_BYTES).reduce((sum, byte) => ((sum << 8) | byte) >>> 0, 0);
      const code = (value & 0x7fffffff) % SCRATCH_CODE_MODULUS;
      if (code >= SCRATCH_CODE_MODULUS / 10) return String(code);
    }
  }

  private *enrolWith(options: Options): Generator<string, number, string | null> {
    if (options.help) { this.printed += USAGE; return 0; }
    const secret = base32Encode(this.host.random(SECRET_BYTES));
    const key = base32Decode(secret);
    const timeBased = options.mode === 'ask' ? yield* this.maybe('Do you want authentication tokens to be time-based') : options.mode === 'totp';
    if (!options.quiet) {
      this.showEnrolment(secret, options, timeBased);
      this.printed += `Your new secret key is: ${secret}\n`;
      if (options.confirm && timeBased) yield* this.confirmCode(key, options.step ?? 30);
      else this.printed += `Your verification code for code 1 is ${hotp(key, 1)}\n`;
      this.printed += 'Your emergency scratch codes are:\n';
    }
    const scratch = Array.from({ length: options.emergency }, () => this.scratchCode());
    if (!options.quiet) this.printed += scratch.map((code) => `  ${code}\n`).join('');
    if (options.secret === null && (this.host.home === null || !this.host.home.startsWith('/'))) return refuse('Cannot determine home directory');
    const path = options.secret ?? `${this.host.home}${DEFAULT_FILE}`;
    if (!options.force && !(yield* this.maybe(`Do you want me to update your "${path}" file?`))) return 0;
    const settings = yield* this.settings(options, timeBased);
    const content = [secret, ...settings.reverse(), timeBased ? 'TOTP_AUTH' : 'HOTP_COUNTER 1'].map((line, index) => (index === 0 ? line : `" ${line}`));
    const refused = this.host.writeSecret(path, [...content, ...scratch].map((line) => `${line}\n`).join(''));
    if (refused === null) return 0;
    this.complained += `Failed to create "${path}" (${refused})`;
    return 1;
  }

  private *settings(options: Options, timeBased: boolean): Generator<string, string[], string | null> {
    const lines: string[] = [];
    if (timeBased) {
      if (options.reuse === 'disallow' || (options.reuse === 'ask' && (yield* this.maybe(REUSE_QUESTION)))) lines.push('DISALLOW_REUSE');
      if (options.step !== null) lines.push(`STEP_SIZE ${options.step}`);
    }
    if (options.window !== null) lines.push(`WINDOW_SIZE ${options.window || (timeBased ? 3 : 1)}`);
    else if (yield* this.maybe(timeBased ? WINDOW_QUESTION : COUNTER_WINDOW_QUESTION)) lines.push('WINDOW_SIZE 17');
    if (options.attempts !== null && options.interval !== null) lines.push(`RATE_LIMIT ${options.attempts} ${options.interval}`);
    else if (!options.rateDecided && (yield* this.maybe(RATE_QUESTION))) lines.push('RATE_LIMIT 3 30');
    return lines;
  }
}
