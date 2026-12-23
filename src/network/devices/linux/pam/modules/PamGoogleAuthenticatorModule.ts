import { base32Decode, hotp } from '@/crypto/mac';
import { strerror, type Errno } from '@/network/core/Errno';
import type { LinuxPamHost } from '../PamLinuxHost';
import type { PamConversationFlow, PamHandle, PamPriority } from '../PamHandle';
import type { PamModuleImplementation } from '../PamModule';
import { PamReturn } from '../PamReturnCode';

type Handle = PamHandle<LinuxPamHost>;

const SECRET_FILE = '~/.google_authenticator';
const CODE_PROMPT = 'Verification code: ';
const PASSWORD_AND_CODE_PROMPT = 'Password & verification code: ';
const DEFAULT_PERMISSIONS = 0o600;
const PERMISSION_BITS = 0o3777;
const MAX_FILE_BYTES = 64 * 1024;
const SEARCHED_SKEW_STEPS = 25 * 60;
const SKEW_ENTRIES = 3;
const REMEMBERED_HOSTS = 10;
const CONVERSED_ERRORS: ReadonlySet<Errno> = new Set<Errno>(['EPERM', 'ENOSPC', 'EROFS', 'EIO', 'EDQUOT']);

interface Parameters {
  secretFile: string;
  prompt: string | null;
  fixedUid: number | null;
  passMode: 'prompt' | 'try-first' | 'use-first';
  allowedPermissions: number;
  echo: boolean;
  graceSeconds: number;
  readonly flags: Set<string>;
}

const FLAGS: ReadonlySet<string> = new Set(['no_strict_owner', 'debug', 'forward_pass', 'noskewadj', 'no_increment_hotp', 'nullok', 'allow_readonly']);

const log = (pamh: Handle, priority: PamPriority, message: string): void => pamh.syslogAs(`${pamh.service}(pam_google_authenticator)`, priority, message);

function parseUser(pamh: Handle, name: string): number | null {
  if (/^\d+$/.test(name)) return Number(name);
  const account = pamh.host.accounts.findUser(name);
  if (account === null) log(pamh, 'err', `Failed to look up user "${name}"`);
  return account?.uid ?? null;
}

function parseParameters(pamh: Handle, args: readonly string[]): Parameters | null {
  const parameters: Parameters = {
    secretFile: SECRET_FILE, prompt: null, fixedUid: null, passMode: 'prompt', allowedPermissions: DEFAULT_PERMISSIONS, echo: false,
    graceSeconds: 0, flags: new Set(),
  };
  for (const argument of args) {
    const equals = argument.indexOf('=');
    const name = equals < 0 ? argument : argument.slice(0, equals);
    const value = equals < 0 ? '' : argument.slice(equals + 1);
    if (equals >= 0 && name === 'secret') parameters.secretFile = value;
    else if (equals >= 0 && name === 'authtok_prompt') parameters.prompt = value;
    else if (equals >= 0 && name === 'user') {
      parameters.fixedUid = parseUser(pamh, value);
      if (parameters.fixedUid === null) return null;
    } else if (equals >= 0 && name === 'allowed_perm') {
      if (!/^[0-7]+$/.test(value) || parseInt(value, 8) === 0) {
        log(pamh, 'err', `Invalid permissions in setting "${argument}". allowed_perm setting must be a positive octal integer.`);
        return null;
      }
      parameters.allowedPermissions = parseInt(value, 8);
    } else if (equals >= 0 && name === 'grace_period') {
      if (!/^\d+$/.test(value)) {
        log(pamh, 'err', `Invalid value in setting "${argument}".grace_period must be a positive number of seconds.`);
        return null;
      }
      parameters.graceSeconds = Number(value);
    } else if (argument === 'try_first_pass') parameters.passMode = 'try-first';
    else if (argument === 'use_first_pass') parameters.passMode = 'use-first';
    else if (argument === 'echo-verification-code' || argument === 'echo_verification_code') parameters.echo = true;
    else if (FLAGS.has(argument)) parameters.flags.add(argument);
    else {
      log(pamh, 'err', `Unrecognized option "${argument}"`);
      return null;
    }
  }
  return parameters;
}

