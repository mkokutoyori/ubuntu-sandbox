/**
 * IamFilesystem — keeps the on-disk view of the IAM state coherent.
 *
 * `LinuxUserManager` owns the in-memory accounts and groups; this class owns
 * their *materialisation* onto the filesystem. Separating the two honours the
 * Single Responsibility Principle — the manager reasons about identities, the
 * projector reasons about files.
 *
 * It is responsible for:
 *   - the account database — `/etc/passwd`, `/etc/shadow`, `/etc/group`,
 *     `/etc/gshadow`, plus the `/etc/subuid` & `/etc/subgid` subordinate maps
 *   - the `-` backup files real `useradd`/`passwd` leave behind
 *   - the policy / defaults configuration — `/etc/login.defs`,
 *     `/etc/default/useradd`, `/etc/adduser.conf`
 *   - the skeleton directory `/etc/skel`
 *   - per-user mail spools under `/var/mail`
 */

import type { VirtualFileSystem } from '../../VirtualFileSystem';
import type { LinuxUserAccount } from '../LinuxUserAccount';
import type { LinuxGroup } from '../LinuxGroup';
import type { LoginDefs } from './LoginDefs';
import type { UseraddDefaults } from './UseraddDefaults';
import type { PasswordPolicy } from '../policy/PasswordPolicy';
import type { PasswordQualityPolicy } from '../policy/PasswordQualityPolicy';
import { UBUNTU_PAM_FILES, renderUbuntuCommonPassword } from '../../pam/UbuntuPamFiles';
import { IAM_PATHS, ACCOUNT_DB_BACKUPS } from './IamPaths';
import { UBUNTU_ADDUSER_CONF, UBUNTU_ROOT_FILES, UBUNTU_SKEL_FILES } from './UbuntuAccountFiles';
import { createMailbox } from '@/network/smtp/localDelivery';
import { strerror, type Errno } from '@/network/core/Errno';

/** Subordinate ID block size — `useradd` grants 65536 ids per regular user. */
const SUBORDINATE_BLOCK_SIZE = 65536;
const SUBORDINATE_BASE = 100000;

export class IamFilesystem {
  constructor(private readonly vfs: VirtualFileSystem) {}

  // ─── One-time seeding ──────────────────────────────────────────────────

  /**
   * Seed the policy / defaults configuration and the skeleton directory.
   * Idempotent: existing files are never clobbered, so operator edits and
   * later boots are preserved.
   */
  seedConfiguration(loginDefs: LoginDefs, useraddDefaults: UseraddDefaults): void {
    this.vfs.mkdirp(IAM_PATHS.defaultDir, 0o755, 0, 0);
    this.vfs.mkdirp(IAM_PATHS.skel, 0o755, 0, 0);
    this.vfs.mkdirp(IAM_PATHS.mailSpoolDir, 0o755, 0, 0);

    this.writeIfAbsent(IAM_PATHS.loginDefs, loginDefs.render(), 0o644);
    this.writeIfAbsent(IAM_PATHS.useraddDefaults, useraddDefaults.render(), 0o644);
    this.writeIfAbsent(IAM_PATHS.adduserConf, UBUNTU_ADDUSER_CONF, 0o644);

    for (const file of UBUNTU_SKEL_FILES) {
      this.writeIfAbsent(`${IAM_PATHS.skel}/${file.name}`, file.content, 0o644);
    }
    for (const file of UBUNTU_ROOT_FILES) this.writeIfAbsent(`/root/${file.name}`, file.content, 0o644);
  }

  // ─── Password policy projection ────────────────────────────────────────

  /**
   * Seed the PAM password-policy configuration: `/etc/security/pwquality.conf`
   * and `/etc/pam.d/common-password`. Idempotent
   * — existing files (operator edits) are preserved.
   */
  seedPasswordPolicy(policy: PasswordPolicy): void {
    this.vfs.mkdirp(IAM_PATHS.securityDir, 0o755, 0, 0);
    this.vfs.mkdirp(IAM_PATHS.pamDir, 0o755, 0, 0);
    this.vfs.mkdirp(IAM_PATHS.faillockTallyDir, 0o755, 0, 0);

    this.writeIfAbsent(
      IAM_PATHS.pamCommonPassword,
      renderUbuntuCommonPassword(policy.quality.retry),
      0o644,
    );
    this.vfs.mkdirp('/etc/security/limits.d', 0o755, 0, 0);
    this.vfs.mkdirp('/etc/security/namespace.d', 0o755, 0, 0);
    for (const file of UBUNTU_PAM_FILES) this.writeIfAbsent(file.path, file.content, file.mode);
  }

