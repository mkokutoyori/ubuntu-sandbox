import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import type { IVpnProvider } from '@/powershell/providers/PSProviders';
import {
  remoteCimRefusal, fail, missingParameter, asList, boundBoolean, isSwitch, choiceOf, notInSet, AMBIGUOUS_PARAMETER_SET,
} from '../cimCommon';
import { mayProceed } from '../confirmation';
import {
  VPN_AUTHENTICATION_METHODS, VPN_ENCRYPTION_LEVELS, VPN_TUNNEL_TYPES, PHONEBOOK_ENTRY_NOT_FOUND,
  VPN_AUTHENTICATION_TRANSFORMS, VPN_CIPHER_TRANSFORMS, VPN_DH_GROUPS, VPN_ENCRYPTION_METHODS,
  VPN_INTEGRITY_CHECK_METHODS, VPN_PFS_GROUPS,
  authenticationDisplay, l2tpIPsecAuthOf, routeNextHop,
  type PhonebookScope, type VpnAuthenticationMethod, type VpnConnectionRoute, type VpnEntrySettings, type VpnPhonebookEntry,
  type VpnIpsecPolicy,
} from '@/network/devices/windows/vpnPhonebook';

const CIM_COMMON = ['CimSession', 'ThrottleLimit', 'AsJob'] as const;
const CHANGE_COMMON = [...CIM_COMMON, 'WhatIf', 'Confirm'] as const;
const SERVER_ADDRESS_NAMES = ['serveraddress', 'servername', 'defaultserver'] as const;

function vpn(ctx: CmdletContext, cmdlet: string): IVpnProvider {
  if (!ctx.providers.vpn) throw new PSRuntimeError(commandNotFoundMessage(cmdlet));
  return ctx.providers.vpn;
}

function scopeOf(ctx: CmdletContext, provider: IVpnProvider): PhonebookScope {
  return { allUserConnection: isSwitch(ctx.named['alluserconnection']), user: provider.currentUser() };
}

function connectionObject(entry: VpnPhonebookEntry): Record<string, PSValue> {
  return {
    Name: entry.name,
    ServerAddress: entry.serverAddress,
    AllUserConnection: entry.allUserConnection,
    Guid: entry.guid,
    TunnelType: entry.tunnelType,
    AuthenticationMethod: entry.authenticationMethod.map(authenticationDisplay),
    EncryptionLevel: entry.encryptionLevel,
    L2tpIPsecAuth: l2tpIPsecAuthOf(entry),
    UseWinlogonCredential: entry.useWinlogonCredential,
    EapConfigXmlStream: entry.eapConfigXml === null ? null : '#document',
    ConnectionStatus: entry.connectionStatus,
    NapState: 'NotConnected',
    RememberCredential: entry.rememberCredential,
    SplitTunneling: entry.splitTunneling,
    DnsSuffix: entry.dnsSuffix,
    IdleDisconnectSeconds: entry.idleDisconnectSeconds,
  };
}

function routeObject(connection: string, route: VpnConnectionRoute): Record<string, PSValue> {
  return {
    DestinationPrefix: route.destination.text,
    InterfaceIndex: null,
    InterfaceAlias: connection,
    AddressFamily: route.destination.family,
    NextHop: routeNextHop(route),
    Publish: 0,
    RouteMetric: route.routeMetric,
    PolicyStore: null,
  };
}

function named(ctx: CmdletContext, names: readonly string[]): PSValue | undefined {
  for (const name of names) if (ctx.named[name] !== undefined) return ctx.named[name];
  return undefined;
}

function nameArgument(ctx: CmdletContext): string | undefined {
  const raw = ctx.named['name'] ?? ctx.positional[0];
  return raw === undefined || raw === null ? undefined : psValueToString(raw);
}

