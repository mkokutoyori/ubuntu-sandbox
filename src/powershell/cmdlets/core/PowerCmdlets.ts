import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { runOnComputer } from './InvokeCommandCmdlet';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';

type PowerRequest = 'restart' | 'power off';

const WAIT_ONLY = ['timeout', 'for', 'delay'];
const LOCAL_NAMES = ['.', 'localhost'];

function requestPower(ctx: CmdletContext, cmdlet: string, kind: PowerRequest): PSValue {
  const power = ctx.providers.power;
  if (!power) throw new PSRuntimeError(commandNotFoundMessage(cmdlet));
  const waits = ctx.named['wait'] === true;
  if (!waits && WAIT_ONLY.some((name) => ctx.named[name] !== undefined)) {
    throw new PSRuntimeError(`${cmdlet}: The parameters Timeout, For, and Delay are valid only when the parameter Wait is specified.`);
  }
  const asked = ctx.named['computername'] ?? ctx.positional[0];
  const own = (ctx.providers.network?.getHostname?.() ?? '').toLowerCase();
  const names = (asked === undefined ? ['.'] : ([] as PSValue[]).concat(asked)).map((name) => psValueToString(name));
  const isLocal = (name: string): boolean => LOCAL_NAMES.includes(name.toLowerCase()) || name.toLowerCase() === own;
  for (const name of [...names.filter((entry) => !isLocal(entry)), ...names.filter(isLocal)]) {
    if (waits && isLocal(name)) {
      ctx.emitError(`${cmdlet}: Cannot wait for the local computer to restart. The local computer is ignored when the Wait parameter is specified.`);
      continue;
    }
    if (!isLocal(name)) {
      const answer = runOnComputer(ctx, { computerName: name }, `${cmdlet} -Force`, []);
      if ('error' in answer) ctx.emitError(`${cmdlet}: ${kind === 'restart' ? 'Failed to restart' : 'Failed to stop'} the computer ${name} with the following error message: ${answer.error}.`);
      continue;
    }
    const failure = power.request(kind);
    if (failure !== null) ctx.emitError(`${cmdlet}: ${failure}`);
  }
  return null;
}

export class RestartComputerCmdlet implements ICmdlet {
  readonly name = 'restart-computer';
  readonly displayName = 'Restart-Computer';
  readonly aliases = [] as const;
  readonly parameters = ['ComputerName', 'Credential', 'Force', 'Wait', 'Timeout', 'For', 'Delay'] as const;

  execute(ctx: CmdletContext): PSValue { return requestPower(ctx, this.displayName, 'restart'); }
}

export class StopComputerCmdlet implements ICmdlet {
  readonly name = 'stop-computer';
  readonly displayName = 'Stop-Computer';
  readonly aliases = [] as const;
  readonly parameters = ['ComputerName', 'Credential', 'Force'] as const;

  execute(ctx: CmdletContext): PSValue { return requestPower(ctx, this.displayName, 'power off'); }
}