class SecretFile {
  private lines: string[];
  changed = false;

  constructor(readonly path: string, content: string, readonly inode: number) {
    this.lines = content.split('\n').filter((line) => line !== '');
  }

  get text(): string { return this.lines.map((line) => `${line}\n`).join(''); }

  get secret(): Uint8Array | null {
    try {
      const decoded = base32Decode(this.lines[0] ?? '');
      return decoded.length === 0 ? null : decoded;
    } catch {
      return null;
    }
  }

  private indexOf(key: string): number {
    return this.lines.findIndex((line) => line === `" ${key}` || line.startsWith(`" ${key} `) || line.startsWith(`" ${key}\t`));
  }

  has(key: string): boolean { return this.indexOf(key) >= 0; }

  value(key: string): string | null {
    const index = this.indexOf(key);
    return index < 0 ? null : this.lines[index].slice(key.length + 2).trim();
  }

  set(key: string, value: string): void {
    const line = `" ${key} ${value}`;
    const index = this.indexOf(key);
    if (index < 0) this.lines.splice(1, 0, line); else this.lines[index] = line;
    this.changed = true;
  }

  spendScratchCode(code: number): boolean {
    const index = this.lines.findIndex((line, position) => position > 0 && /^[1-9]\d{7}$/.test(line) && Number(line) === code);
    if (index < 0) return false;
    this.lines.splice(index, 1);
    this.changed = true;
    return true;
  }
}

type Verdict = 'accepted' | 'refused' | 'unknown';

class Verification {
  private readonly nowSeconds: number;

  constructor(private readonly pamh: Handle, private readonly parameters: Parameters, private readonly file: SecretFile) {
    this.nowSeconds = Math.floor(pamh.host.now() / 1000);
  }

  private error(message: string): void { log(this.pamh, 'err', message); }

  private numberOption(key: string, fallback: number, maximum: number): number | null {
    const text = this.file.value(key);
    if (text === null) return fallback;
    const value = /^\d+(\s|$)/.test(text) ? parseInt(text, 10) : 0;
    if (value >= 1 && value <= maximum) return value;
    this.error(`Invalid ${key} option in "${this.file.path}"`);
    return null;
  }

  withinRate(): boolean {
    const text = this.file.value('RATE_LIMIT');
    if (text === null) return true;
    const numbers = text.split(/\s+/);
    const [attempts, interval, ...past] = numbers.map(Number);
    if (!(attempts >= 1 && attempts <= 100 && interval >= 1 && interval <= 3600)) {
      this.error(`Invalid RATE_LIMIT option. Check "${this.file.path}".`);
      return false;
    }
    if (past.some((stamp) => !Number.isInteger(stamp))) {
      this.error(`Invalid list of timestamps in RATE_LIMIT. Check "${this.file.path}".`);
      return false;
    }
    const recent = [...past, this.nowSeconds].filter((stamp) => stamp >= this.nowSeconds - interval && stamp <= this.nowSeconds).sort((a, b) => a - b);
    this.file.set('RATE_LIMIT', [attempts, interval, ...recent.slice(-attempts)].join(' '));
    if (recent.length <= attempts) return true;
    this.error(`Too many concurrent login attempts ("${this.file.path}"). Please try again.`);
    return false;
  }

  withinGrace(): boolean {
    const host = this.pamh.rhost;
    if (host === null || this.parameters.graceSeconds === 0) return false;
    for (let index = 0; index < REMEMBERED_HOSTS; index++) {
      const [name, when] = (this.file.value(`LAST${index}`) ?? '').split(' ');
      if (name === host) return Number(when) + this.parameters.graceSeconds > this.nowSeconds;
    }
    return false;
  }

