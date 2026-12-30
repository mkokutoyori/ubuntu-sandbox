/**
 * User and group management for Linux simulation.
 *
 * Owns the in-VM IAM state — accounts (`LinuxUserAccount`) and groups
 * (`LinuxGroup`) — and projects it onto `/etc/passwd`, `/etc/shadow` and
 * `/etc/group`.
 *
 * Reactive layer: once a device calls `attachBus()`, every mutation
 * (`useradd`, `usermod`, `passwd`, `groupadd`, …) also publishes a
 * deviceId-scoped domain event on the central `EventBus`. The legacy
 * return-string API is unchanged, so existing callers keep working while
 * new consumers (audit panels, toasts, supervisors) subscribe to the bus.
 */

import type { Errno } from '@/network/core/Errno';
import { simulationNowMs } from '../../core/SystemClock';
import { VirtualFileSystem } from './VirtualFileSystem';
import { uptimeHeader } from './system/SystemInfo';
import type { IEventBus } from '@/events/EventBus';
import { GecosInfo } from './iam/GecosInfo';
import {
  LinuxUserAccount,
  daysSinceEpoch as daysSinceEpochOf,
  type UserEntry,
} from './iam/LinuxUserAccount';
import { LinuxGroup, type GroupEntry } from './iam/LinuxGroup';
import type { LinuxIamDomainEvent } from './iam/events';
import { LoginDefs } from './iam/fs/LoginDefs';
import { IamFilesystem } from './iam/fs/IamFilesystem';
import { IAM_PATHS } from './iam/fs/IamPaths';
import { BASE_GROUP_MASTER, BASE_PASSWD_MASTER } from './iam/fs/UbuntuAccountFiles';
import { SERVER_ACCOUNT_SEED } from './iam/fs/SystemAccounts';
import { parseAccountDatabase } from './iam/fs/AccountDatabaseParser';
import { hashPassword, verifyCrypt, type HashChoice } from '@/crypto/passwords';
import { shippedPasswordHash } from './iam/ShippedPasswordHashes';
import {
  parseNsswitchConf, sourcesFor, DEFAULT_NSSWITCH_CONF,
} from './nss/NssConfig';
import type { NssSourceSpec, NssResult } from './nss/types';
import { startNssWalk, type NssMerge } from './nss/chainWalk';
import { SYNTH_PASSWD, SYNTH_GROUP } from './nss/SystemdNssSource';
import { PasswordPolicy } from './iam/policy/PasswordPolicy';
import type { PasswordQualityPolicyInit } from './iam/policy/PasswordQualityPolicy';
import type { PasswordAgingPolicyInit } from './iam/policy/PasswordAgingPolicy';
import { PASSWORD_NEVER_EXPIRES } from './iam/policy/PasswordAgingPolicy';
import { createMailbox } from '@/network/smtp/localDelivery';
import type { PamVerdict, ShadowToolHost, ShadowToolResult } from './shadow/AccountSession';
import { runChage } from './shadow/Chage';
import { runGpasswd } from './shadow/Gpasswd';
import { runGroupadd, runGroupdel, runGroupmod } from './shadow/GroupTools';
import { runPasswd } from './shadow/Passwd';
import { runUseradd } from './shadow/Useradd';
import { runUserdel } from './shadow/Userdel';
import { runUsermod } from './shadow/Usermod';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

// Re-export the structural contracts so existing importers keep working.
export type { UserEntry } from './iam/LinuxUserAccount';
export type { GroupEntry } from './iam/LinuxGroup';

/**
 * Options accepted by {@link LinuxUserManager.useradd}.
 *
 * The original six fields (`m s G d g c`) are preserved verbatim for
 * backward compatibility; the remainder expose the real `useradd` surface
 * (uid override, system accounts, pre-hashed password, account aging).
 */
export interface UseraddOptions {
  /** `-m` create the home directory. */
  m?: boolean;
  /** `-M` never create the home directory (wins over `-m`). */
  M?: boolean;
  /** `-s` login shell. */
  s?: string;
  /** `-G` supplementary groups, comma-separated. */
  G?: string;
  /** `-d` home directory path. */
  d?: string;
  /** `-g` primary group, by name or numeric id. */
  g?: string;
  /** `-c` GECOS comment. */
  c?: string;
  /** `-u` explicit UID. */
  u?: number;
  /** `-o` allow a non-unique UID. */
  o?: boolean;
  /** `-r` create a system account. */
  r?: boolean;
  /** `-N` do not create a user-private group. */
  N?: boolean;
  /** `-p` pre-hashed password. */
  p?: string;
  /** `-e` account expiry date, days since epoch. */
  e?: number;
  /** `-f` password inactivity grace, in days. */
  f?: number;
}

export interface ShadowToolEnvironment {
  callingPid(): number;
  workingDirectory(): string;
  processOf(uid: number): number | null;
  openLog(): (program: string, priority: 'info' | 'warning' | 'err', message: string) => void;
  moveLastLogin(from: number, to: number): void;
  resetLastLogin(uid: number): void;
  runCommand(path: string, args: readonly string[]): void;
  authenticate(service: string, user: string, ask: (prompt: string) => string | null): PamVerdict;
  changePasswordThroughPam(service: string, name: string, password: string): PamVerdict;
}

