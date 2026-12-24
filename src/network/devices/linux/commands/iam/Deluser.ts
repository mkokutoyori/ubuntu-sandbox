import type { LinuxCommand, LinuxCommandOption } from '../LinuxCommand';
import type { DeluserProgram } from '../../iam/shadow/DeluserTool';

const DELUSER_OPTIONS: readonly LinuxCommandOption[] = [
  { flag: '--remove-home', dest: 'removeHome', description: 'Remove the home directory and mail spool' },
  { flag: '--remove-all-files', dest: 'removeAllFiles', description: 'Remove all files owned by the user on the system' },
  { flag: '--backup', dest: 'backup', description: 'Back up files before removing them' },
  { flag: '--system', dest: 'system', description: 'Only remove the account if it is a system account' },
];

const command = (name: DeluserProgram, usage: string): LinuxCommand => ({
  name,
  needsNetworkContext: false,
  usage,
  options: DELUSER_OPTIONS,
  run: (ctx, args) => ctx.executor.handleDeluser(args, name).output,
  runWithStatus: (ctx, args) => Promise.resolve(ctx.executor.handleDeluser(args, name)),
  runWithStatusSync: (ctx, args) => ctx.executor.handleDeluser(args, name),
});

export const deluserCommand = command('deluser', 'deluser [options] LOGIN [GROUP]');
export const delgroupCommand = command('delgroup', 'delgroup [options] GROUP');