  rememberHost(): void {
    const host = this.pamh.rhost;
    if (host === null || this.parameters.graceSeconds === 0) return;
    const entries = Array.from({ length: REMEMBERED_HOSTS }, (_, index) => {
      const [name, when] = (this.file.value(`LAST${index}`) ?? '').split(' ');
      return { index, name, when: Number(when ?? 0) || 0 };
    });
    const place = entries.find((entry) => entry.name === host) ?? [...entries].sort((a, b) => a.when - b.when)[0];
    this.file.set(`LAST${place.index}`, `${host} ${this.nowSeconds}`);
  }

  private code(secret: Uint8Array, counter: number): number { return Number(hotp(secret, counter)); }

  private refusesReuse(step: number, used: number, window: number): boolean {
    const text = this.file.value('DISALLOW_REUSE');
    if (text === null) return false;
    const spent = text.split(/\s+/).filter((word) => word !== '').map(Number);
    if (spent.includes(used)) {
      this.error(`Trying to reuse a previously used time-based code. ("${this.file.path}")Retry again in ${step} seconds. `
        + 'Warning! This might mean, you are currently subject to a man-in-the-middle attack.');
      return true;
    }
    this.file.set('DISALLOW_REUSE', [...spent.filter((stamp) => Math.abs(stamp - used) < window), used].join(' '));
    return false;
  }

  private learnSkew(skew: number, now: number): Verdict {
    const entries = [...(this.file.value('RESETTING_TIME_SKEW') ?? '').matchAll(/(\d+)([+-]\d+)/g)]
      .map(([, at, off]) => ({ at: Number(at), skew: Number(off) })).slice(-SKEW_ENTRIES);
    const last = entries[entries.length - 1];
    if (last !== undefined && now + skew === last.at + last.skew) return 'refused';
    const seen = [...entries, { at: now, skew }].slice(-SKEW_ENTRIES);
    const steady = seen.length === SKEW_ENTRIES && seen.every((entry, index) => index === 0
      || (entry.at > seen[index - 1].at && entry.at <= seen[index - 1].at + 2 && Math.abs(seen[index - 1].skew - skew) <= 1));
    if (steady) this.file.set('TIME_SKEW', String(Math.trunc(seen.reduce((sum, entry) => sum + entry.skew, 0) / SKEW_ENTRIES)));
    this.file.set('RESETTING_TIME_SKEW', steady ? '' : seen.map((entry) => `${entry.at}${entry.skew < 0 ? '' : '+'}${entry.skew}`).join(' '));
    return steady ? 'accepted' : 'refused';
  }

  timeBased(secret: Uint8Array, code: number): Verdict {
    if (!this.file.has('TOTP_AUTH') || code < 0 || code >= 1_000_000) return 'unknown';
    const step = this.numberOption('STEP_SIZE', 30, 60);
    if (step === null) return 'refused';
    const now = Math.floor(this.nowSeconds / step);
    const skew = parseInt(this.file.value('TIME_SKEW') ?? '0', 10) || 0;
    const window = this.numberOption('WINDOW_SIZE', 3, 100);
    if (window === null) return 'refused';
    for (let offset = -Math.floor((window - 1) / 2); offset <= Math.floor(window / 2); offset++) {
      const at = now + skew + offset;
      if (this.code(secret, at) === code) return this.refusesReuse(step, at, window) ? 'refused' : 'accepted';
    }
    if (this.parameters.flags.has('noskewadj')) return 'unknown';
    for (let distance = 0; distance < SEARCHED_SKEW_STEPS; distance++) {
      if (this.code(secret, now - distance) === code) return this.learnSkew(-distance, now);
      if (this.code(secret, now + distance) === code) return this.learnSkew(distance, now);
    }
    return 'unknown';
  }

