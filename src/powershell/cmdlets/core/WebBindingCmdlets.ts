import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { IIisProvider } from '@/powershell/providers/PSProviders';
import { psValueToString, withTypeName } from '@/powershell/runtime/PSExpansion';
import { withMethods } from '@/powershell/runtime/objectMethods';
import { calling } from '@/powershell/runtime/SocketObjects';
import {
  bindingInformation, defaultBinding, parseBinding, sameEndpoint, type IisBinding, type IisProtocol,
} from '@/network/devices/windows/server/iis/IisBindings';
import { requireIis } from './requireIis';

const BINDING_TYPE = 'Microsoft.IIs.PowerShell.Framework.ConfigurationElement#bindings#binding';
const PERSONAL_STORE = 'my';
const CERTIFICATE_IN_PLACE = 'Cannot create a file when that file already exists. (Exception from HRESULT: 0x800700B7)';

interface SiteBinding { readonly siteName: string; readonly siteId: number; readonly binding: IisBinding }

const textOf = (ctx: CmdletContext, parameter: string): string | undefined => (
  ctx.named[parameter] === undefined ? undefined : psValueToString(ctx.named[parameter]));

const protocolOf = (text: string): IisProtocol | null => (['http', 'https'] as const).find(known => known === text.toLowerCase()) ?? null;

export function requestedBinding(ctx: CmdletContext, cmdletName: string, protocol: IisProtocol): IisBinding | null {
  const requested = [textOf(ctx, 'ipaddress') ?? '*', textOf(ctx, 'port') ?? defaultBinding(protocol).port.value, textOf(ctx, 'hostheader') ?? ''].join(':');
  const binding = parseBinding({ protocol, bindingInformation: requested });
  if (binding === null) ctx.emitError(`${cmdletName} : Invalid binding information '${requested}'.`);
  return binding;
}

function siteBindings(iis: IIisProvider): SiteBinding[] {
  return iis.listWebsites().flatMap(site => site.bindings.flatMap((info) => {
    const binding = parseBinding(info);
    return binding === null ? [] : [{ siteName: site.name, siteId: site.id, binding }];
  }));
}

function selected(ctx: CmdletContext, iis: IIisProvider): SiteBinding[] {
  const name = textOf(ctx, 'name') ?? (ctx.positional[0] === undefined ? undefined : psValueToString(ctx.positional[0]));
  const criteria: ReadonlyArray<readonly [string | undefined, (entry: SiteBinding) => string]> = [
    [name, entry => entry.siteName],
    [textOf(ctx, 'protocol'), entry => entry.binding.protocol],
    [textOf(ctx, 'bindinginformation'), entry => bindingInformation(entry.binding)],
    [textOf(ctx, 'ipaddress'), entry => entry.binding.address?.toString() ?? '*'],
    [textOf(ctx, 'port'), entry => String(entry.binding.port.value)],
    [textOf(ctx, 'hostheader'), entry => entry.binding.hostHeader],
  ];
  return siteBindings(iis).filter(entry => criteria.every(([wanted, read]) => wanted === undefined || read(entry).toLowerCase() === wanted.toLowerCase()));
}

function attachCertificate(iis: IIisProvider, { siteName, binding }: SiteBinding, thumbprint: string, store: string): null {
  const failing = (message: string) => calling('AddSslCertificate', 2, message);
  const current = siteBindings(iis).find(entry => entry.siteName === siteName && sameEndpoint(entry.binding, binding));
  if (current !== undefined && current.binding.certificateHash !== '') throw failing(CERTIFICATE_IN_PLACE);
  const result = iis.assignCertificate(siteName, binding, store.toLowerCase() === PERSONAL_STORE ? thumbprint : `${store}\\${thumbprint}`);
  if (!result.ok) throw failing(result.message);
  return null;
}

function bindingObject(iis: IIisProvider, entry: SiteBinding): PSValue {
  const { siteName, siteId, binding } = entry;
  return withMethods(withTypeName({
    protocol: binding.protocol,
    bindingInformation: bindingInformation(binding),
    certificateHash: binding.certificateHash,
    certificateStoreName: binding.certificateHash === '' ? '' : 'My',
    ItemXPath: `/system.applicationHost/sites/site[@name='${siteName}' and @id='${siteId}']`,
  }, BINDING_TYPE), {
    AddSslCertificate: (thumbprint, store) => attachCertificate(iis, entry, psValueToString(thumbprint), psValueToString(store)),
    RemoveSslCertificate: () => { iis.assignCertificate(siteName, binding, ''); return null; },
  });
}

function pipedBindings(ctx: CmdletContext, iis: IIisProvider): SiteBinding[] | null {
  const input = ctx.named['inputobject'] ?? ctx.pipeInput;
  if (input === null || input === undefined) return null;
  const records = (Array.isArray(input) ? input : [input]) as Array<Record<string, PSValue>>;
  return siteBindings(iis).filter(({ siteId, binding }) => records.some(record => (
    record.protocol === binding.protocol && record.bindingInformation === bindingInformation(binding)
    && String(record.ItemXPath).endsWith(`@id='${siteId}']`))));
}

class NewWebBindingCmdlet implements ICmdlet {
  readonly name = 'new-webbinding';
  readonly displayName = 'New-WebBinding';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Protocol', 'Port', 'IPAddress', 'HostHeader', 'Force'] as const;
  readonly switchParameters = ['Force'] as const;

  execute(ctx: CmdletContext): PSValue {
    const iis = requireIis(ctx, this.displayName);
    const siteName = psValueToString(ctx.named['name'] ?? ctx.positional[0] ?? '');
    if (siteName === '') {
      ctx.emitError('New-WebBinding : Cannot process command because of one or more missing mandatory parameters: Name.');
      return null;
    }
    const given = textOf(ctx, 'protocol') ?? 'http';
    const protocol = protocolOf(given);
    if (protocol === null) {
      ctx.emitError(`New-WebBinding : The protocol '${given}' is not served by this computer.`);
      return null;
    }
    const binding = requestedBinding(ctx, this.displayName, protocol);
    if (binding === null) return null;
    const result = iis.newBinding(siteName, binding);
    if (!result.ok) ctx.emitError(result.message);
    return null;
  }
}

class GetWebBindingCmdlet implements ICmdlet {
  readonly name = 'get-webbinding';
  readonly displayName = 'Get-WebBinding';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Protocol', 'Port', 'IPAddress', 'HostHeader'] as const;

  execute(ctx: CmdletContext): PSValue {
    const iis = requireIis(ctx, this.displayName);
    const found = selected(ctx, iis).map(entry => bindingObject(iis, entry));
    return found.length === 0 ? null : found.length === 1 ? found[0] : found;
  }
}

class RemoveWebBindingCmdlet implements ICmdlet {
  readonly name = 'remove-webbinding';
  readonly displayName = 'Remove-WebBinding';
  readonly aliases = [] as const;
  readonly parameters = ['Name', 'Protocol', 'BindingInformation', 'Port', 'IPAddress', 'HostHeader', 'InputObject', 'Confirm', 'WhatIf'] as const;

  execute(ctx: CmdletContext): PSValue {
    const iis = requireIis(ctx, this.displayName);
    for (const { siteName, binding } of pipedBindings(ctx, iis) ?? selected(ctx, iis)) iis.removeBinding(siteName, binding);
    return null;
  }
}

export function webBindingCmdlets(): ICmdlet[] {
  return [new NewWebBindingCmdlet(), new GetWebBindingCmdlet(), new RemoveWebBindingCmdlet()];
}
