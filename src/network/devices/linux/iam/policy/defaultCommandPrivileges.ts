import { CommandPrivilegePolicy, Deny } from './CommandPrivilegePolicy';

/**
 * By-name privilege fallback, consulted by `LinuxCommandExecutor.dispatch()`
 * when no wrapping `LinuxMachine` has registered a `LinuxCommand` with its
 * own `.privilege` for this command (e.g. a bare `LinuxCommandExecutor`
 * constructed directly in a unit test, with no registry at all).
 *
 * `LinuxCommandExecutor` must never import from `commands/` — commands
 * depend on the executor (via `ctx.executor`), so the executor importing
 * commands back would be circular. That means these specs are declared
 * here independently of the matching `LinuxCommand.privilege` in
 * `commands/iam/`, `commands/audit/`, `commands/fs/`, `commands/system/`:
 * both describe the same real-world rule, kept in sync by hand rather than
 * by a shared reference.
 */
const ACCOUNT_MANAGEMENT = ['faillock'] as const;

const AUDIT_TOOLS = ['ausearch', 'aureport', 'auditctl', 'augenrules', 'logrotate'] as const;

const FS_MKFS_TOOLS = ['mkfs', 'mkfs.ext4', 'mkfs.xfs', 'mkfs.btrfs'] as const;

const LVM_TOOLS = ['lvdisplay', 'vgdisplay', 'pvdisplay'] as const;

export function createDefaultCommandPrivileges(): CommandPrivilegePolicy {
  return new CommandPrivilegePolicy()
    .declare([
      ...ACCOUNT_MANAGEMENT, ...AUDIT_TOOLS, ...FS_MKFS_TOOLS, ...LVM_TOOLS,
    ])
    .declare(['adduser', 'addgroup'], { deny: Deny.asRootOnlyAccountChange })
    .declare('chpasswd', { deny: Deny.accountsLocked('/etc/passwd') })
    .declare('crontab', {
      appliesWhen: (args, actor) => {
        const flag = args.indexOf('-u');
        return flag >= 0 && (args[flag + 1] ?? '') !== actor.user;
      },
      deny: Deny.withMessage('crontab: must be privileged to use -u'),
    })
    .declare('mount', {
      // Bare `mount` (or `mount -l`) only lists active mounts and needs no
      // privilege on real Linux; only an actual mount operation does.
      appliesWhen: (args) => !(args.length === 0 || (args.length === 1 && args[0] === '-l')),
      deny: Deny.mountRefused,
    })
    .declare('umount', { deny: Deny.unmountRefused })
    .declare('ufw', { deny: Deny.withMessage('ERROR: You need to be root to run this script') });
}
