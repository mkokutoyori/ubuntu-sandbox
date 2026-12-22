import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { IRemotingProvider, PSSessionEntry, RemoteConnectionRequest, RemoteRunspace } from '@/powershell/providers/PSProviders';
import { declaredAs, psValueToString } from '@/powershell/runtime/PSExpansion';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntimeError';
import { isPSCredential, getNetworkCredential, makePSCredential } from '@/powershell/credential/PSCredential';
import { DEFAULT_CREDENTIAL_CAPTION, DEFAULT_CREDENTIAL_MESSAGE } from '@/powershell/credential/CredentialRequest';
import { newErrorRecord } from '@/powershell/runtime/semantics/PSStreams';
import { wildcardMatches } from '@/powershell/runtime/PSWildcard';
import { NON_INTERACTIVE_HOST } from '../confirmation';

export interface ResolvedCredential {
  readonly username: string;
  readonly password: string;
}

const TROUBLESHOOTING = ' For more information, see the about_Remote_Troubleshooting Help topic.';
const TRANSPORT_EXCEPTION = 'System.Management.Automation.Remoting.PSRemotingTransportException';
const SESSION_TYPE = 'System.Management.Automation.Runspaces.PSSession';
const ELEVATION_NEEDED = 'Access is denied. To run this cmdlet, start PowerShell with the "Run as administrator" option.';
const CORE_ONLY_WARNING = 'PowerShell remoting has been enabled only for PowerShell Core configurations and does not affect Windows PowerShell remoting '
  + 'configurations. Run this cmdlet in Windows PowerShell to affect all PowerShell remoting configurations.';

const listOf = (value: PSValue | undefined): PSValue[] => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);

function askCredential(ctx: CmdletContext, caption: string, message: string, userName: string): ResolvedCredential {
  const answered = ctx.providers.remoting?.promptForCredential({ caption, message, userName }) ?? null;
  if (answered === null) throw new PSRuntimeError(NON_INTERACTIVE_HOST, 'System.Management.Automation.PSInvalidOperationException');
  return answered;
}

export function namedCredential(ctx: CmdletContext, key: string): ResolvedCredential | undefined {
  const raw = ctx.named[key];
  if (raw === undefined || raw === null) return undefined;
  if (isPSCredential(raw)) {
    const { userName, password } = getNetworkCredential(raw);
    return { username: userName, password };
  }
  const text = psValueToString(raw);
  if (text === '') return undefined;
  const separator = text.indexOf(':');
  return separator === -1
    ? askCredential(ctx, DEFAULT_CREDENTIAL_CAPTION, DEFAULT_CREDENTIAL_MESSAGE, text)
    : { username: text.slice(0, separator), password: text.slice(separator + 1) };
}

export function remotingOf(ctx: CmdletContext): IRemotingProvider {
  const { remoting } = ctx.providers;
  if (remoting === null || remoting === undefined) {
    throw new PSRuntimeError('WinRM cannot complete the operation in this context.', TRANSPORT_EXCEPTION);
  }
  return remoting;
}

export function connectionFailure(computerName: string, message: string): string {
  return `Connecting to remote server ${computerName} failed with the following error message : ${message}${TROUBLESHOOTING}`;
}

export function reportConnectionFailure(ctx: CmdletContext, computerName: string, message: string, activity: string): void {
  const record = newErrorRecord({
    message: `[${computerName}] ${connectionFailure(computerName, message)}`, exceptionType: TRANSPORT_EXCEPTION,
    fullyQualifiedErrorId: message === 'Access is denied.' ? 'AccessDenied,PSSessionStateBroken' : 'CannotConnect,PSSessionStateBroken',
    category: 'OpenError', activity, targetObject: computerName,
  });
  record.OriginInfo = { PSComputerName: computerName };
  ctx.emitErrorRecord(record);
}

export function connectionRequests(ctx: CmdletContext, computerNames: readonly string[]): RemoteConnectionRequest[] {
  const credential = namedCredential(ctx, 'credential');
  const options = ctx.named['sessionoption'] as Record<string, PSValue> | undefined;
  return computerNames.map(name => ({
    computerName: name === '.' ? 'localhost' : name,
    ...(credential === undefined ? {} : { credential }),
    useSsl: ctx.named['usessl'] === true,
    ...(ctx.named['port'] === undefined ? {} : { port: Number(psValueToString(ctx.named['port'])) }),
    skipCaCheck: options?.SkipCACheck === true,
    skipCnCheck: options?.SkipCNCheck === true,
  }));
}