export interface ShadowToolCaller { readonly uid: number; readonly gid: number; readonly name: string; readonly tty: string | null }

const ADMITTED: PamVerdict = { messages: [], failure: null };
const UNATTENDED: ShadowToolEnvironment = {
  callingPid: () => 1, workingDirectory: () => '/', processOf: () => null, openLog: () => () => {}, moveLastLogin: () => {}, resetLastLogin: () => {}, runCommand: () => {},
  authenticate: () => ADMITTED, changePasswordThroughPam: () => ADMITTED,
};
const ROOT_CALLER: ShadowToolCaller = { uid: 0, gid: 0, name: 'root', tty: null };

const ROOT_FACTORY_SALT = 'Ub2204Sandbox001';

const ACCOUNT_FILES = [IAM_PATHS.passwd, IAM_PATHS.shadow, IAM_PATHS.group, IAM_PATHS.gshadow, IAM_PATHS.nsswitchConf] as const;

export class LinuxUserManager {
  private nowMs: () => number = simulationNowMs;

  setClock(now: () => number): void { this.nowMs = now; }

  private users: Map<string, LinuxUserAccount> = new Map();
  private groups: Map<string, LinuxGroup> = new Map();
  /** Plaintext password store for simulation (username → password) */
  currentUser = 'root';
  currentUid = 0;
  currentGid = 0;

  /** Reactive sink — null until the owning device attaches its bus. */
  private bus: IEventBus | null = null;
  private deviceId = '';

  /** System-wide policy (`/etc/login.defs`) — drives UID/GID allocation. */
  private readonly loginDefs: LoginDefs;
  /** Keeps the on-disk account database, config and spools coherent. */
  private readonly iamFs: IamFilesystem;
  /**
   * The host's complete password posture — strength rules, aging defaults
   * and account-lockout rules. Drives `passwd` quality checks, the aging
   * fields stamped onto new accounts, and the faillock tally.
   */
  private readonly passwordPolicy: PasswordPolicy;

  constructor(private vfs: VirtualFileSystem) {
    this.loginDefs = LoginDefs.defaults();
    this.iamFs = new IamFilesystem(vfs);
    this.passwordPolicy = PasswordPolicy.defaults();
    this.initDefaults();
  }

  /** The system login policy (`/etc/login.defs`). */
  getLoginDefs(): LoginDefs {
    return this.loginDefs;
  }

  /** The host's password policy (quality / aging / lockout). */
  getPasswordPolicy(): PasswordPolicy {
    return this.passwordPolicy;
  }

  /**
   * Attach the owning device's event bus so IAM mutations become
   * observable. Idempotent; safe to call at any point after construction.
   */
  attachBus(bus: IEventBus, deviceId: string): void {
    this.bus = bus;
    this.deviceId = deviceId;
  }

  private toolEnvironment: ShadowToolEnvironment = UNATTENDED;

  attachToolEnvironment(environment: ShadowToolEnvironment): void {
    this.toolEnvironment = environment;
  }

  private toolHost(caller: ShadowToolCaller): ShadowToolHost {
    const environment = this.toolEnvironment;
    return {
      vfs: this.vfs,
      deviceId: this.deviceId,
      nowMs: () => this.nowMs(),
      workingDirectory: () => environment.workingDirectory(),
      caller: () => caller,
      processOf: (uid) => environment.processOf(uid),
      log: this.syslogAbsent ? () => {} : environment.openLog(),
      lockRefusal: (program, path, setuid) => {
        if (caller.uid !== 0 && !setuid) return `${program}: Permission denied.\n${program}: cannot lock ${path}; try again later.`;
        return this.iamFs.accountFileRefusal(program, path, environment.callingPid());
      },
      publish: (event) => this.publish(event),
      createMailbox: (path, uid, gid) => { createMailbox(this.vfs, path, { uid, gid }); },
      moveLastLogin: (from, to) => environment.moveLastLogin(from, to),
      resetLastLogin: (uid) => environment.resetLastLogin(uid),
      runCommand: (path, args) => environment.runCommand(path, args),
      authenticate: (service, ask) => environment.authenticate(service, caller.name, ask),
      changePasswordThroughPam: (service, name, password) => {
        this.reloadIfChanged();
        return environment.changePasswordThroughPam(service, name, password);
      },
    };
  }

  runShadowTool(run: (host: ShadowToolHost) => ShadowToolResult, caller: ShadowToolCaller = ROOT_CALLER): ShadowToolResult {
    const result = run(this.toolHost(caller));
    this.reloadIfChanged();
    return result;
  }

  private syslogAbsent = false;

  whileSyslogIsAbsent<T>(work: () => T): T {
    const outer = this.syslogAbsent;
    this.syslogAbsent = true;
    try {
      return work();
    } finally {
      this.syslogAbsent = outer;
    }
  }

  private refusalOf(run: (host: ShadowToolHost) => ShadowToolResult): string {
    const { stderr, exitCode } = this.runShadowTool(run);
    return exitCode === 0 ? '' : stderr.trimEnd();
  }

  private publish(event: LinuxIamDomainEvent): void {
    this.bus?.publish(event);
  }