function authenticationMethods(ctx: CmdletContext, cmdlet: string): VpnAuthenticationMethod[] | undefined | null {
  const given = asList(ctx.named['authenticationmethod']);
  if (given === undefined) return undefined;
  const methods: VpnAuthenticationMethod[] = [];
  for (const word of given) {
    const method = VPN_AUTHENTICATION_METHODS.find(value => value.toLowerCase() === word.toLowerCase());
    if (method === undefined) {
      fail(ctx, cmdlet, notInSet('AuthenticationMethod', word, VPN_AUTHENTICATION_METHODS));
      return null;
    }
    methods.push(method);
  }
  return methods;
}

function idleDisconnectSeconds(ctx: CmdletContext, cmdlet: string): number | undefined | null {
  const raw = ctx.named['idledisconnectseconds'];
  if (raw === undefined || raw === null) return undefined;
  const text = psValueToString(raw).trim();
  if (/^\d+$/.test(text) && Number(text) <= 0xffffffff) return Number(text);
  fail(ctx, cmdlet, `Cannot process argument transformation on parameter 'IdleDisconnectSeconds'. Cannot convert value "${text}" to type "System.UInt32".`);
  return null;
}

function settingsFrom(ctx: CmdletContext, cmdlet: string, flag: (name: string) => boolean | undefined): VpnEntrySettings | null {
  const tunnelType = choiceOf(ctx, cmdlet, 'TunnelType', VPN_TUNNEL_TYPES);
  if (tunnelType === null) return null;
  const encryptionLevel = choiceOf(ctx, cmdlet, 'EncryptionLevel', VPN_ENCRYPTION_LEVELS);
  if (encryptionLevel === null) return null;
  const authenticationMethod = authenticationMethods(ctx, cmdlet);
  if (authenticationMethod === null) return null;
  const idle = idleDisconnectSeconds(ctx, cmdlet);
  if (idle === null) return null;
  const server = named(ctx, SERVER_ADDRESS_NAMES);
  const text = (key: string): string | undefined => (ctx.named[key] === undefined || ctx.named[key] === null ? undefined : psValueToString(ctx.named[key]));
  return {
    serverAddress: server === undefined || server === null ? undefined : psValueToString(server),
    tunnelType,
    encryptionLevel,
    authenticationMethod,
    l2tpPsk: text('l2tppsk'),
    eapConfigXml: text('eapconfigxmlstream'),
    useWinlogonCredential: flag('usewinlogoncredential'),
    rememberCredential: flag('remembercredential'),
    splitTunneling: flag('splittunneling'),
    dnsSuffix: text('dnssuffix'),
    idleDisconnectSeconds: idle,
  };
}

function emitOutcomeWarning(ctx: CmdletContext, warning: string | undefined): void {
  if (warning !== undefined) ctx.emitWarning(warning);
}

export class AddVpnConnectionCmdlet implements ICmdlet {
  readonly name = 'add-vpnconnection';
  readonly displayName = 'Add-VpnConnection';
  readonly aliases = [] as const;
  readonly module = 'VpnClient';
  readonly description = 'Adds a VPN connection to the Connection Manager phone book.';
  readonly parameters = ['Name', 'ServerAddress', 'ServerName', 'DefaultServer', 'TunnelType', 'L2tpPsk', 'EapConfigXmlStream',
    'AuthenticationMethod', 'EncryptionLevel', 'AllUserConnection', 'RememberCredential', 'SplitTunneling', 'Force', 'PassThru',
    'UseWinlogonCredential', 'DnsSuffix', 'IdleDisconnectSeconds', ...CHANGE_COMMON] as const;
  readonly closedParameterSet = true as const;
  readonly switchParameters = ['AllUserConnection', 'RememberCredential', 'SplitTunneling', 'Force', 'PassThru', 'UseWinlogonCredential'] as const;
  readonly supportsShouldProcess = true as const;

  whatIfTarget(ctx: CmdletContext): string {
    return nameArgument(ctx) ?? '';
  }

