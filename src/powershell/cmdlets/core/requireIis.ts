import type { CmdletContext } from '../CmdletContext';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import type { IIisProvider } from '@/powershell/providers/PSProviders';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';

export function requireIis(ctx: CmdletContext, cmdletName: string): IIisProvider {
  if (!ctx.providers.iis) throw new PSRuntimeError(commandNotFoundMessage(cmdletName));
  return ctx.providers.iis;
}