  private initDefaults(): void {
    // System users
    // root's secret is written in the SAME shape `passwd` uses, so it
    // round-trips through `/etc/shadow` like any other account's. Storing
    // it only in memory (with a bare `x` on disk) made root the one account
    // the file could not describe — and it silently lost its password the
    // moment anything re-read the database.
    this.addUser(new LinuxUserAccount({
      username: 'root', uid: 0, gid: 0, gecos: 'root', home: '/root', shell: '/bin/bash',
      password: shippedPasswordHash(ROOT_FACTORY_SALT, 'admin'), locked: false, systemAccount: true,
    }));
    for (const line of BASE_PASSWD_MASTER.split('\n')) {
      const [username, , uid, gid, gecos, home, shell] = line.split(':');
      if (username === undefined || username === '' || username === 'root') continue;
      this.addUser(new LinuxUserAccount({
        username, uid: Number(uid), gid: Number(gid), gecos, home, shell, password: '*', locked: false, systemAccount: true,
      }));
    }
    for (const line of BASE_GROUP_MASTER.split('\n')) {
      const [name, , gid] = line.split(':');
      if (name === undefined || name === '') continue;
      this.addGroup(new LinuxGroup({ name, gid: Number(gid), password: '*', systemGroup: true }));
    }
    for (const account of SERVER_ACCOUNT_SEED.accounts) {
      this.addUser(new LinuxUserAccount({ ...account, password: '*', locked: false, systemAccount: true }));
    }
    for (const group of SERVER_ACCOUNT_SEED.groups) this.addGroup(new LinuxGroup({ ...group, systemGroup: true }));
    for (const { user, group } of SERVER_ACCOUNT_SEED.memberships) this.groups.get(group)?.members.push(user);

    // Seed the policy / defaults configuration and the skeleton directory,
    // the PAM password-policy stack, then materialise the account database.
    this.iamFs.seedConfiguration(this.loginDefs);
    this.iamFs.seedPasswordPolicy();
    this.syncToFilesystem();
  }

  daysSinceEpoch(): number {
    return daysSinceEpochOf(this.nowMs());
  }

  private addUser(u: LinuxUserAccount): void {
    this.users.set(u.username, u);
  }

  private addGroup(g: LinuxGroup): void {
    this.groups.set(g.name, g);
  }

  // ─── Public API ─────────────────────────────────────────────────

  firstFreeUid(min: number, max: number): number | null {
    this.reloadIfChanged();
    const used = new Set([...this.users.values()].map((u) => u.uid));
    for (let id = min; id <= max; id++) if (!used.has(id)) return id;
    return null;
  }

  firstFreeGid(min: number, max: number): number | null {
    this.reloadIfChanged();
    const used = new Set([...this.groups.values()].map((g) => g.gid));
    for (let id = min; id <= max; id++) if (!used.has(id)) return id;
    return null;
  }

  // ─── The files ARE the account database ───────────────────────────────
  //
  // `/etc/passwd` and friends are not a rendering of the in-memory maps:
  // they are the store, and the maps are a cache of them. Every read below
  // first calls `reloadIfChanged()`, which re-parses the four files whenever
  // their text differs from what this manager last wrote or read.
  //
  // That is what makes the two directions genuinely agree. `useradd` /
  // `passwd` / `usermod` still write the files, and now `vim /etc/passwd`,
  // `sed -i`, `rm /etc/shadow` or `cp /etc/passwd- /etc/passwd` change the
  // ACCOUNTS — because the next lookup reads them back. Deleting the file
  // does not need a special case any more: parsing nothing yields nothing,
  // which is exactly what NSS does with no source to answer from.
  //
  // The comparison is on content, not a timer, so a machine nobody edits
  // pays one string compare per lookup and never re-parses.

  /**
   * The source list nsswitch declares for a database, actions included.
   *
   * nsswitch governs the whole C library — `id`, `su`, every permission
   * check — not just `getent`, so this manager has to walk the same chain.
   * An absent nsswitch.conf falls back to glibc's compiled-in default,
   * which lists `files`: a missing file does not disable name resolution.
   */
  private nssSpecs(database: 'passwd' | 'group' | 'shadow' | 'gshadow'): NssSourceSpec[] {
    const conf = this.vfs.readFile(IAM_PATHS.nsswitchConf) ?? DEFAULT_NSSWITCH_CONF;
    return sourcesFor(parseNsswitchConf(conf), database);
  }

  /** `compat` is the historical spelling that also reads the files. */
  private static isFilesSource(name: string): boolean {
    return name === 'files' || name === 'compat';
  }

  private filesSourceEnabled(database: 'passwd' | 'group' | 'shadow' | 'gshadow'): boolean {
    return this.nssSpecs(database).some((s) => LinuxUserManager.isFilesSource(s.name));
  }