  execute(ctx: CmdletContext): PSValue {
    const provider = vpn(ctx, this.displayName);
    const remote = remoteCimRefusal(ctx, this.displayName);
    if (remote !== null) { ctx.emitError(remote); return null; }
    const name = nameArgument(ctx);
    if (name === undefined || name === '') return missingParameter(ctx, this.displayName, 'Name');
    const server = named(ctx, SERVER_ADDRESS_NAMES) ?? ctx.positional[1];
    if (server === undefined || server === null || psValueToString(server) === '') {
      return missingParameter(ctx, this.displayName, 'ServerAddress');
    }
    const settings = settingsFrom(ctx, this.displayName, (key) => (ctx.named[key] === undefined ? undefined : isSwitch(ctx.named[key])));
    if (settings === null) return null;
    const outcome = provider.phonebook().add(scopeOf(ctx, provider), name, { ...settings, serverAddress: psValueToString(server) });
    if (outcome.ok === false) return fail(ctx, this.displayName, outcome.error);
    emitOutcomeWarning(ctx, outcome.warning);
    return isSwitch(ctx.named['passthru']) ? connectionObject(outcome.value) : null;
  }
}

export class GetVpnConnectionCmdlet implements ICmdlet {
  readonly name = 'get-vpnconnection';
  readonly displayName = 'Get-VpnConnection';
  readonly aliases = [] as const;
  readonly module = 'VpnClient';
  readonly description = 'Retrieves the specified VPN connection profile information.';
  readonly parameters = ['Name', 'AllUserConnection', ...CIM_COMMON] as const;
  readonly closedParameterSet = true as const;
  readonly switchParameters = ['AllUserConnection'] as const;

  execute(ctx: CmdletContext): PSValue {
    const provider = vpn(ctx, this.displayName);
    const remote = remoteCimRefusal(ctx, this.displayName);
    if (remote !== null) { ctx.emitError(remote); return null; }
    const scope = scopeOf(ctx, provider);
    const names = asList(ctx.named['name'] ?? ctx.positional[0]);
    if (names === undefined) return provider.phonebook().entries(scope).map(connectionObject) as PSValue;
    const found: Record<string, PSValue>[] = [];
    for (const name of names) {
      const entry = provider.phonebook().find(scope, name);
      if (entry === undefined) fail(ctx, this.displayName, PHONEBOOK_ENTRY_NOT_FOUND);
      else found.push(connectionObject(entry));
    }
    return found as PSValue;
  }
}

export class SetVpnConnectionCmdlet implements ICmdlet {
  readonly name = 'set-vpnconnection';
  readonly displayName = 'Set-VpnConnection';
  readonly aliases = [] as const;
  readonly module = 'VpnClient';
  readonly description = 'Changes the configuration settings of an existing VPN connection profile.';
  readonly parameters = ['Name', 'ServerAddress', 'ServerName', 'DefaultServer', 'SplitTunneling', 'RememberCredential', 'TunnelType',
    'L2tpPsk', 'AuthenticationMethod', 'EapConfigXmlStream', 'UseWinlogonCredential', 'EncryptionLevel', 'AllUserConnection',
    'PassThru', 'Force', 'IdleDisconnectSeconds', 'DnsSuffix', ...CHANGE_COMMON] as const;
  readonly booleanParameters = ['RememberCredential', 'SplitTunneling', 'UseWinlogonCredential'] as const;
  readonly closedParameterSet = true as const;
  readonly switchParameters = ['AllUserConnection', 'PassThru', 'Force'] as const;
  readonly supportsShouldProcess = true as const;

  whatIfTarget(ctx: CmdletContext): string {
    return nameArgument(ctx) ?? '';
  }