  /**
   * Rewrite `/etc/security/pwquality.conf` (and the `retry=` count in
   * `/etc/pam.d/common-password`) after the quality policy changed.
   */
  writeQualityConfig(quality: PasswordQualityPolicy): void {
    this.vfs.mkdirp(IAM_PATHS.securityDir, 0o755, 0, 0);
    this.vfs.writeFile(IAM_PATHS.pwqualityConf, quality.render(), 0, 0, 0o022);
    this.vfs.writeFile(IAM_PATHS.pamCommonPassword, renderUbuntuCommonPassword(quality.retry), 0, 0, 0o022);
  }

  /** Rewrite `/etc/login.defs` after the aging policy changed. */
  rewriteLoginDefs(loginDefs: LoginDefs): void {
    const current = this.vfs.readFile(IAM_PATHS.loginDefs) ?? loginDefs.render();
    this.vfs.writeFile(IAM_PATHS.loginDefs, loginDefs.applyAgingTo(current), 0, 0, 0o022);
  }

  // ─── Account database projection ───────────────────────────────────────

  /**
   * Rewrite the full account database from the in-memory state. Each live
   * file's previous content is first copied to its `-` backup, mirroring
   * what real `useradd` / `passwd` do.
   */
  shadowReplaceRefusal(): Errno | null {
    return this.vfs.mayCreate(IAM_PATHS.shadowUpdateTemporary) ?? this.vfs.mayDelete(IAM_PATHS.shadow);
  }

  accountFileRefusal(program: string, path: string, pid: number): string | null {
    const lockFile = `${path}.${pid}`;
    const frozen = this.vfs.mayCreate(lockFile);
    if (frozen !== null) return `${program}: ${lockFile}: ${strerror(frozen)}\n${program}: cannot lock ${path}; try again later.`;
    if (this.vfs.mayOpenForWrite(path, { append: false, truncate: false }) !== null) return `${program}: cannot open ${path}`;
    return null;
  }

  writeAccountDatabase(users: LinuxUserAccount[], groups: LinuxGroup[]): void {
    const rendered: Record<string, string> = {
      [IAM_PATHS.passwd]: joinLines(users.map((u) => u.toPasswdLine())),
      [IAM_PATHS.shadow]: joinLines(users.map((u) => u.toShadowLine())),
      [IAM_PATHS.group]: joinLines(groups.map((g) => g.toGroupLine())),
      [IAM_PATHS.gshadow]: joinLines(groups.map((g) => g.toGshadowLine())),
    };

    for (const [live, backup] of ACCOUNT_DB_BACKUPS) {
      const previous = this.vfs.readFile(live);
      if (previous !== null) {
        this.vfs.writeFile(backup, previous, 0, 0, 0o022);
      }
      this.vfs.writeFile(live, rendered[live], 0, 0, 0o022);
    }

    const shadowGid = groups.find((g) => g.name === 'shadow')?.gid ?? 0;
    for (const path of [IAM_PATHS.shadow, IAM_PATHS.gshadow, IAM_PATHS.shadowBackup, IAM_PATHS.gshadowBackup]) {
      if (!this.vfs.exists(path)) continue;
      this.vfs.chown(path, 0, shadowGid);
      this.vfs.chmod(path, 0o640);
    }

    this.writeSubordinateIds(users);
  }

  /**
   * Materialise `/etc/subuid` & `/etc/subgid` — the subordinate UID/GID
   * ranges delegated to each regular user for unprivileged containers.
   */
  private writeSubordinateIds(users: LinuxUserAccount[]): void {
    const regular = users
      .filter((u) => !u.systemAccount && u.uid > 0 && u.uid < 65534)
      .sort((a, b) => a.uid - b.uid);

    const lines = regular.map((u, index) => {
      const start = SUBORDINATE_BASE + index * SUBORDINATE_BLOCK_SIZE;
      return `${u.username}:${start}:${SUBORDINATE_BLOCK_SIZE}`;
    });
    const content = joinLines(lines);

    this.vfs.writeFile(IAM_PATHS.subuid, content, 0, 0, 0o022);
    this.vfs.writeFile(IAM_PATHS.subgid, content, 0, 0, 0o022);
  }

  // ─── Mail spool ────────────────────────────────────────────────────────

  createMailSpool(username: string, uid: number, gid: number): void {
    createMailbox(this.vfs, `${IAM_PATHS.mailSpoolDir}/${username}`, { uid, gid });
  }

  /** Remove a user's mailbox (called by `userdel`). */
  removeMailSpool(username: string): void {
    this.vfs.rmrf(`${IAM_PATHS.mailSpoolDir}/${username}`);
  }

  // ─── Internals ─────────────────────────────────────────────────────────

  private writeIfAbsent(path: string, content: string, mode: number): void {
    if (!this.vfs.exists(path)) {
      this.vfs.createFileAt(path, content, mode, 0, 0);
    }
  }
}

/** Join file lines, always terminating with a newline (empty file → ''). */
function joinLines(lines: string[]): string {
  return lines.length > 0 ? lines.join('\n') + '\n' : '';
}