  counterBased(secret: Uint8Array, code: number): Verdict {
    const counter = parseInt(this.file.value('HOTP_COUNTER') ?? '0', 10);
    if (counter < 1 || code < 0 || code >= 1_000_000) return 'unknown';
    const window = this.numberOption('WINDOW_SIZE', 3, 100);
    if (window === null) return 'refused';
    for (let ahead = 0; ahead < window; ahead++) {
      if (this.code(secret, counter + ahead) !== code) continue;
      this.file.set('HOTP_COUNTER', String(counter + ahead + 1));
      return 'accepted';
    }
    if (!this.parameters.flags.has('no_increment_hotp')) this.file.set('HOTP_COUNTER', String(counter + 1));
    return 'unknown';
  }

  accepts(secret: Uint8Array, code: number): Verdict {
    if (this.file.spendScratchCode(code)) return 'accepted';
    return (parseInt(this.file.value('HOTP_COUNTER') ?? '0', 10) > 0) ? this.counterBased(secret, code) : this.timeBased(secret, code);
  }
}

interface Owner {
  readonly uid: number;
  readonly gid: number;
}

function secretPathOf(pamh: Handle, parameters: Parameters, user: string): string | null {
  const account = pamh.host.accounts.findUser(user);
  if (parameters.fixedUid === null && account === null) {
    log(pamh, 'err', `user("${user}") not found`);
    return null;
  }
  const needsHome = /(^|\/)~|\$\{HOME\}/.test(parameters.secretFile);
  if (needsHome && parameters.fixedUid !== null) {
    log(pamh, 'err', "Home dir in 'secret' not implemented when 'user' set");
    return null;
  }
  const home = account?.home ?? '';
  return parameters.secretFile.replace(/(^|\/)~/, (_, lead: string) => `${lead}${home}`).replaceAll('${HOME}', home).replaceAll('${USER}', user);
}

function openSecretFile(pamh: Handle, parameters: Parameters, path: string, user: string, owner: Owner): SecretFile | 'absent' | null {
  const refuse = (message: string): null => { log(pamh, 'err', message); return null; };
  const read = pamh.host.files.readAs(path, owner);
  const stat = pamh.host.files.stat(path);
  if ('errno' in read || stat === null) {
    if (parameters.flags.has('nullok') && 'errno' in read && read.errno === 'ENOENT') return 'absent';
    return refuse(`Failed to read "${path}" for "${user}"`);
  }
  if (!stat.regular) return refuse(`Secret file "${path}" is not a regular file`);
  const permissions = stat.mode & PERMISSION_BITS;
  const octal = (mode: number): string => mode.toString(8).padStart(4, '0');
  if ((permissions & ~parameters.allowedPermissions) !== 0) {
    return refuse(`Secret file "${path}" permissions (${octal(permissions)}) are more permissive than ${octal(parameters.allowedPermissions)}`);
  }
  if (!parameters.flags.has('no_strict_owner') && stat.uid !== owner.uid) {
    return refuse(`Secret file "${path}" must be owned by "${parameters.fixedUid === null ? user : `user id ${parameters.fixedUid}`}"`);
  }
  if (stat.size < 1 || stat.size > MAX_FILE_BYTES) return refuse(`Invalid file size for "${path}"`);
  return new SecretFile(path, read.content, stat.inode);
}

function* passwordFor(pamh: Handle, parameters: Parameters, round: 'first' | 'asked'): PamConversationFlow<string | null> {
  if (round === 'first') return parameters.passMode === 'prompt' ? null : pamh.authtok;
  if (parameters.passMode === 'use-first') return null;
  const prompt = parameters.prompt ?? (parameters.flags.has('forward_pass') ? PASSWORD_AND_CODE_PROMPT : CODE_PROMPT);
  const answer = yield* pamh.prompt(parameters.echo ? 'prompt-echo-on' : 'prompt-echo-off', prompt);
  if (answer === null || answer === '') log(pamh, 'err', 'Did not receive verification code from user');
  return answer;
}

