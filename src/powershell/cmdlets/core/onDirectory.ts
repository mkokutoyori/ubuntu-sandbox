import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { DirectoryRefusal } from '@/network/devices/windows/server/ad/ldap/RemoteDirectoryTree';
import type { DirectoryTarget } from '@/powershell/providers/adRemoteDirectory';
import { namedCredential } from './RemotingCmdlets';

const CONNECTION_PARAMETERS = ['AuthType', 'Credential', 'Server'] as const;

export function directoryTargetOf(ctx: CmdletContext): DirectoryTarget {
  const text = (key: string): string | undefined => (ctx.named[key] === undefined ? undefined : psValueToString(ctx.named[key]));
  return { server: text('server'), credential: namedCredential(ctx, 'credential') ?? undefined, authType: text('authtype') };
}

export function onDirectory(cmdlet: ICmdlet, staysLocal: (ctx: CmdletContext) => boolean = () => false): ICmdlet {
  const declared = cmdlet.parameters ?? [];
  const label = cmdlet.displayName ?? cmdlet.name;
  return Object.create(cmdlet, {
    parameters: { value: [...declared, ...CONNECTION_PARAMETERS.filter((parameter) => !declared.includes(parameter))] },
    execute: {
      value: (ctx: CmdletContext): PSValue => {
        const { ad } = ctx.providers;
        return !ad || staysLocal(ctx) ? cmdlet.execute(ctx) : throughDirectory(ctx, label, () => cmdlet.execute(ctx));
      },
    },
  }) as ICmdlet;
}

export function throughDirectory(ctx: CmdletContext, label: string, work: () => PSValue): PSValue {
  try {
    return ctx.providers.ad!.withDirectory(label, directoryTargetOf(ctx), work);
  } catch (refusal) {
    if (!(refusal instanceof DirectoryRefusal)) throw refusal;
    ctx.emitError(`${label} : ${refusal.message}`);
    return null;
  }
}
