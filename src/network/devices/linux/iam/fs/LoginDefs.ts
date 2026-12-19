/**
 * LoginDefs — model of `/etc/login.defs`, the system-wide shadow-suite policy.
 *
 * This file is the single source of truth a real host consults when `useradd`,
 * `usermod`, `passwd` and friends need a default: the UID/GID allocation
 * ranges, password-aging policy, the mail directory, whether a user-private
 * group is created (`USERGROUPS_ENAB`), and so on.
 *
 * Modelled as a class — not a bag of constants — because the simulator reads
 * it back: `LinuxUserManager` seeds its UID/GID counters from `uidMin` /
 * `sysUidMin`, so editing the policy genuinely changes allocation behaviour,
 * exactly as on real equipment.
 */

import { UBUNTU_LOGIN_DEFS } from './UbuntuAccountFiles';

export interface LoginDefsInit {
  mailDir?: string;
  passMaxDays?: number;
  passMinDays?: number;
  passWarnAge?: number;
  uidMin?: number;
  uidMax?: number;
  sysUidMin?: number;
  sysUidMax?: number;
  gidMin?: number;
  gidMax?: number;
  sysGidMin?: number;
  sysGidMax?: number;
  createHome?: boolean;
  umask?: string;
  homeMode?: string;
  usergroupsEnab?: boolean;
  encryptMethod?: string;
  envSupath?: string;
  envPath?: string;
}

export class LoginDefs {
  /** Mailbox spool directory (`MAIL_DIR`). */
  mailDir: string;
  /** Password aging policy (`PASS_MAX_DAYS` / `PASS_MIN_DAYS` / `PASS_WARN_AGE`). */
  passMaxDays: number;
  passMinDays: number;
  passWarnAge: number;
  /** Regular-account UID window (`UID_MIN` / `UID_MAX`). */
  uidMin: number;
  uidMax: number;
  /** System-account UID window (`SYS_UID_MIN` / `SYS_UID_MAX`). */
  sysUidMin: number;
  sysUidMax: number;
  /** Regular-group GID window. */
  gidMin: number;
  gidMax: number;
  /** System-group GID window. */
  sysGidMin: number;
  sysGidMax: number;
  /** `CREATE_HOME` — create the home directory by default. */
  createHome: boolean;
  /** Default `UMASK` for newly created home directories. */
  umask: string;
  homeMode: string;
  /** `USERGROUPS_ENAB` — give each user a private group of the same name. */
  usergroupsEnab: boolean;
  /** `ENCRYPT_METHOD` — the shadow hashing scheme. */
  encryptMethod: string;
  envSupath: string;
  envPath: string;

  constructor(init: LoginDefsInit = {}) {
    this.mailDir = init.mailDir ?? '/var/mail';
    this.passMaxDays = init.passMaxDays ?? 99999;
    this.passMinDays = init.passMinDays ?? 0;
    this.passWarnAge = init.passWarnAge ?? 7;
    this.uidMin = init.uidMin ?? 1000;
    this.uidMax = init.uidMax ?? 60000;
    this.sysUidMin = init.sysUidMin ?? 100;
    this.sysUidMax = init.sysUidMax ?? 999;
    this.gidMin = init.gidMin ?? 1000;
    this.gidMax = init.gidMax ?? 60000;
    this.sysGidMin = init.sysGidMin ?? 100;
    this.sysGidMax = init.sysGidMax ?? 999;
    this.createHome = init.createHome ?? false;
    this.umask = init.umask ?? '022';
    this.homeMode = init.homeMode ?? '0750';
    this.usergroupsEnab = init.usergroupsEnab ?? true;
    this.encryptMethod = init.encryptMethod ?? 'SHA512';
    this.envSupath = init.envSupath ?? 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
    this.envPath = init.envPath ?? 'PATH=/usr/local/bin:/usr/bin:/bin:/usr/local/games:/usr/games';
  }

  /** Stock Debian/Ubuntu policy. */
  static defaults(): LoginDefs {
    return new LoginDefs();
  }

