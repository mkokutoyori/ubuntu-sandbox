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
    this.createHome = init.createHome ?? true;
    this.umask = init.umask ?? '022';
    this.usergroupsEnab = init.usergroupsEnab ?? true;
    this.encryptMethod = init.encryptMethod ?? 'YESCRYPT';
    this.envSupath = init.envSupath ?? 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
    this.envPath = init.envPath ?? 'PATH=/usr/local/bin:/usr/bin:/bin:/usr/local/games:/usr/games';
  }

  /** Stock Debian/Ubuntu policy. */
  static defaults(): LoginDefs {
    return new LoginDefs();
  }

  /** Render the canonical `/etc/login.defs` file content. */
  render(): string {
    return [
      '#',
      '# /etc/login.defs - Configuration control definitions for the login package.',
      '#',
      '',
      `MAIL_DIR        ${this.mailDir}`,
      '',
      `ENV_SUPATH      ${this.envSupath}`,
      `ENV_PATH        ${this.envPath}`,
      '',
      `PASS_MAX_DAYS   ${this.passMaxDays}`,
      `PASS_MIN_DAYS   ${this.passMinDays}`,
      `PASS_WARN_AGE   ${this.passWarnAge}`,
      '',
      `UID_MIN         ${this.uidMin}`,
      `UID_MAX         ${this.uidMax}`,
      `SYS_UID_MIN     ${this.sysUidMin}`,
      `SYS_UID_MAX     ${this.sysUidMax}`,
      '',
      `GID_MIN         ${this.gidMin}`,
      `GID_MAX         ${this.gidMax}`,
      `SYS_GID_MIN     ${this.sysGidMin}`,
      `SYS_GID_MAX     ${this.sysGidMax}`,
      '',
      `CREATE_HOME     ${this.createHome ? 'yes' : 'no'}`,
      `UMASK           ${this.umask}`,
      `USERGROUPS_ENAB ${this.usergroupsEnab ? 'yes' : 'no'}`,
      `ENCRYPT_METHOD  ${this.encryptMethod}`,
      '',
    ].join('\n');
  }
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
