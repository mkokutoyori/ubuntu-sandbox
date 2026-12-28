import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import type { ILapsProvider } from '@/powershell/providers/PSProviders';
import type { LapsGrant, LapsOutcome, LapsPasswordView } from '@/network/devices/windows/laps/LapsDirectory';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import { machineDate } from '@/powershell/runtime/dotnetDateTime';
import { namedCredential } from './RemotingCmdlets';

function requireLaps(ctx: CmdletContext, cmdlet: string): ILapsProvider {
  if (!ctx.providers.laps) throw new PSRuntimeError(commandNotFoundMessage(cmdlet));
  return ctx.providers.laps;
}

function identitiesOf(ctx: CmdletContext, cmdlet: string): string[] | null {
  const raw = ctx.named['identity'] ?? ctx.positional[0] ?? ctx.pipeInput;
  const names = raw === undefined || raw === null ? [] : (Array.isArray(raw) ? raw : [raw]).map(value => {
    const record = value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, PSValue> : null;
    return psValueToString(record?.DistinguishedName ?? record?.Name ?? value);
  });
  if (names.length > 0) return names;
  ctx.emitError(`${cmdlet}: Cannot process command because of one or more missing mandatory parameters: Identity.`);
  return null;
}

function collect<T>(ctx: CmdletContext, cmdlet: string, outcome: LapsOutcome<T>): T | null {
  if ('value' in outcome) return outcome.value;
  ctx.emitError(`${cmdlet}: ${outcome.error}`);
  return null;
}

export class UpdateLapsADSchemaCmdlet implements ICmdlet {
  readonly name = 'update-lapsadschema';
  readonly displayName = 'Update-LapsADSchema';
  readonly aliases = [] as const;
  readonly parameters = ['Credential', 'DomainController', 'Confirm', 'WhatIf', 'Verbose'] as const;

  execute(ctx: CmdletContext): PSValue {
    const laps = requireLaps(ctx, this.displayName);
    const missing = collect(ctx, this.displayName, laps.missingSchemaAttributes());
    if (missing === null) return null;
    for (const attribute of missing) {
      ctx.emitVerbose(`The '${schemaName(attribute)}' schema attribute needs to be added to the AD schema.`);
      if (ctx.named['whatif'] !== true) laps.addSchemaAttribute(attribute);
    }
    return null;
  }
}

function schemaName(ldapDisplayName: string): string {
  return ldapDisplayName.replace(/^msLAPS-/, 'ms-LAPS-');
}

function allowedPrincipalsOf(ctx: CmdletContext): string[] {
  const allowed = ctx.named['allowedprincipals'];
  return allowed === undefined ? [] : (Array.isArray(allowed) ? allowed : [allowed]).map(psValueToString);
}

abstract class LapsPermissionCmdlet implements ICmdlet {
  abstract readonly name: string;
  abstract readonly displayName: string;
  abstract readonly parameters: readonly string[];
  readonly aliases = [] as const;
  protected abstract readonly grant: LapsGrant;

  execute(ctx: CmdletContext): PSValue {
    const laps = requireLaps(ctx, this.displayName);
    const identities = identitiesOf(ctx, this.displayName);
    if (identities === null) return null;
    const principals = this.grant === 'self' ? [] : allowedPrincipalsOf(ctx);
    if (this.grant !== 'self' && principals.length === 0) {
      ctx.emitError(`${this.displayName}: Cannot process command because of one or more missing mandatory parameters: AllowedPrincipals.`);
      return null;
    }
    return identities.flatMap(identity => {
      const target = collect(ctx, this.displayName, laps.grant(this.grant, identity, principals, this.displayName));
      return target === null ? [] : [{ Name: target.name, DistinguishedName: target.dn } as Record<string, PSValue>];
    }) as PSValue;
  }
}

export class SetLapsADComputerSelfPermissionCmdlet extends LapsPermissionCmdlet {
  readonly name = 'set-lapsadcomputerselfpermission';
  readonly displayName = 'Set-LapsADComputerSelfPermission';
  readonly parameters = ['Identity', 'Credential', 'DomainController', 'Confirm', 'WhatIf'] as const;
  protected readonly grant = 'self' as const;
}

export class SetLapsADReadPasswordPermissionCmdlet extends LapsPermissionCmdlet {
  readonly name = 'set-lapsadreadpasswordpermission';
  readonly displayName = 'Set-LapsADReadPasswordPermission';
  readonly parameters = ['Identity', 'AllowedPrincipals', 'Credential', 'DomainController', 'Confirm', 'WhatIf'] as const;
  protected readonly grant = 'read' as const;
}

