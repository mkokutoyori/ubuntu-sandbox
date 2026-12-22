import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { checkSudoersFile } from '../../iam/PwGrCheck';
import { loadSudoPolicy } from '../../iam/SudoPolicyEngine';
import { Satisfy } from '../../iam/policy/CommandPrivilegePolicy';

const SUDOERS_MODE = 0o440;

function targetPath(args: string[]): string {
  const fIdx = args.indexOf('-f');
  if (fIdx !== -1 && args[fIdx + 1]) return args[fIdx + 1];
  return '/etc/sudoers';
}

/**
 * `visudo -c` on the *default* chain (no `-f`) checks `/etc/sudoers` and
 * every file it pulls in via `#includedir /etc/sudoers.d`, reporting each
 * in turn — exactly like real visudo, which never validates just the top
 * file in isolation.
 */
function runCheckedChain(ctx: LinuxCommandContext): { output: string; exitCode: number } {
  const load = loadSudoPolicy(ctx.executor.vfs);
  let misplaced = false;
  const lines: string[] = [];
  for (const path of load.checkedFiles) {
    const fileErrors = load.errors.filter((e) => e.file === path);
    if (fileErrors.length > 0) {
      const first = fileErrors[0];
      lines.push(`>>> ${path}: syntax error near line ${first.lineNo} <<<`);
      lines.push(first.message);
    } else {
      const inode = ctx.executor.vfs.resolveInode(path);
      const faults = inode === null ? [] : [
        ...(inode.uid !== 0 || inode.gid !== 0 ? [`${path}: wrong owner (uid, gid) should be (0, 0)`] : []),
        ...((inode.permissions & 0o7777) !== SUDOERS_MODE ? [`${path}: bad permissions, should be mode 0440`] : []),
      ];
      if (faults.length > 0) misplaced = true;
      lines.push(...(faults.length > 0 ? faults : [`${path}: parsed OK`]));
    }
  }
  return { output: lines.join('\n'), exitCode: load.ok && !misplaced ? 0 : 1 };
}

/**
 * Interactive `visudo` (no `-c`) is handled before this ever runs, by
 * `LinuxTerminalSession.tryVisudoEdit()` — it opens a real editor on a
 * temp copy of the target and only installs it once validated. That
 * interception only exists in the interactive terminal UI; this
 * fallback covers everywhere else a command can run headless (a bash
 * script, an SSH exec, a unit test driving `executeCommand` directly) —
 * exactly where real visudo would also have no TTY to edit through.
 */
function runChecked(ctx: LinuxCommandContext, args: string[]): { output: string; exitCode: number } {
  if (!args.includes('-c')) {
    return {
      output: 'visudo: no terminal available for interactive editing; use -c to check syntax',
      exitCode: 1,
    };
  }
  if (!args.includes('-f')) return runCheckedChain(ctx);
  const result = checkSudoersFile(ctx.executor.vfs, targetPath(args));
  return { output: result.lines.join('\n'), exitCode: result.exitCode };
}

export const visudoCommand: LinuxCommand = {
  name: 'visudo',
  needsNetworkContext: true,
  usage: 'visudo [-c] [-f file]',
  help: 'Edit or check the sudoers file(s) safely.',
  privilege: { satisfiedBy: Satisfy.root },
  run(ctx: LinuxCommandContext, args: string[]): string {
    return runChecked(ctx, args).output;
  },
  runWithStatusSync: (ctx: LinuxCommandContext, args: string[]) => runChecked(ctx, args),
  async runWithStatus(ctx: LinuxCommandContext, args: string[]) {
    return runChecked(ctx, args);
  },
};