  /**
   * Build a database's table by walking the nsswitch chain once per name.
   *
   * The walk itself is `startNssWalk()` — the very same object `getent`
   * drives. That is the whole point: the account model and the name
   * service must answer identically, and they can only be relied on to do
   * so if they run the same code rather than two readings of the same man
   * page.
   *
   * The distinction that actually bites is UNAVAIL vs NOTFOUND, and it is
   * why `entriesFrom` returns null rather than an empty map for a source
   * that cannot answer at all: a MISSING `/etc/passwd` makes the files
   * source UNAVAILABLE, whereas a present file that simply lacks the name
   * is NOTFOUND. So `passwd: files [NOTFOUND=return] systemd` still lets
   * systemd synthesise root once the file has been deleted — the
   * `NOTFOUND=return` never fires, because files never got as far as "not
   * found". Collapsing the two would lock that machine out for good.
   *
   * @param entriesFrom what a source provides, or null when it cannot answer.
   * @param merge       how two answers for one name combine under
   *                    `[SUCCESS=merge]`.
   */
  private walkNssChain<T>(
    database: 'passwd' | 'group',
    entriesFrom: (source: string) => Map<string, T> | null,
    merge?: NssMerge<T>,
  ): Map<string, T> {
    const specs = this.nssSpecs(database);
    // Each source is consulted once for its whole table, then the per-name
    // walk reads out of that — the sources are files and in-memory tables
    // here, so asking them per name would re-parse for nothing.
    const tables = specs.map((spec) => entriesFrom(spec.name));

    const names = new Set<string>();
    for (const table of tables) {
      if (table) for (const name of table.keys()) names.add(name);
    }

    const out = new Map<string, T>();
    for (const name of names) {
      const walk = startNssWalk<T>(merge);
      let settled: NssResult<T> | null = null;
      for (let i = 0; i < specs.length && settled === null; i++) {
        const table = tables[i];
        const r: NssResult<T> = table === null
          ? { status: 'UNAVAIL' }
          : table.has(name)
            ? { status: 'SUCCESS', entry: table.get(name) }
            : { status: 'NOTFOUND' };
        settled = walk.step(specs[i], r);
      }
      const result = settled ?? walk.finish();
      if (result.status === 'SUCCESS' && result.entry !== undefined) {
        out.set(name, result.entry);
      }
    }
    return out;
  }

  /** The accounts nss-systemd(8) synthesises, as live account objects. */
  private static systemdUsers(): Map<string, LinuxUserAccount> {
    const out = new Map<string, LinuxUserAccount>();
    for (const e of Object.values(SYNTH_PASSWD)) {
      out.set(e.name, new LinuxUserAccount({
        username: e.name, uid: e.uid, gid: e.gid, gecos: e.gecos,
        home: e.dir, shell: e.shell,
        // Synthesised, never authenticated against: these records carry no
        // secret, so `id root` answers on a machine with no /etc/passwd
        // while `su root` still fails.
        password: '*', locked: true, systemAccount: true,
      }));
    }
    return out;
  }

  private static systemdGroups(): Map<string, LinuxGroup> {
    const out = new Map<string, LinuxGroup>();
    for (const e of Object.values(SYNTH_GROUP)) {
      out.set(e.name, new LinuxGroup({ name: e.name, gid: e.gid, systemGroup: true }));
    }
    return out;
  }

  /**
   * The four files exactly as they sit on disk — no nsswitch filtering.
   * `null` means the file is absent, which the chain reads as UNAVAIL for
   * the `files` source, distinct from a present-but-silent file.
   */
  private accountDbText(): {
    passwd: string | null; shadow: string | null; group: string | null; gshadow: string | null;
  } {
    return {
      passwd: this.vfs.readFile(IAM_PATHS.passwd),
      shadow: this.vfs.readFile(IAM_PATHS.shadow),
      group: this.vfs.readFile(IAM_PATHS.group),
      gshadow: this.vfs.readFile(IAM_PATHS.gshadow),
    };
  }

  /**
   * What the cache is keyed on. `/etc/nsswitch.conf` is part of it because
   * it decides which of the files above are consulted at all — editing it
   * has to invalidate the cache just as editing `/etc/passwd` does.
   */
  private currentStamp(): string {
    const texts = ACCOUNT_FILES.map((path) => this.vfs.readFile(path));
    if (this.stamped !== null && this.stamped.texts.every((text, index) => text === texts[index])) return this.stamped.stamp;
    const stamp = texts.map((v) => (v === null ? '\u0001' : v)).join('\u0000');
    this.stamped = { texts, stamp };
    return stamp;
  }

  private stamped: { readonly texts: ReadonlyArray<string | null>; readonly stamp: string } | null = null;

  /** Content of the database as this manager last wrote or read it. */
  private lastKnownStamp: string | null = null;
  /** Guards against re-entering the parser from inside a write. */
  private reloading = false;

  private followAccountFiles(): void {
    const known = this.stamped;
    if (known !== null && known.stamp === this.lastKnownStamp && ACCOUNT_FILES.every((path, index) => known.texts[index] !== null && this.vfs.storedText(path) === known.texts[index])) return;
    this.reloadIfChanged();
  }

