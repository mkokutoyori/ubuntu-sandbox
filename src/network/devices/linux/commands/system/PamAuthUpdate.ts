import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { PamAuthUpdate } from '../../pam/PamAuthUpdate';

const LOCAL_MODIFICATIONS = [
  '', 'pam-auth-update: Local modifications to /etc/pam.d/common-*, not updating.', 'pam-auth-update: Run pam-auth-update --force to override.', '', '',
].join('\n');

function run({ executor: { vfs, userMgr } }: LinuxCommandContext, args: string[]): { output: string; stderr?: string; exitCode: number } {
  if (userMgr.currentUid !== 0) return { output: '', stderr: 'pam-auth-update: must be run as root\n', exitCode: 1 };
  const chosen = { '--remove': new Set<string>(), '--enable': new Set<string>() };
  let force = false;
  let root = '';
  for (let index = 0; index < args.length; index++) {
    const option = args[index];
    if (option === '--force') force = true;
    else if (option === '--root') root = args[++index] ?? '';
    else if (option === '--remove' || option === '--enable') while (index + 1 < args.length && !args[index + 1].startsWith('--')) chosen[option].add(args[++index]);
  }
  const update = new PamAuthUpdate({
    read: (path) => vfs.readFile(root + path),
    write: (path, content) => {
      const target = root + path;
      vfs.mkdirp(target.slice(0, target.lastIndexOf('/')), 0o755, 0, 0);
      vfs.writeFile(target, content, 0, 0, 0o022);
    },
    list: (directory) => (vfs.listDirectory(root + directory) ?? []).filter((entry) => entry.inode.type !== 'directory').map((entry) => entry.name),
  });
  return update.run({ force, remove: chosen['--remove'], enable: chosen['--enable'] }) === 'updated'
    ? { output: '', exitCode: 0 } : { output: '', stderr: LOCAL_MODIFICATIONS, exitCode: 0 };
}

export const pamAuthUpdateCommand: LinuxCommand = {
  name: 'pam-auth-update',
  package: 'libpam-runtime',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: 'pam-auth-update [--package [--remove profile [profile...]]] [--enable profile [profile...]] [--force]',
  help: 'Manage PAM configuration using packaged profiles.',
  run: (ctx, args) => run(ctx, args).output,
  runWithStatusSync: run,
};
