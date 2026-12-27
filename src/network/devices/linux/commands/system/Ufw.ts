import { endedLine } from '@/network/core/EndedLine';
import { dialogueCommand } from '../fs/DialogueCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import type { UfwMachine } from '../../ufw/UfwBackend';
import { UfwProgram } from '../../ufw/UfwProgram';
import { UFW_HELP } from '../../ufw/UfwHelp';
import { formatLocalTime } from '../../system/SystemInfo';

type UfwExecutor = LinuxCommandContext['executor'];

function machineOf(executor: UfwExecutor): UfwMachine {
  const { vfs, iptables, ip6tables, userMgr } = executor;
  return {
    vfs, iptables, ip6tables, uid: userMgr.currentUid,
    services: (name, protocol) => executor.resolveServicePort(name, protocol),
    runProgram: (command) => {
      const { output, status } = executor.executeChild(command);
      return { output: endedLine(output), status };
    },
    isUnderSsh: () => executor.isUnderSsh(),
    addressesOf: (name, v6) => executor.interfaceAddresses(name, v6),
    interfaceNames: () => executor.interfaceNames(),
    timestamp: () => formatLocalTime('%Y%m%d_%H%M%S', executor.wallClockMs(), executor.identity.timezone),
  };
}

export const ufwCommand = dialogueCommand(
  { name: 'ufw', package: 'ufw', usage: 'ufw COMMAND', help: UFW_HELP.trim() },
  (ctx, args) => new UfwProgram(machineOf(ctx.executor), args),
);

export function ufwConfirmation(executor: UfwExecutor, args: readonly string[]): string | null {
  return new UfwProgram(machineOf(executor), args).questionBeforeActing();
}