  /**
   * Re-read the account database when the files have changed underneath us.
   * Called by every read path, so an external edit takes effect on the very
   * next lookup — the same latency a real NSS cache has.
   */
  private reloadIfChanged(): void {
    if (this.reloading) return;
    const stamp = this.currentStamp();
    if (stamp === this.lastKnownStamp) return;

    this.reloading = true;
    try {
      const text = this.accountDbText();
      // The shadow secrets are only readable when the `shadow:` chain
      // still names the files source; otherwise PAM has nothing to compare
      // against, exactly as when the file itself is gone.
      const parsed = parseAccountDatabase({
        passwd: text.passwd ?? '',
        shadow: this.filesSourceEnabled('shadow') ? text.shadow ?? '' : '',
        group: text.group ?? '',
        gshadow: text.gshadow ?? '',
      }, {
        users: [...this.users.values()],
        groups: [...this.groups.values()],
      });
      const fromFiles = {
        users: new Map(parsed.users.map((u) => [u.username, u])),
        groups: new Map(parsed.groups.map((g) => [g.name, g])),
      };

      this.users = this.walkNssChain('passwd', (source) => {
        if (LinuxUserManager.isFilesSource(source)) {
          return text.passwd === null ? null : fromFiles.users;
        }
        return source === 'systemd' ? LinuxUserManager.systemdUsers() : null;
      });
      this.groups = this.walkNssChain('group', (source) => {
        if (LinuxUserManager.isFilesSource(source)) {
          return text.group === null ? null : fromFiles.groups;
        }
        return source === 'systemd' ? LinuxUserManager.systemdGroups() : null;
      }, (existing, incoming) => {
        // `[SUCCESS=merge]` on the group database unions the member lists,
        // which is the one thing glibc implements it for.
        existing.setMembers([...new Set([...existing.members, ...incoming.members])]);
        return existing;
      });

      this.lastKnownStamp = stamp;
    } finally {
      this.reloading = false;
    }
  }


  /** True when `/etc/passwd` is absent — no source for NSS to answer from. */
  isAccountDatabaseMissing(): boolean {
    return this.vfs.readFile(IAM_PATHS.passwd) === null;
  }

  /** Same question for the password database (`/etc/shadow`). */
  isShadowDatabaseMissing(): boolean {
    return this.vfs.readFile(IAM_PATHS.shadow) === null;
  }

  getUser(username: string): UserEntry | undefined {
    this.reloadIfChanged();
    return this.users.get(username);
  }

  /** Typed accessor for the rich account entity (callers that need behaviour). */
  getAccount(username: string): LinuxUserAccount | undefined {
    return this.users.get(username);
  }

  getGroup(name: string): GroupEntry | undefined {
    this.reloadIfChanged();
    return this.groups.get(name);
  }

  getGroupEntity(name: string): LinuxGroup | undefined {
    return this.groups.get(name);
  }

  getUserByUid(uid: number): UserEntry | undefined {
    this.reloadIfChanged();
    for (const u of this.users.values()) {
      if (u.uid === uid) return u;
    }
    return undefined;
  }

  getGroupByGid(gid: number): GroupEntry | undefined {
    this.reloadIfChanged();
    return this.groupNumbered(gid);
  }

  private groupNumbered(gid: number): GroupEntry | undefined {
    for (const g of this.groups.values()) {
      if (g.gid === gid) return g;
    }
    return undefined;
  }

  uidToName(uid: number): string {
    return this.getUserByUid(uid)?.username ?? uid.toString();
  }

  gidToName(gid: number): string {
    return this.getGroupByGid(gid)?.name ?? gid.toString();
  }

  resolveUid(name: string): number {
    this.reloadIfChanged();
    return this.users.get(name)?.uid ?? -1;
  }

  resolveGid(name: string): number {
    return this.groups.get(name)?.gid ?? -1;
  }

  getAllUsers(): UserEntry[] {
    this.reloadIfChanged();
    return [...this.users.values()];
  }

  getAllGroups(): GroupEntry[] {
    return [...this.groups.values()];
  }

  /** Get all groups a user belongs to */
  supplementaryGids: readonly number[] | null = null;

  processGroups(): GroupEntry[] {
    this.followAccountFiles();
    const held = this.supplementaryGids === null ? this.membershipsOf(this.currentUser)
      : [...this.supplementaryGids].sort((a, b) => a - b).flatMap((gid) => this.groupNumbered(gid) ?? []);
    const own = this.groupNumbered(this.currentGid);
    if (own === undefined) return held;
    return [own, ...held.filter((group) => group.gid !== own.gid)];
  }

  private groupsAsked(username: string | undefined): { readonly gid: number; readonly groups: GroupEntry[] } {
    if (username === undefined || username === '') return { gid: this.currentGid, groups: this.processGroups() };
    return { gid: this.users.get(username)?.gid ?? -1, groups: this.getUserGroups(username) };
  }

  getUserGroups(username: string): GroupEntry[] {
    this.reloadIfChanged();
    return this.membershipsOf(username);
  }

  private membershipsOf(username: string): GroupEntry[] {
    const user = this.users.get(username);
    if (!user) return [];
    const result: GroupEntry[] = [];
    const seenGids = new Set<number>();
    const primary = [...this.groups.values()].find((g) => g.gid === user.gid);
    if (primary !== undefined) {
      seenGids.add(primary.gid);
      result.push(primary);
    }
    for (const g of this.groups.values()) {
      if (g.gid === user.gid || g.members.includes(username)) {
        if (seenGids.has(g.gid)) continue;
        seenGids.add(g.gid);
        result.push(g);
      }
    }
    return result;
  }

  // ─── User operations ──────────────────────────────────────────────

  homeOf(username: string, requested?: string): string {
    return requested || `/home/${username}`;
  }

  shadowReplaceRefusal(): Errno | null {
    return this.iamFs.shadowReplaceRefusal();
  }

  accountFileRefusal(program: string, path: string, pid: number): string | null {
    return this.iamFs.accountFileRefusal(program, path, pid);
  }