  execute(ctx: CmdletContext): PSValue {
    const provider = vpn(ctx, this.displayName);
    const remote = remoteCimRefusal(ctx, this.displayName);
    if (remote !== null) { ctx.emitError(remote); return null; }
    const name = nameArgument(ctx);
    if (name === undefined || name === '') return missingParameter(ctx, this.displayName, 'Name');
    const settings = settingsFrom(ctx, this.displayName, (key) => boundBoolean(ctx.named[key]));
    if (settings === null) return null;
    const outcome = provider.phonebook().update(scopeOf(ctx, provider), name, settings);
    if (outcome.ok === false) return fail(ctx, this.displayName, outcome.error);
    emitOutcomeWarning(ctx, outcome.warning);
    return isSwitch(ctx.named['passthru']) ? connectionObject(outcome.value) : null;
  }
}

export class RemoveVpnConnectionCmdlet implements ICmdlet {
  readonly name = 'remove-vpnconnection';
  readonly displayName = 'Remove-VpnConnection';
  readonly aliases = [] as const;
  readonly module = 'VpnClient';
  readonly description = 'Removes a VPN connection profile.';
  readonly parameters = ['Name', 'Force', 'PassThru', 'AllUserConnection', ...CHANGE_COMMON] as const;
  readonly closedParameterSet = true as const;
  readonly switchParameters = ['Force', 'PassThru', 'AllUserConnection'] as const;
  readonly supportsShouldProcess = true as const;

  whatIfTarget(ctx: CmdletContext): string {
    return (asList(ctx.named['name'] ?? ctx.positional[0]) ?? []).join(', ');
  }

  execute(ctx: CmdletContext): PSValue {
    const provider = vpn(ctx, this.displayName);
    const remote = remoteCimRefusal(ctx, this.displayName);
    if (remote !== null) { ctx.emitError(remote); return null; }
    const names = asList(ctx.named['name'] ?? ctx.positional[0]);
    if (names === undefined || names.length === 0) return missingParameter(ctx, this.displayName, 'Name');
    if (!isSwitch(ctx.named['force']) && !mayProceed(ctx, this.displayName, 'High')) return null;
    const scope = scopeOf(ctx, provider);
    const removed: Record<string, PSValue>[] = [];
    for (const name of names) {
      const outcome = provider.phonebook().remove(scope, name);
      if (outcome.ok === false) fail(ctx, this.displayName, outcome.error);
      else removed.push(connectionObject(outcome.value));
    }
    return isSwitch(ctx.named['passthru']) ? removed as PSValue : null;
  }
}

export class AddVpnConnectionRouteCmdlet implements ICmdlet {
  readonly name = 'add-vpnconnectionroute';
  readonly displayName = 'Add-VpnConnectionRoute';
  readonly aliases = [] as const;
  readonly module = 'VpnClient';
  readonly description = 'Adds a route to a VPN connection.';
  readonly parameters = ['ConnectionName', 'DestinationPrefix', 'RouteMetric', 'PassThru', 'AllUserConnection', ...CHANGE_COMMON] as const;
  readonly closedParameterSet = true as const;
  readonly switchParameters = ['PassThru', 'AllUserConnection'] as const;
  readonly supportsShouldProcess = true as const;

  whatIfTarget(ctx: CmdletContext): string {
    return psValueToString(ctx.named['connectionname'] ?? ctx.positional[0] ?? '');
  }

