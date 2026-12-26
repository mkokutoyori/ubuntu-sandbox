import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { RunningDialog } from '../../apparmor/utils/PromptDialog';
import type { ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { Needrestart, type NeedrestartHost } from '../../needrestart/Needrestart';

const PROGRAM = 'needrestart';

const withoutLastNewline = (text: string): string => text.replace(/\n$/, '');

const quoted = (word: string): string => `'${word.replace(/'/g, "'\\''")}'`;

function hostOf({ executor }: LinuxCommandContext): NeedrestartHost {
  const { vfs, processMgr } = executor;
  const { release, version } = executor.identity.kernel;
  return {
    uid: executor.userMgr.currentUid,
    terminal: executor.interactiveTerminal,
    columns: executor.terminalColumns(),
    environment: executor.commandEnvironment(),
    kernel: { release, version },
    disk: {
      glob: (pattern) => vfs.globExpand(pattern, '/').filter((path) => vfs.exists(path)),
      image: (path) => {
        const inode = vfs.resolveInode(path);
        return inode === null ? null : { size: inode.size, content: inode.content };
      },
    },
    read: (path) => vfs.readFile(path),
    snippets: (directory) => vfs.globExpand(`${directory}/*.conf`, '/').filter((path) => vfs.exists(path)).sort(),
    isDirectory: (path) => vfs.resolveInode(path)?.type === 'directory',
    isExecutable: (path) => {
      const inode = vfs.resolveInode(path);
      return inode?.type === 'file' && (inode.permissions & 0o111) !== 0;
    },
    processes: () => processMgr.list().filter(({ pid }) => pid !== executor.currentBashPid()).map(({ pid, ppid, uid, comm }) => ({ pid, ppid, uid, name: comm })),
    executableLink: (pid) => executor.procExeLinkText(pid),
    maps: (pid) => vfs.readFile(`/proc/${pid}/maps`) ?? '',
    inodeAt: (path) => vfs.resolveInode(path)?.id ?? null,
    run: (words) => {
      const { output, status } = executor.executeChild(words.map(quoted).join(' '));
      return { output, status };
    },
  };
}

function answer(ctx: LinuxCommandContext, args: readonly string[], stdin?: string): ToolOutput {
  const program = new Needrestart(hostOf(ctx), args);
  return ctx.executor.converse(new RunningDialog({ out: program.output }, program.run()), stdin);
}

export const needrestartCommand: LinuxCommand = {
  name: PROGRAM,
  package: PROGRAM,
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 1,
  usage: `${PROGRAM} [-vn] [-c <cfg>] [-r <mode>] [-f <fe>] [-u <ui>] [-bkl]`,
  help: 'Check which daemons need to be restarted after library upgrades.',
  run: (ctx, args) => withoutLastNewline(answer(ctx, args).combined),
  runWithStatusSync: (ctx, args, stdin) => {
    const { stdout, stderr, combined, exitCode } = answer(ctx, args, stdin);
    return { output: withoutLastNewline(stdout), stderr: withoutLastNewline(stderr), interleaved: withoutLastNewline(combined), exitCode };
  },
};