  useradd(username: string, opts: UseraddOptions = {}): string {
    const args: string[] = [];
    for (const letter of ['m', 'M', 'o', 'r', 'N'] as const) if (opts[letter] === true) args.push(`-${letter}`);
    for (const letter of ['s', 'G', 'd', 'g', 'c', 'u', 'p', 'e', 'f'] as const) {
      const value = opts[letter];
      if (value !== undefined && value !== '') args.push(`-${letter}`, String(value));
    }
    return this.refusalOf((host) => runUseradd(host, [...args, '--', username]));
  }

  usermod(username: string, opts: { s?: string; c?: string; d?: string; m?: boolean; aG?: string; G?: string; L?: boolean; U?: boolean; g?: string }): string {
    const args: string[] = [];
    if (opts.aG !== undefined) args.push('-a', '-G', opts.aG);
    for (const letter of ['m', 'L', 'U'] as const) if (opts[letter] === true) args.push(`-${letter}`);
    for (const letter of ['s', 'c', 'd', 'G', 'g'] as const) {
      const value = opts[letter];
      if (value !== undefined) args.push(`-${letter}`, value);
    }
    return this.refusalOf((host) => runUsermod(host, [...args, '--', username]));
  }

  userdel(username: string, removeHome: boolean): string {
    return this.refusalOf((host) => runUserdel(host, ['-f', ...(removeHome ? ['-r'] : []), '--', username]));
  }

  provisionPassword(username: string, password: string): string {
    const user = this.users.get(username);
    if (!user) return `passwd: user '${username}' does not exist`;
    user.locked = false;
    user.password = shippedPasswordHash(`Ub2204${username}`.padEnd(16, '0').slice(0, 16), password);
    user.lastChange = this.daysSinceEpoch();
    this.syncToFilesystem();
    return '';
  }

  setPassword(username: string, password: string, choice: HashChoice = {}): string {
    return this.storePasswordHash(username, hashPassword(password, choice));
  }

  storePasswordHash(username: string, hash: string): string {
    const user = this.users.get(username);
    if (!user) return `passwd: user '${username}' does not exist`;

    user.locked = hash.startsWith('!');
    user.password = user.locked ? hash.slice(1) : hash;
    user.lastChange = this.daysSinceEpoch();
    this.syncToFilesystem();
    this.publish({
      topic: 'linux.iam.user.password-changed',
      payload: { deviceId: this.deviceId, username, uid: this.users.get(username)!.uid, disabled: false },
    });
    return '';
  }

  expirePassword(username: string): string {
    return this.passwd('-e', username);
  }

  deletePassword(username: string): string {
    return this.passwd('-d', username);
  }

  private passwd(option: string, username: string): string {
    return this.refusalOf((host) => runPasswd(host, [option, '--', username], () => ({ output: '', stderr: '', exitCode: 0 })));
  }

  setUserGecos(username: string, fullName: string, room: string, workPhone: string, homePhone: string, other: string): string {
    const user = this.users.get(username);
    if (!user) return `chfn: user '${username}' does not exist`;
    user.gecosInfo = new GecosInfo(fullName, room, workPhone, homePhone, other);
    this.syncToFilesystem();
    this.publish({
      topic: 'linux.iam.user.gecos-changed',
      payload: { deviceId: this.deviceId, username, uid: user.uid, gecos: user.gecos },
    });
    return '';
  }

  /** finger — display user information */
  finger(username?: string): string {
    const name = username || this.currentUser;
    const user = this.users.get(name);
    if (!user) return `finger: ${name}: no such user.`;

    const info = user.gecosInfo;
    const lines = [
      `Login: ${user.username}${' '.repeat(Math.max(1, 24 - user.username.length - 7))}Name: ${info.fullName}`,
      `Directory: ${user.home}${' '.repeat(Math.max(1, 24 - user.home.length - 11))}Shell: ${user.shell}`,
    ];
    if (info.roomNumber) lines.push(`Office: ${info.roomNumber}`);
    if (info.workPhone) lines.push(`Office Phone: ${info.workPhone}`);
    if (info.homePhone) lines.push(`Home Phone: ${info.homePhone}`);

    return lines.join('\n');
  }

  passwordMatches(username: string, password: string): boolean {
    this.reloadIfChanged();
    if (this.users.get(username)?.locked) return false;
    const stored = this.users.get(username)?.password;
    return stored !== undefined && verifyCrypt(stored, password);
  }

  chage(
    username: string,
    opts: { M?: number; m?: number; W?: number; d?: number; E?: number; I?: number; l?: boolean },
  ): string {
    const args: string[] = opts.l === true ? ['-l'] : [];
    for (const letter of ['M', 'm', 'W', 'd', 'E', 'I'] as const) if (opts[letter] !== undefined) args.push(`-${letter}`, String(opts[letter]));
    if (args.length === 0) return '';
    const { output, stderr, exitCode } = this.runShadowTool((host) => runChage(host, [...args, '--', username]));
    return (exitCode === 0 ? output : stderr).trimEnd();
  }

  accountLifecycleGate(
    username: string,
    now: number = this.daysSinceEpoch(),
  ): { ok: true } | { ok: false; kind: 'account-expired' | 'password-expired' } {
    const user = this.users.get(username);
    if (!user) return { ok: true };

    if (user.expireDate >= 0 && user.expireDate < now) {
      return { ok: false, kind: 'account-expired' };
    }

    const passwordNeverExpires = user.maxDays >= PASSWORD_NEVER_EXPIRES || user.maxDays < 0;
    if (!passwordNeverExpires && user.lastChange > 0) {
      const passwordExpiresAt = user.lastChange + user.maxDays;
      if (passwordExpiresAt < now) {
        if (user.inactiveDays >= 0 && passwordExpiresAt + user.inactiveDays < now) {
          return { ok: false, kind: 'account-expired' };
        }
        return { ok: false, kind: 'password-expired' };
      }
    }

    return { ok: true };
  }