  execute(ctx: CmdletContext): PSValue {
    const provider = vpn(ctx, this.displayName);
    const remote = remoteCimRefusal(ctx, this.displayName);
    if (remote !== null) { ctx.emitError(remote); return null; }
    const connection = ctx.named['connectionname'] ?? ctx.positional[0];
    if (connection === undefined || connection === null) return missingParameter(ctx, this.displayName, 'ConnectionName');
    const prefix = ctx.named['destinationprefix'] ?? ctx.positional[1];
    if (prefix === undefined || prefix === null) return missingParameter(ctx, this.displayName, 'DestinationPrefix');
    const metricRaw = ctx.named['routemetric'] ?? ctx.positional[2];
    const metricText = metricRaw === undefined || metricRaw === null ? '1' : psValueToString(metricRaw).trim();
    if (!/^\d+$/.test(metricText) || Number(metricText) > 0xffffffff) {
      return fail(ctx, this.displayName, `Cannot process argument transformation on parameter 'RouteMetric'. Cannot convert value "${metricText}" to type "System.UInt32".`);
    }
    const name = psValueToString(connection);
    const outcome = provider.phonebook().addRoute(scopeOf(ctx, provider), name, psValueToString(prefix), Number(metricText));
    if (outcome.ok === false) return fail(ctx, this.displayName, outcome.error);
    return isSwitch(ctx.named['passthru']) ? routeObject(provider.phonebook().find(scopeOf(ctx, provider), name)?.name ?? name, outcome.value) : null;
  }
}

export class RemoveVpnConnectionRouteCmdlet implements ICmdlet {
  readonly name = 'remove-vpnconnectionroute';
  readonly displayName = 'Remove-VpnConnectionRoute';
  readonly aliases = [] as const;
  readonly module = 'VpnClient';
  readonly description = 'Removes a route from a VPN connection.';
  readonly parameters = ['ConnectionName', 'DestinationPrefix', 'AllUserConnection', 'PassThru', ...CHANGE_COMMON] as const;
  readonly closedParameterSet = true as const;
  readonly switchParameters = ['AllUserConnection', 'PassThru'] as const;
  readonly supportsShouldProcess = true as const;

  whatIfTarget(ctx: CmdletContext): string {
    return psValueToString(ctx.named['connectionname'] ?? ctx.positional[0] ?? '');
  }

  execute(ctx: CmdletContext): PSValue {
    const provider = vpn(ctx, this.displayName);
    const remote = remoteCimRefusal(ctx, this.displayName);
    if (remote !== null) { ctx.emitError(remote); return null; }
    const connection = ctx.named['connectionname'] ?? ctx.positional[0];
    if (connection === undefined || connection === null) return missingParameter(ctx, this.displayName, 'ConnectionName');
    const prefix = ctx.named['destinationprefix'] ?? ctx.positional[1];
    if (prefix === undefined || prefix === null) return missingParameter(ctx, this.displayName, 'DestinationPrefix');
    const name = psValueToString(connection);
    const outcome = provider.phonebook().removeRoute(scopeOf(ctx, provider), name, psValueToString(prefix));
    if (outcome.ok === false) return fail(ctx, this.displayName, outcome.error);
    return isSwitch(ctx.named['passthru']) ? routeObject(provider.phonebook().find(scopeOf(ctx, provider), name)?.name ?? name, outcome.value) : null;
  }
}

const IPSEC_POLICY_PARAMETERS = [
  { parameter: 'AuthenticationTransformConstants', position: 1, values: VPN_AUTHENTICATION_TRANSFORMS },
  { parameter: 'CipherTransformConstants', position: 2, values: VPN_CIPHER_TRANSFORMS },
  { parameter: 'DHGroup', position: 3, values: VPN_DH_GROUPS },
  { parameter: 'EncryptionMethod', position: 4, values: VPN_ENCRYPTION_METHODS },
  { parameter: 'IntegrityCheckMethod', position: 5, values: VPN_INTEGRITY_CHECK_METHODS },
  { parameter: 'PfsGroup', position: 6, values: VPN_PFS_GROUPS },
] as const;

function ipsecPolicyObject(policy: VpnIpsecPolicy): Record<string, PSValue> {
  return {
    AuthenticationTransformConstants: policy.authenticationTransformConstants,
    CipherTransformConstants: policy.cipherTransformConstants,
    DHGroup: policy.dhGroup,
    IntegrityCheckMethod: policy.integrityCheckMethod,
    PfsGroup: policy.pfsGroup,
    EncryptionMethod: policy.encryptionMethod,
  };
}