  render(): string {
    return this.applyTo(UBUNTU_LOGIN_DEFS);
  }

  applyAgingTo(text: string): string {
    return this.applySettings(text, [
      ['PASS_MAX_DAYS', String(this.passMaxDays), null],
      ['PASS_MIN_DAYS', String(this.passMinDays), null],
      ['PASS_WARN_AGE', String(this.passWarnAge), null],
    ]);
  }

  applyTo(text: string): string {
    const settings: ReadonlyArray<readonly [string, string, string | null]> = [
      ['MAIL_DIR', this.mailDir, null],
      ['ENV_SUPATH', this.envSupath, null],
      ['ENV_PATH', this.envPath, null],
      ['UMASK', this.umask, null],
      ['HOME_MODE', this.homeMode, null],
      ['PASS_MAX_DAYS', String(this.passMaxDays), null],
      ['PASS_MIN_DAYS', String(this.passMinDays), null],
      ['PASS_WARN_AGE', String(this.passWarnAge), null],
      ['UID_MIN', String(this.uidMin), null],
      ['UID_MAX', String(this.uidMax), null],
      ['SYS_UID_MIN', String(this.sysUidMin), '100'],
      ['SYS_UID_MAX', String(this.sysUidMax), '999'],
      ['GID_MIN', String(this.gidMin), null],
      ['GID_MAX', String(this.gidMax), null],
      ['SYS_GID_MIN', String(this.sysGidMin), '100'],
      ['SYS_GID_MAX', String(this.sysGidMax), '999'],
      ['USERGROUPS_ENAB', this.usergroupsEnab ? 'yes' : 'no', null],
      ['ENCRYPT_METHOD', this.encryptMethod, null],
      ['CREATE_HOME', this.createHome ? 'yes' : 'no', 'no'],
    ];
    return this.applySettings(text, settings);
  }

  private applySettings(text: string, settings: ReadonlyArray<readonly [string, string, string | null]>): string {
    let result = text;
    for (const [key, value, compiledDefault] of settings) {
      const current = loginDefsValue(result, key) ?? compiledDefault;
      if (current !== value) result = withLoginDefsValue(result, key, value);
    }
    return result;
  }
}

export function withLoginDefsValue(text: string, key: string, value: string): string {
  const lines = text.split('\n');
  const set = new RegExp(`^(\\s*${key})(\\s+)\\S.*$`);
  const commented = new RegExp(`^#(${key})(\\s+)\\S.*$`);
  let index = lines.findIndex((line) => set.test(line));
  if (index >= 0) {
    lines[index] = lines[index].replace(set, `$1$2${value}`);
    return lines.join('\n');
  }
  index = lines.findIndex((line) => commented.test(line));
  if (index >= 0) {
    lines[index] = lines[index].replace(commented, `$1$2${value}`);
    return lines.join('\n');
  }
  const body = text.endsWith('\n') ? text : `${text}\n`;
  return `${body}${key}\t\t${value}\n`;
}

export function loginDefsValue(text: string | null, name: string): string | null {
  if (text === null) return null;
  let found: string | null = null;
  for (const raw of text.split('\n')) {
    if (raw.startsWith('#') || raw === '') continue;
    const line = raw.includes('#') ? raw.slice(0, raw.indexOf('#')) : raw;
    const named = /^\s*([^\s=]+)(?:[\s=](.*))?$/.exec(line);
    if (named === null || named[1].toLowerCase() !== name.toLowerCase()) continue;
    found = (named[2] ?? '').replace(/^[\s="]*/, '').replace(/[\s"]+$/, '');
  }
  return found;
}

export function loginDefsEnvironment(text: string | null, variable: string, key: string, fallback: string | null): string | null {
  const configured = loginDefsValue(text, key) ?? fallback;
  if (configured === null) return null;
  const equals = configured.indexOf('=');
  if (equals < 0 || !configured.startsWith(variable) || equals + 1 === configured.length) return configured;
  const value = configured.slice(equals + 1).replace(/^"/, '');
  return value === '' ? fallback : value;
}
