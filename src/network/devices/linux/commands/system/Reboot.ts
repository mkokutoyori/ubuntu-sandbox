import type { LinuxCommand, LinuxCommandOption } from '../LinuxCommand';

const REBOOT_OPTIONS: readonly LinuxCommandOption[] = [
  { flag: '-f', aliases: ['--force'], dest: 'force', description: 'Force an immediate reboot, without contacting init' },
  { flag: '-p', aliases: ['--poweroff'], dest: 'poweroff', description: 'Power off instead of rebooting' },
  { flag: '-n', aliases: ['--no-sync'], dest: 'noSync', description: 'Do not sync filesystems before rebooting' },
];

export const rebootCommand: LinuxCommand = {
  name: 'reboot',
  aliases: ['shutdown', 'poweroff', 'halt'],
  needsNetworkContext: false,
  usage: 'reboot',
  options: REBOOT_OPTIONS,
  run: (ctx) => {
    return ctx.executor.runPowerCommand('reboot', []).output;
  },
};