function codeIn(password: string, digits: 6 | 8): { readonly code: number; readonly rest: string } | null {
  const tail = password.slice(-digits);
  if (password.length < digits || !/^\d+$/.test(tail) || (digits === 8 && tail.startsWith('0'))) return null;
  return { code: Number(tail), rest: password.slice(0, -digits) };
}

function* authenticate(pamh: Handle, _flags: number, args: readonly string[]): PamConversationFlow<number> {
  const parameters = parseParameters(pamh, args);
  if (parameters === null) return PamReturn.AUTH_ERR;
  const { value: user } = yield* pamh.getUser();
  if (user === null) return PamReturn.AUTH_ERR;
  const account = pamh.host.accounts.findUser(user);
  const uid = parameters.fixedUid ?? account?.uid ?? null;
  const owner = { uid: uid ?? pamh.host.accounts.findUser('nobody')?.uid ?? 65534, gid: account?.gid ?? 65534 };
  const path = secretPathOf(pamh, parameters, user);
  const opened = path === null ? null : openSecretFile(pamh, parameters, path, user, owner);
  if (opened === 'absent') return PamReturn.IGNORE;
  const verification = opened === null ? null : new Verification(pamh, parameters, opened);
  const inTime = verification?.withinRate() ?? true;
  const secret = inTime ? opened?.secret ?? null : null;
  if (opened !== null && inTime && secret === null) log(pamh, 'err', `Could not find a valid BASE32 encoded secret in "${opened.path}"`);
  if (verification?.withinGrace() === true) {
    log(pamh, 'info', `within grace period: "${user}"`);
    return PamReturn.SUCCESS;
  }

  let result: number = PamReturn.AUTH_ERR;
  if (inTime) {
    if (secret === null) log(pamh, 'warning', `No secret configured for user ${user}, asking for code anyway.`);
    let remainder = '';
    rounds: for (const round of ['first', 'asked'] as const) {
      const typed = yield* passwordFor(pamh, parameters, round);
      if (typed === null) continue;
      for (const digits of [6, 8] as const) {
        const found = codeIn(typed, digits);
        if (found === null || (round === 'asked' && !parameters.flags.has('forward_pass') && found.rest !== '')) continue;
        if (secret === null || verification === null) continue;
        const verdict = verification.accepts(secret, found.code);
        if (verdict === 'unknown') continue;
        remainder = found.rest;
        result = verdict === 'accepted' ? PamReturn.SUCCESS : PamReturn.AUTH_ERR;
        break rounds;
      }
    }
    if (result === PamReturn.SUCCESS) {
      if (parameters.flags.has('forward_pass')) pamh.authtok = remainder;
      log(pamh, 'info', `Accepted google_authenticator for ${user}`);
      verification?.rememberHost();
    } else {
      log(pamh, 'err', `Invalid verification code for ${user}`);
    }
  }

  if (opened !== null && opened.changed) {
    const refused = pamh.host.files.replaceAs(opened.path, opened.text, owner);
    if (refused !== null) {
      log(pamh, 'err', `Failed to update secret file "${opened.path}": ${strerror(refused)}`);
      if (CONVERSED_ERRORS.has(refused)) yield* pamh.notify('error', `Error "${strerror(refused)}" while writing config`);
      if (!parameters.flags.has('allow_readonly')) result = PamReturn.AUTH_ERR;
    }
  }
  return result;
}

export const PAM_GOOGLE_AUTHENTICATOR_FILE = '/lib/x86_64-linux-gnu/security/pam_google_authenticator.so';

export const pamGoogleAuthenticatorModule: PamModuleImplementation<LinuxPamHost> = {
  packagedFile: PAM_GOOGLE_AUTHENTICATOR_FILE,
  authenticate,
  setcred: () => PamReturn.SUCCESS,
};
