import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { psValueToString, withTypeName } from '@/powershell/runtime/PSExpansion';
import { WINDOWS_CAPABILITY_TYPE } from '@/network/devices/windows/PSPipeline';
import { hasWildcard, wildcardMatches } from '@/powershell/runtime/PSWildcard';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import type { ICapabilityProvider } from '@/powershell/providers/PSProviders';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';

function capabilities(ctx: CmdletContext, cmdletName: string): ICapabilityProvider {
  if (!ctx.providers.capabilities) throw new PSRuntimeError(commandNotFoundMessage(cmdletName));
  return ctx.providers.capabilities;
}

export class GetWindowsCapabilityCmdlet implements ICmdlet {
  readonly name = 'get-windowscapability';
  readonly aliases = [] as const;
  readonly parameters = ['Online', 'Name', 'LimitAccess'] as const;

  execute(ctx: CmdletContext): PSValue {
    const provider = capabilities(ctx, 'Get-WindowsCapability');
    if (ctx.named['online'] !== true) {
      ctx.emitError('Get-WindowsCapability: A parameter is missing: -Online is the only source supported (an offline image is not built).');
      return null;
    }
    const wanted = ctx.named['name'] === undefined ? '*' : psValueToString(ctx.named['name']);
    return provider.list().filter(c => wildcardMatches(wanted, c.name)).map(c => hasWildcard(wanted)
      ? withTypeName({ Name: c.name, State: c.state }, WINDOWS_CAPABILITY_TYPE)
      : { Name: c.name, State: c.state, DisplayName: c.displayName, Description: c.description });
  }
}

function change(ctx: CmdletContext, cmdletName: string, action: 'add' | 'remove'): PSValue {
  const provider = capabilities(ctx, cmdletName);
  if (ctx.named['online'] !== true) {
    ctx.emitError(`${cmdletName}: A parameter is missing: -Online is the only target supported (an offline image is not built).`);
    return null;
  }
  const name = psValueToString(ctx.named['name'] ?? '');
  if (!name) {
    ctx.emitError(`${cmdletName}: Cannot process command because of one or more missing mandatory parameters: Name.`);
    return null;
  }
  const result = action === 'add' ? provider.add(name) : provider.remove(name);
  if (!result.ok) {
    ctx.emitError(`${cmdletName}: ${result.message}`);
    return null;
  }
  return { Path: null, Online: true, RestartNeeded: false };
}

export class AddWindowsCapabilityCmdlet implements ICmdlet {
  readonly name = 'add-windowscapability';
  readonly aliases = [] as const;
  readonly parameters = ['Online', 'Name', 'LimitAccess'] as const;
  execute(ctx: CmdletContext): PSValue { return change(ctx, 'Add-WindowsCapability', 'add'); }
}

export class RemoveWindowsCapabilityCmdlet implements ICmdlet {
  readonly name = 'remove-windowscapability';
  readonly aliases = [] as const;
  readonly parameters = ['Online', 'Name'] as const;
  execute(ctx: CmdletContext): PSValue { return change(ctx, 'Remove-WindowsCapability', 'remove'); }
}