export class SetLapsADResetPasswordPermissionCmdlet extends LapsPermissionCmdlet {
  readonly name = 'set-lapsadresetpasswordpermission';
  readonly displayName = 'Set-LapsADResetPasswordPermission';
  readonly parameters = ['Identity', 'AllowedPrincipals', 'Credential', 'DomainController', 'Confirm', 'WhatIf'] as const;
  protected readonly grant = 'reset' as const;
}

export class FindLapsADExtendedRightsCmdlet implements ICmdlet {
  readonly name = 'find-lapsadextendedrights';
  readonly displayName = 'Find-LapsADExtendedRights';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'Credential', 'DomainController'] as const;

  execute(ctx: CmdletContext): PSValue {
    const laps = requireLaps(ctx, this.displayName);
    return (identitiesOf(ctx, this.displayName) ?? []).flatMap(identity => {
      const found = collect(ctx, this.displayName, laps.extendedRightHolders(identity));
      return found === null ? [] : [{ ObjectDN: found.dn, ExtendedRightHolders: found.holders } as Record<string, PSValue>];
    }) as PSValue;
  }
}

export class SetLapsADPasswordExpirationTimeCmdlet implements ICmdlet {
  readonly name = 'set-lapsadpasswordexpirationtime';
  readonly displayName = 'Set-LapsADPasswordExpirationTime';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'WhenEffective', 'Credential', 'DomainController', 'Confirm', 'WhatIf'] as const;

  execute(ctx: CmdletContext): PSValue {
    const laps = requireLaps(ctx, this.displayName);
    const raw = ctx.named['wheneffective'] as unknown;
    const when = raw === undefined ? machineDate(ctx.providers) : raw instanceof Date ? raw : new Date(psValueToString(raw as PSValue));
    if (Number.isNaN(when.getTime())) {
      ctx.emitError(`${this.displayName}: Cannot bind parameter 'WhenEffective'. Cannot convert value "${psValueToString(raw as PSValue)}" to type "System.DateTime".`);
      return null;
    }
    return (identitiesOf(ctx, this.displayName) ?? []).flatMap(identity => {
      const dn = collect(ctx, this.displayName, laps.expire(identity, when));
      return dn === null ? [] : [{ DistinguishedName: dn, Status: 'PasswordReset' } as Record<string, PSValue>];
    }) as PSValue;
  }
}

function passwordToPSObject(view: LapsPasswordView, asPlainText: boolean): Record<string, PSValue> {
  const date = (value: Date | null): PSValue => (value ?? '') as unknown as PSValue;
  return {
    ComputerName: view.computerName,
    DistinguishedName: view.distinguishedName,
    Account: view.account,
    Password: view.password === null ? '' : asPlainText ? view.password : { SecureString: view.password, Length: view.password.length } as unknown as PSValue,
    PasswordUpdateTime: date(view.updatedAt),
    ExpirationTimestamp: date(view.expiresAt),
    Source: view.source,
    DecryptionStatus: view.decryptionStatus,
    AuthorizedDecryptor: view.authorizedDecryptor,
  };
}

export class GetLapsADPasswordCmdlet implements ICmdlet {
  readonly name = 'get-lapsadpassword';
  readonly displayName = 'Get-LapsADPassword';
  readonly aliases = [] as const;
  readonly parameters = ['Identity', 'AsPlainText', 'IncludeHistory', 'Credential', 'DecryptionCredential', 'DomainController', 'Domain'] as const;

  execute(ctx: CmdletContext): PSValue {
    const laps = requireLaps(ctx, this.displayName);
    const credential = namedCredential(ctx, 'credential');
    return (identitiesOf(ctx, this.displayName) ?? []).flatMap(identity => {
      const views = collect(ctx, this.displayName, laps.readPassword(identity, { includeHistory: ctx.named['includehistory'] === true, credential }));
      return (views ?? []).map(view => passwordToPSObject(view, ctx.named['asplaintext'] === true));
    }) as PSValue;
  }
}

export class InvokeLapsPolicyProcessingCmdlet implements ICmdlet {
  readonly name = 'invoke-lapspolicyprocessing';
  readonly displayName = 'Invoke-LapsPolicyProcessing';
  readonly aliases = [] as const;
  readonly parameters = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const failure = requireLaps(ctx, this.displayName).processPolicy(false);
    if (failure !== '') ctx.emitError(`${this.displayName}: ${failure}`);
    return null;
  }
}

export class ResetLapsPasswordCmdlet implements ICmdlet {
  readonly name = 'reset-lapspassword';
  readonly displayName = 'Reset-LapsPassword';
  readonly aliases = [] as const;
  readonly parameters = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const failure = requireLaps(ctx, this.displayName).processPolicy(true);
    if (failure !== '') ctx.emitError(`${this.displayName}: ${failure}`);
    return null;
  }
}