export function sessionObject(entry: PSSessionEntry): PSValue {
  const { runspace } = entry;
  const session: Record<string, PSValue> = {
    ComputerType: 'RemoteMachine', ComputerName: runspace.computerName, ContainerId: null, VMName: null, VMId: null,
    ConfigurationName: 'Microsoft.PowerShell', InstanceId: runspace.instanceId, Id: entry.id, Name: entry.name, Transport: 'WSMan',
  };
  Object.defineProperty(session, 'State', { get: () => (runspace.isOpen() ? 'Opened' : 'Closed'), enumerable: true });
  Object.defineProperty(session, 'Availability', { get: () => (runspace.isOpen() ? 'Available' : 'None'), enumerable: true });
  declaredAs(session, SESSION_TYPE);
  Object.defineProperty(session, 'toString', { value: () => `[PSSession]${entry.name}`, enumerable: false });
  return session;
}

export function isSessionObject(value: PSValue): value is Record<string, PSValue> {
  return value !== null && typeof value === 'object' && (value as Record<string, PSValue>).__type__ === SESSION_TYPE;
}

export function sessionEntryOf(ctx: CmdletContext, value: PSValue): PSSessionEntry | null {
  if (!isSessionObject(value)) return null;
  return remotingOf(ctx).sessions().find(entry => entry.runspace.instanceId === value.InstanceId) ?? null;
}

export function sessionNotOpen(session: Record<string, PSValue>): string {
  return `Because the session state for session ${psValueToString(session.Name)}, ${psValueToString(session.InstanceId)}, `
    + `${psValueToString(session.ComputerName)} is not equal to Open, you cannot run a command in the session.  The session state is Closed.`;
}

function selectedSessions(ctx: CmdletContext): PSSessionEntry[] {
  const all = remotingOf(ctx).sessions();
  const matching = (key: string, test: (entry: PSSessionEntry, wanted: string) => boolean): PSSessionEntry[] | null => {
    const wanted = listOf(ctx.named[key]).map(psValueToString);
    return wanted.length === 0 ? null : all.filter(entry => wanted.some(value => test(entry, value)));
  };
  return matching('id', (entry, wanted) => String(entry.id) === wanted)
    ?? matching('instanceid', (entry, wanted) => entry.runspace.instanceId === wanted)
    ?? matching('name', (entry, wanted) => wildcardMatches(wanted, entry.name))
    ?? matching('computername', (entry, wanted) => wildcardMatches(wanted, entry.runspace.computerName))
    ?? [...all];
}

export class EnablePSRemotingCmdlet implements ICmdlet {
  readonly name = 'enable-psremoting';
  readonly displayName = 'Enable-PSRemoting';
  readonly parameters = ['Force', 'SkipNetworkProfileCheck'] as const;
  readonly switchParameters = ['Force', 'SkipNetworkProfileCheck'] as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const remoting = remotingOf(ctx);
    if (!remoting.winRmConfiguration().administrator) throw new PSRuntimeError(ELEVATION_NEEDED, 'System.InvalidOperationException');
    remoting.enablePSRemoting();
    ctx.emitWarning(CORE_ONLY_WARNING);
    return null;
  }
}

export class TestWSManCmdlet implements ICmdlet {
  readonly name = 'test-wsman';
  readonly displayName = 'Test-WSMan';
  readonly parameters = ['ComputerName', 'Authentication', 'UseSSL', 'Port', 'Credential'] as const;
  readonly switchParameters = ['UseSSL'] as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const remoting = remotingOf(ctx);
    const named = psValueToString(ctx.named['computername'] ?? ctx.positional[0] ?? '').trim();
    const target = named === '' || named === '.' ? 'localhost' : named;
    const port = ctx.named['port'] === undefined ? undefined : Number(psValueToString(ctx.named['port']));
    const refusal = remoting.identifyComputer(target, ctx.named['usessl'] === true, port);
    if (refusal === null) {
      return {
        wsmid: 'http://schemas.dmtf.org/wbem/wsman/identity/1/wsmanidentity.xsd',
        ProtocolVersion: 'http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd',
        ProductVendor: 'Microsoft Corporation',
        ProductVersion: 'OS: 0.0.0 SP: 0.0 Stack: 3.0',
      };
    }
    ctx.emitError(`<f:WSManFault xmlns:f="http://schemas.microsoft.com/wbem/wsman/1/wsmanfault" Code="${refusal.code}" `
      + `Machine="${remoting.localComputerName()}"><f:Message>${refusal.message} </f:Message></f:WSManFault>`);
    return null;
  }
}