  /**
   * Days remaining until password expiry, when inside the `chage -W`
   * warning window — the real `pam_unix` login banner ("Warning: your
   * password will expire in N day(s)") shown on an otherwise-successful
   * login. Returns null outside the warning window (too early, already
   * expired — accountLifecycleGate handles that case — or never expires).
   */
  passwordExpiryWarningDays(
    username: string,
    now: number = this.daysSinceEpoch(),
  ): number | null {
    const user = this.users.get(username);
    if (!user) return null;
    const passwordNeverExpires = user.maxDays >= PASSWORD_NEVER_EXPIRES || user.maxDays < 0;
    if (passwordNeverExpires || user.lastChange <= 0 || user.warnDays <= 0) return null;

    const passwordExpiresAt = user.lastChange + user.maxDays;
    const daysLeft = passwordExpiresAt - now;
    if (daysLeft < 0 || daysLeft > user.warnDays) return null;
    return daysLeft;
  }

  // ─── Password policy operations ───────────────────────────────────────

  /**
   * Evaluate a candidate password against the quality policy without setting
   * it — the strength check `passwd` / `pwscore` run before accepting input.
   */
  evaluatePassword(username: string, password: string) {
    const user = this.users.get(username);
    return this.passwordPolicy.quality.evaluate(password, {
      username,
      gecos: user?.gecos,
    });
  }

  /**
   * Reconfigure the password-strength rules. The model is mutated and a
   * `linux.iam.password-policy.changed` event is published; the on-disk
   * `/etc/security/pwquality.conf` is kept coherent reactively by
   * {@link IamPolicyFilesProjection}.
   */
  configurePasswordQuality(changes: PasswordQualityPolicyInit): string {
    const change = this.passwordPolicy.configureQuality(changes);
    if (!change) return '';
    this.publish({
      topic: 'linux.iam.password-policy.changed',
      payload: { deviceId: this.deviceId, section: 'quality', changedFields: change.changedFields },
    });
    return '';
  }

  /** Reconfigure the password-aging defaults (mirrored into `/etc/login.defs`). */
  configurePasswordAging(changes: PasswordAgingPolicyInit): string {
    const change = this.passwordPolicy.configureAging(changes);
    if (!change) return '';
    // Mirror the aging policy into the login.defs model so the rendered file
    // stays the single source of truth a real host consults.
    const aging = this.passwordPolicy.aging;
    this.loginDefs.passMaxDays = aging.maxDays;
    this.loginDefs.passMinDays = aging.minDays;
    this.loginDefs.passWarnAge = aging.warnDays;
    this.publish({
      topic: 'linux.iam.password-policy.changed',
      payload: { deviceId: this.deviceId, section: 'aging', changedFields: change.changedFields },
    });
    return '';
  }

  /**
   * Re-materialise the on-disk file backing one password-policy section.
   * Called by {@link IamPolicyFilesProjection} in reaction to a
   * `linux.iam.password-policy.changed` event — the manager mutates and
   * announces, the projection keeps the filesystem coherent.
   */
  applyPolicyToFilesystem(section: 'quality' | 'aging'): void {
    switch (section) {
      case 'quality':
        this.iamFs.writeQualityConfig(this.passwordPolicy.quality);
        break;
      case 'aging':
        this.iamFs.rewriteLoginDefs(this.loginDefs);
        break;
    }
  }

  // ─── Group operations ─────────────────────────────────────────────

  groupadd(name: string, opts: { g?: number } = {}): string {
    return this.refusalOf((host) => runGroupadd(host, [...(opts.g === undefined ? [] : ['-g', String(opts.g)]), '--', name]));
  }

  groupmod(name: string, opts: { g?: number; n?: string }): string {
    const args = [...(opts.g === undefined ? [] : ['-g', String(opts.g)]), ...(opts.n === undefined ? [] : ['-n', opts.n])];
    return this.refusalOf((host) => runGroupmod(host, [...args, '--', name]));
  }

  groupdel(name: string): string {
    return this.refusalOf((host) => runGroupdel(host, ['--', name]));
  }

  gpasswd(args: readonly string[]): string {
    return this.refusalOf((host) => runGpasswd(host, args));
  }

  // ─── Query commands ───────────────────────────────────────────────

  realIdentity: { readonly user: string; readonly uid: number; readonly gid: number } | null = null;

  private setuidRealUser(username: string | undefined): { readonly user: string; readonly uid: number; readonly gid: number } | null {
    if (username !== undefined && username !== '') return null;
    const real = this.realIdentity;
    return real !== null && real.uid !== this.currentUid ? real : null;
  }

