import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';

const NOLOGIN = '/run/nologin';
const GOING_DOWN = 'System is going down. Unprivileged users are not permitted to log in anymore. For technical details, see pam_nologin(8).';

function run({ executor: { vfs } }: LinuxCommandContext, args: string[]): { output: string; stderr?: string; exitCode: number } {
  const refused = (stderr: string) => ({ output: '', stderr: `${stderr}\n`, exitCode: 1 });
  if (args.length !== 1) return refused('This program requires one argument.');
  if (args[0] === 'start') {
    if (vfs.exists(NOLOGIN) && !vfs.deleteFile(NOLOGIN)) return refused('Failed to remove /run/nologin: Permission denied');
  } else if (args[0] === 'stop') vfs.writeFile(NOLOGIN, `${GOING_DOWN}\n`, 0, 0, 0o022);
  else return refused(`Unknown verb '${args[0]}'.`);
  return { output: '', exitCode: 0 };
}

export const systemdUserSessionsCommand: LinuxCommand = {
  name: 'systemd-user-sessions',
  package: 'systemd',
  needsNetworkContext: true,
  manSection: 8,
  usage: 'systemd-user-sessions {start|stop}',
  help: 'Permit user logins after boot, prohibit user logins at shutdown.',
  run: (ctx, args) => run(ctx, args).output,
  runWithStatusSync: run,
};