export class GetWSManCredSSPCmdlet implements ICmdlet {
  readonly name = 'get-wsmancredssp';
  readonly displayName = 'Get-WSManCredSSP';
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const enabled = ctx.providers.remoting?.isLocalCredSSPEnabled() ?? false;
    ctx.emit(enabled
      ? 'The machine is configured to allow delegating fresh credentials to the following target(s): wsman/*'
      : 'The machine is not configured to allow delegating fresh credentials.');
    ctx.emit('This computer is not configured to receive credentials from a remote client computer.');
    return null;
  }
}

export class GetPSSessionConfigurationCmdlet implements ICmdlet {
  readonly name = 'get-pssessionconfiguration';
  readonly displayName = 'Get-PSSessionConfiguration';
  readonly parameters = ['Name', 'Force'] as const;
  readonly switchParameters = ['Force'] as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    if (!remotingOf(ctx).winRmConfiguration().administrator) throw new PSRuntimeError(ELEVATION_NEEDED, 'System.InvalidOperationException');
    const wanted = listOf(ctx.named['name'] ?? ctx.positional[0]).map(psValueToString);
    const known = ['PowerShell.7', 'PowerShell.7.6.0'].filter(name => wanted.length === 0 || wanted.some(pattern => wildcardMatches(pattern, name)));
    return known.map(name => ({
      Name: name, PSVersion: '7.6', StartupScript: '', RunAsUser: '',
      Permission: 'NT AUTHORITY\\INTERACTIVE AccessAllowed, BUILTIN\\Administrators AccessAllowed, BUILTIN\\Remote Management Users AccessAllowed',
    }));
  }
}

export class NewPSSessionOptionCmdlet implements ICmdlet {
  readonly name = 'new-pssessionoption';
  readonly displayName = 'New-PSSessionOption';
  readonly parameters = ['SkipCACheck', 'SkipCNCheck', 'SkipRevocationCheck'] as const;
  readonly switchParameters = ['SkipCACheck', 'SkipCNCheck', 'SkipRevocationCheck'] as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    return {
      SkipCACheck: ctx.named['skipcacheck'] === true, SkipCNCheck: ctx.named['skipcncheck'] === true,
      SkipRevocationCheck: ctx.named['skiprevocationcheck'] === true,
    };
  }
}

export class NewPSSessionCmdlet implements ICmdlet {
  readonly name = 'new-pssession';
  readonly displayName = 'New-PSSession';
  readonly parameters = ['ComputerName', 'Credential', 'Name', 'UseSSL', 'Port', 'SessionOption'] as const;
  readonly switchParameters = ['UseSSL'] as const;
  readonly aliases = ['nsn'] as const;

  execute(ctx: CmdletContext): PSValue {
    const remoting = remotingOf(ctx);
    const named = listOf(ctx.named['computername'] ?? ctx.positional[0] ?? ctx.pipeInput).map(psValueToString);
    const names = listOf(ctx.named['name']).map(psValueToString);
    const opened: PSValue[] = [];
    connectionRequests(ctx, named.length === 0 ? ['localhost'] : named).forEach((request, index) => {
      const outcome = remoting.openRunspace(request);
      if ('error' in outcome) reportConnectionFailure(ctx, request.computerName, outcome.error, 'New-PSSession');
      else opened.push(sessionObject(remoting.createSession(outcome, names[index])));
    });
    return opened.length === 1 ? opened[0] : opened;
  }
}

export class GetPSSessionCmdlet implements ICmdlet {
  readonly name = 'get-pssession';
  readonly displayName = 'Get-PSSession';
  readonly parameters = ['ComputerName', 'Name', 'Id', 'InstanceId'] as const;
  readonly aliases = ['gsn'] as const;

  execute(ctx: CmdletContext): PSValue {
    const found = selectedSessions(ctx).map(sessionObject);
    return found.length === 1 ? found[0] : found;
  }
}

