import type { LinuxCommand } from '../../LinuxCommand';
import type { LinuxCommandContext } from '../../LinuxCommandContext';
import type { NssHostEntry } from '../../../nss/types';
import { dialogueCommand } from '../../fs/DialogueCommand';
import { kernelHostname } from '../../../KernelHostname';
import { runSendmail } from '../../../mail/Sendmail';
import type { FileFailure, MailHost } from '../../../mail/mailutils/MailHost';
import { MailProgram } from '../../../mail/mailutils/MailProgram';

function hostOf({ executor }: LinuxCommandContext, stdin: string | undefined): MailHost {
  const { vfs, userMgr } = executor;
  const environment = executor.commandEnvironment();
  const user = userMgr.currentUser;
  const { currentUid: uid, currentGid: gid } = userMgr;
  const gids = userMgr.getUserGroups(user).map((group) => group.gid);
  let directory = executor.getCwd();
  const { cols, rows } = executor.getWindowSize();
  const refusedBecause = (path: string): FileFailure => {
    const inode = vfs.resolveInode(path);
    if (inode?.type === 'directory') return 'EISDIR';
    return vfs.permits(inode === null ? path.slice(0, path.lastIndexOf('/')) || '/' : path, 'w', uid, gid, gids) === false ? 'EACCES' : 'ENOENT';
  };
  return {
    user,
    interactive: stdin === undefined,
    hasTerminal: executor.interactiveTerminal,
    columns: cols > 0 ? cols : 80,
    lines: rows > 0 ? rows : 24,
    mailDomain: () => {
      const name = kernelHostname(vfs);
      const found = name.includes('.') ? null : executor.nss.lookup<NssHostEntry[]>('hosts', (source) => source.gethostbyname?.(name));
      return found?.status === 'SUCCESS' && found.entry !== undefined ? found.entry[0]?.canonicalName ?? name : name;
    },
    homeOf: (name) => (name === user ? environment.HOME : undefined) ?? userMgr.getUser(name)?.home ?? null,
    environment: (name) => environment[name],
    absolute: (path) => vfs.normalizePath(path, directory),
    changeDirectory: (path) => {
      if (vfs.resolveInode(path)?.type !== 'directory') return `chdir(${path}) failed: No such file or directory`;
      directory = path;
      return null;
    },
    read: (path) => {
      const inode = vfs.resolveInode(path);
      if (inode === null) return { failure: 'ENOENT' };
      if (inode.type === 'directory') return { failure: 'EISDIR' };
      if (vfs.permits(path, 'r', uid, gid, gids) === false) return { failure: 'EACCES' };
      return vfs.readFile(path) ?? { failure: 'ENOENT' };
    },
    write: (path, text, append) => {
      const allowed = vfs.permits(vfs.exists(path) ? path : path.slice(0, path.lastIndexOf('/')) || '/', 'w', uid, gid, gids);
      return allowed === true && vfs.writeFile(path, text, uid, gid, 0o077, append) ? null : refusedBecause(path);
    },
    isExecutable: (path) => vfs.resolveInode(path)?.type === 'file' && vfs.permits(path, 'x', uid, gid, gids) === true,
    sendmail: (args, message) => {
      if (executor.mailSubmission === null) return { stderr: '', exitCode: 1 };
      const { stderr, exitCode } = runSendmail('sendmail', args, message, executor.mailSubmitter(user), executor.mailSubmission);
      return { stderr, exitCode };
    },
    shell: (command, input) => executor.executeChild(command, input).output.replace(/([^\n])$/, '$1\n'),
    localTime: (format) => executor.localTimeText(format),
    nowSeconds: () => Math.floor(executor.simulatedDate().getTime() / 1000),
    pid: executor.currentBashPid(),
  };
}

const mailNamed = (name: string): LinuxCommand => dialogueCommand({
  name, package: 'mailutils', manSection: 1, usage: '[OPTION...] [address...]', help: 'Process mail messages: send a message to the given addresses, or read the mailbox.',
}, (ctx, args, stdin) => new MailProgram(hostOf(ctx, stdin), args));

export const mailCommand = mailNamed('mail');
export const mailxCommand = mailNamed('mailx');