  id(username?: string): string {
    const real = this.setuidRealUser(username);
    if (real !== null) {
      const effective = `${this.currentUid}(${this.currentUser})`;
      const primary = this.getGroupByGid(real.gid);
      const groups = this.getUserGroups(real.user).map((g) => `${g.gid}(${g.name})`).join(',');
      return `uid=${real.uid}(${real.user}) gid=${real.gid}(${primary?.name ?? real.gid}) euid=${effective} groups=${groups}`;
    }
    const name = username || this.currentUser;
    this.reloadIfChanged();
    const user = this.users.get(name);
    if (!user) {
      // The ids the kernel gave THIS process outlive the database: a
      // session already running keeps its uid/gid even when nothing can
      // name them any more, so `id` prints the bare numbers rather than
      // failing (docs/PRD-Pannes.md §F7.3). Asking about someone else is a
      // pure lookup, and that does fail.
      if (name !== this.currentUser) return `id: '${name}': no such user`;
      const gids = this.getUserGroups(name).map((g) => g.gid).join(',');
      return `uid=${this.currentUid} gid=${this.currentGid} groups=${gids || this.currentGid}`;
    }
    const { gid, groups } = this.groupsAsked(username);
    const primaryGroup = this.getGroupByGid(gid);
    const groupsStr = groups.map(g => `${g.gid}(${g.name})`).join(',');
    return `uid=${user.uid}(${user.username}) gid=${gid}(${primaryGroup?.name || gid}) groups=${groupsStr}`;
  }

  /**
   * `id` with flag support: -u/-g/-G select which id(s), -n prints
   * names instead of numbers, -r selects the real (vs effective) id.
   * Returns an `id: ...` error string for invalid flag combinations.
   */
  idWithFlags(
    username: string | undefined,
    opts: { u?: boolean; g?: boolean; G?: boolean; n?: boolean; r?: boolean },
  ): string {
    const name = username || this.currentUser;
    const user = this.getUser(name) ? this.users.get(name) : undefined;
    if (!user) return `id: '${name}': no such user`;

    const selectors = [opts.u, opts.g, opts.G].filter(Boolean).length;
    if (selectors === 0) {
      if (opts.n || opts.r) {
        return 'id: cannot print only names or real IDs in default format';
      }
      return this.id(name);
    }
    if (selectors > 1) {
      return 'id: cannot print "only" of more than one choice';
    }

    const { gid, groups } = this.groupsAsked(username);
    const primary = this.getGroupByGid(gid);
    const real = opts.r === true ? this.setuidRealUser(username) : null;
    if (opts.u && real !== null) return opts.n ? real.user : String(real.uid);
    if (opts.u) return opts.n ? user.username : String(user.uid);
    if (opts.g) return opts.n ? (primary?.name ?? String(gid)) : String(gid);
    // -G : every group id (or name with -n)
    return groups.map(g => (opts.n ? g.name : String(g.gid))).join(' ');
  }

  whoami(): string {
    // `whoami` is `getpwuid(geteuid())`. When the lookup finds nothing it
    // fails naming the numeric id rather than inventing a name.
    if (!this.getUserByUid(this.currentUid)) {
      return `whoami: cannot find name for user ID ${this.currentUid}`;
    }
    return this.currentUser;
  }

  groupNamesOf(username?: string): { readonly name: string; readonly groups: string[] } | null {
    const name = username ?? this.currentUser;
    if (!this.getUser(name) || !this.users.get(name)) return null;
    return { name, groups: this.groupsAsked(username).groups.map((group) => group.name) };
  }

  /**
   * @deprecated Direct in-memory lookup kept for legacy callers. New code
   * should go through `LinuxCommandExecutor.nss` so `/etc/nsswitch.conf`
   * (and the per-database source chain) is honoured.
   */
  getent(db: string, key: string): string {
    if (db === 'group') {
      const group = this.groups.get(key);
      if (!group) return '';
      return group.toGroupLine();
    }
    if (db === 'passwd') {
      const user = this.users.get(key);
      if (!user) return '';
      return user.toPasswdLine();
    }
    return '';
  }

  who(): string {
    return `${this.currentUser}  pts/0  ${new Date(this.nowMs()).toISOString().slice(0, 16).replace('T', ' ')}`;
  }

  w(uptimeSeconds = 0): string {
    const now = new Date(this.nowMs());
    const time = now.toTimeString().slice(0, 8);
    return [
      uptimeHeader(1, uptimeSeconds),
      `USER     TTY      FROM             LOGIN@   IDLE   JCPU   PCPU WHAT`,
      `${padToWidth(this.currentUser, 8)} pts/0    -                ${time}  0.00s  0.00s  0.00s -bash`,
    ].join('\n');
  }

  // ─── Filesystem sync ──────────────────────────────────────────────

  /**
   * Materialise the in-memory IAM state onto the filesystem — `/etc/passwd`,
   * `/etc/shadow`, `/etc/group`, `/etc/gshadow`, the subordinate-id maps and
   * the `-` backups. Delegated to {@link IamFilesystem} (Single
   * Responsibility): the manager reasons about identities, not file formats.
   */
  syncToFilesystem(): void {
    const alreadyBusy = this.reloading;
    this.reloading = true;
    try {
      this.iamFs.writeAccountDatabase(
        [...this.users.values()],
        [...this.groups.values()],
      );
    } finally {
      this.reloading = alreadyBusy;
    }
    // Record what we just wrote, so the next read does not mistake our own
    // projection for an operator's edit and re-parse it needlessly.
    this.lastKnownStamp = this.currentStamp();
  }
}