export class RemovePSSessionCmdlet implements ICmdlet {
  readonly name = 'remove-pssession';
  readonly displayName = 'Remove-PSSession';
  readonly parameters = ['Session', 'ComputerName', 'Name', 'Id', 'InstanceId', 'WhatIf'] as const;
  readonly aliases = ['rsn'] as const;

  execute(ctx: CmdletContext): PSValue {
    const given = listOf(ctx.named['session'] ?? ctx.pipeInput ?? ctx.positional[0]);
    const direct = given.map(value => sessionEntryOf(ctx, value)).filter((entry): entry is PSSessionEntry => entry !== null);
    const byId = given.filter(value => !isSessionObject(value)).map(psValueToString);
    const selected = direct.length > 0 || given.some(isSessionObject) ? direct
      : byId.length > 0 ? remotingOf(ctx).sessions().filter(entry => byId.includes(String(entry.id)))
        : ['id', 'name', 'instanceid', 'computername'].some(key => ctx.named[key] !== undefined) ? selectedSessions(ctx) : [];
    for (const entry of [...selected]) {
      if (ctx.shouldProcess(entry.name, 'Remove')) remotingOf(ctx).removeSession(entry.runspace.instanceId);
    }
    return null;
  }
}

export class EnterPSSessionCmdlet implements ICmdlet {
  readonly name = 'enter-pssession';
  readonly displayName = 'Enter-PSSession';
  readonly parameters = ['ComputerName', 'Session', 'Credential', 'Name', 'Id', 'InstanceId', 'UseSSL', 'Port', 'SessionOption'] as const;
  readonly switchParameters = ['UseSSL'] as const;
  readonly aliases = ['etsn'] as const;

  execute(ctx: CmdletContext): PSValue {
    const existing = this.existingSession(ctx);
    if (existing !== null) {
      existing.enter(true);
      return null;
    }
    const computerName = psValueToString(ctx.named['computername'] ?? ctx.positional[0] ?? '').trim();
    if (computerName === '') {
      ctx.emitError("Cannot validate argument on parameter 'ComputerName'. The argument is null or empty. Provide an argument that is not null or empty, and then try the command again.");
      return null;
    }
    const [request] = connectionRequests(ctx, [computerName]);
    const outcome = remotingOf(ctx).openRunspace(request);
    if ('error' in outcome) ctx.emitError(connectionFailure(request.computerName, outcome.error));
    else outcome.enter(false);
    return null;
  }

  private existingSession(ctx: CmdletContext): RemoteRunspace | null {
    const given = ctx.named['session'] ?? (isSessionObject(ctx.positional[0] ?? null) ? ctx.positional[0] : undefined);
    if (given !== undefined) {
      const entry = sessionEntryOf(ctx, given);
      if (entry === null || !entry.runspace.isOpen()) throw new PSRuntimeError('Session must be open.', 'System.ArgumentException');
      return entry.runspace;
    }
    for (const [key, text] of [['id', 'The remote session with the session ID {0} is not available.'], ['name', 'The remote session with the name {0}  is not available.'],
      ['instanceid', 'The remote session with the runspace ID {0} is not available.']] as const) {
      if (ctx.named[key] === undefined) continue;
      const [entry] = selectedSessions(ctx);
      if (entry === undefined) throw new PSRuntimeError(text.replace('{0}', psValueToString(ctx.named[key])), 'System.ArgumentException');
      return entry.runspace;
    }
    return null;
  }
}

export class GetCredentialCmdlet implements ICmdlet {
  readonly name = 'get-credential';
  readonly displayName = 'Get-Credential';
  readonly parameters = ['Credential', 'UserName', 'Message', 'Title'] as const;
  readonly aliases = [] as const;

  execute(ctx: CmdletContext): PSValue {
    const given = ctx.named['credential'] ?? ctx.positional[0] ?? null;
    if (isPSCredential(given)) return given as unknown as PSValue;
    const caption = ctx.named['title'] === undefined ? DEFAULT_CREDENTIAL_CAPTION : psValueToString(ctx.named['title']);
    const message = ctx.named['message'] === undefined ? DEFAULT_CREDENTIAL_MESSAGE : psValueToString(ctx.named['message']);
    const { username, password } = askCredential(ctx, caption, message, psValueToString(ctx.named['username'] ?? given ?? ''));
    return makePSCredential(username, password) as unknown as PSValue;
  }
}