export class SetVpnConnectionIPsecConfigurationCmdlet implements ICmdlet {
  readonly name = 'set-vpnconnectionipsecconfiguration';
  readonly displayName = 'Set-VpnConnectionIPsecConfiguration';
  readonly aliases = [] as const;
  readonly module = 'VpnClient';
  readonly description = 'Sets the IPsec parameters of a VPN connection.';
  readonly parameters = ['ConnectionName', 'Name', 'AuthenticationTransformConstants', 'CipherTransformConstants', 'EncryptionMethod',
    'IntegrityCheckMethod', 'PfsGroup', 'DHGroup', 'PassThru', 'Force', 'AllUserConnection', 'RevertToDefault', ...CHANGE_COMMON] as const;
  readonly closedParameterSet = true as const;
  readonly switchParameters = ['PassThru', 'Force', 'AllUserConnection', 'RevertToDefault'] as const;
  readonly supportsShouldProcess = true as const;

  whatIfTarget(ctx: CmdletContext): string {
    return psValueToString(ctx.named['connectionname'] ?? ctx.named['name'] ?? ctx.positional[0] ?? '');
  }

  execute(ctx: CmdletContext): PSValue {
    const provider = vpn(ctx, this.displayName);
    const remote = remoteCimRefusal(ctx, this.displayName);
    if (remote !== null) { ctx.emitError(remote); return null; }
    const connection = ctx.named['connectionname'] ?? ctx.named['name'] ?? ctx.positional[0];
    if (connection === undefined || connection === null) return missingParameter(ctx, this.displayName, 'ConnectionName');
    const given = IPSEC_POLICY_PARAMETERS.map(({ parameter, position }) => ctx.named[parameter.toLowerCase()] ?? ctx.positional[position]);
    const revert = isSwitch(ctx.named['reverttodefault']);
    const anyGiven = given.some(value => value !== undefined && value !== null);
    if (revert === anyGiven || (revert && isSwitch(ctx.named['passthru']))) return fail(ctx, this.displayName, AMBIGUOUS_PARAMETER_SET);
    let policy: VpnIpsecPolicy | null = null;
    if (!revert) {
      const missing = IPSEC_POLICY_PARAMETERS.filter((_, index) => given[index] === undefined || given[index] === null);
      if (missing.length > 0) return missingParameter(ctx, this.displayName, missing.map(entry => entry.parameter).join(' '));
      const chosen: string[] = [];
      for (const [index, { parameter, values }] of IPSEC_POLICY_PARAMETERS.entries()) {
        const text = psValueToString(given[index] ?? '');
        const value = (values as readonly string[]).find(candidate => candidate.toLowerCase() === text.toLowerCase());
        if (value === undefined) return fail(ctx, this.displayName, notInSet(parameter, text, values));
        chosen.push(value);
      }
      policy = {
        authenticationTransformConstants: chosen[0] as VpnIpsecPolicy['authenticationTransformConstants'],
        cipherTransformConstants: chosen[1] as VpnIpsecPolicy['cipherTransformConstants'],
        dhGroup: chosen[2] as VpnIpsecPolicy['dhGroup'],
        encryptionMethod: chosen[3] as VpnIpsecPolicy['encryptionMethod'],
        integrityCheckMethod: chosen[4] as VpnIpsecPolicy['integrityCheckMethod'],
        pfsGroup: chosen[5] as VpnIpsecPolicy['pfsGroup'],
      };
    }
    if (!isSwitch(ctx.named['force']) && !mayProceed(ctx, this.displayName, 'High')) return null;
    const outcome = provider.phonebook().setIpsecPolicy(scopeOf(ctx, provider), psValueToString(connection), policy);
    if (outcome.ok === false) return fail(ctx, this.displayName, outcome.error);
    return policy !== null && isSwitch(ctx.named['passthru']) ? ipsecPolicyObject(policy) : null;
  }
}
