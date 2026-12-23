import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { declaredAs, psValueToString } from '@/powershell/runtime/PSExpansion';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntimeError';
import { shouldContinue } from '../confirmation';
import { pathNotFound } from './ProviderFailures';
import { isWinRmContainer, winRmNodeAt, type WinRmContainer, type WinRmNode } from '@/network/devices/windows/WinRmConfigTree';

const WSMAN_PATH = /^(?:Microsoft\.WSMan\.Management\\)?WSMan::?[\\/]*(.*)$/i;
const PROVIDER_PREFIX = 'Microsoft.WSMan.Management\\WSMan::';
const ELEVATION_NEEDED = 'Access is denied. You need to run this cmdlet from an elevated process.';
const SERVICE_NOT_STARTED = 'This command cannot be executed because the WinRM Service is not started.';
const START_SERVICE_CAPTION = 'Start WinRM Service';
const START_SERVICE_QUERY = 'WinRM service is not started currently. Running this command will start the WinRM service.\n\nDo you want to continue?';
const SECURITY_CAPTION = 'WinRM Security Configuration.';
const TRUSTED_HOSTS_QUERY = 'This command modifies the TrustedHosts list for the WinRM client. The computers in the TrustedHosts list might not be authenticated. '
  + 'The client might send credential information to these computers. Are you sure that you want to modify this list?';
const ROOT_SDDL_QUERY = 'This command modifies the RootSDDL setting for the WinRM service.  The RootSDDL stores the default security settings for any WinRM '
  + 'securable resource that does not specify its own SDDL. Changing the SDDL might affect security for many WinRM resources. '
  + 'Are you sure that you want to modify these default security settings?';
const LISTENER_CAPTION = 'Creates a new Listener item.';
const LISTENER_QUERY = 'This command creates a new Listener item.\n\nDo you want to continue?';
const NO_CHANGE = 'This command cannot set the input value because these values are Primary keys or Container items of the resource object. '
  + 'Change the input value and Run your command.';
const SET_NOT_SUPPORTED = 'This command cannot be used in the current path because this cmdlet is not supported at this level of Provider path.';
const NEW_NOT_SUPPORTED = 'This command cannot be used in the current path because New-Item is not supported at this level of Provider path.';
const REMOVE_NOT_SUPPORTED = 'This command cannot be used in the current path because Remove-Item is not supported at this level of Provider path.';
const ELEMENT = 'Microsoft.WSMan.Management.WSManConfig';

export const isWsmanPath = (path: string): boolean => WSMAN_PATH.test(path);

function segmentsOf(path: string): string[] {
  return (WSMAN_PATH.exec(path)?.[1] ?? '').split(/[\\/]+/).filter(segment => segment !== '');
}

function refuse(message: string): PSRuntimeError {
  return new PSRuntimeError(message, 'System.InvalidOperationException');
}

function openedRoot(ctx: CmdletContext, force: boolean): WinRmContainer {
  const remoting = ctx.providers.remoting;
  if (remoting === null || remoting === undefined) throw refuse(SERVICE_NOT_STARTED);
  const configuration = remoting.winRmConfiguration();
  if (!configuration.administrator) throw refuse(ELEVATION_NEEDED);
  if (!configuration.serviceRunning) {
    if (!force && !shouldContinue(ctx, START_SERVICE_CAPTION, START_SERVICE_QUERY)) throw refuse(SERVICE_NOT_STARTED);
    remoting.startWinRmService();
  }
  return { name: '', children: [remoting.winRmConfiguration().root] };
}

function wsmanItem(node: WinRmNode, parent: readonly string[]): PSValue {
  const located = [...parent, node.name].join('\\');
  const container = isWinRmContainer(node);
  const members: Record<string, PSValue> = {
    PSPath: `${PROVIDER_PREFIX}${located}`,
    PSParentPath: parent.length === 0 ? '' : `${PROVIDER_PREFIX}${parent.join('\\')}`,
    PSChildName: node.name,
    PSDrive: 'WSMan',
    PSProvider: 'Microsoft.WSMan.Management\\WSMan',
    PSIsContainer: container,
    TypeNameOfElement: container ? 'Container' : 'System.String',
  };
  const shown: Record<string, PSValue> = container
    ? { Keys: Object.entries(node.keys ?? {}).map(([name, value]) => `${name}=${value}`), Name: node.name, Type: 'Container' }
    : { Name: node.name, SourceOfValue: null, Type: 'System.String', Value: node.value };
  for (const [name, value] of Object.entries(members)) Object.defineProperty(shown, name, { value, enumerable: false, configurable: true });
  const type = container ? `${ELEMENT}ContainerElement${parent.length === 0 ? '#ComputerLevel' : ''}` : `${ELEMENT}LeafElement`;
  declaredAs(shown, type);
  return shown;
}

export function wsmanItemExists(ctx: CmdletContext, path: string): boolean {
  return winRmNodeAt(openedRoot(ctx, false), segmentsOf(path)) !== null;
}

export function getWsmanItem(ctx: CmdletContext, path: string): PSValue {
  const segments = segmentsOf(path);
  const node = winRmNodeAt(openedRoot(ctx, ctx.named['force'] === true), segments);
  if (node === null || segments.length === 0) {
    ctx.emitFailure(pathNotFound(path));
    return null;
  }
  return wsmanItem(node, segments.slice(0, -1));
}

export function listWsmanItems(ctx: CmdletContext, path: string): PSValue {
  const segments = segmentsOf(path);
  const recurse = ctx.named['recurse'] === true;
  const node = winRmNodeAt(openedRoot(ctx, ctx.named['force'] === true), segments);
  if (node === null) {
    ctx.emitFailure(pathNotFound(path));
    return null;
  }
  if (!isWinRmContainer(node)) return wsmanItem(node, segments.slice(0, -1));
  const listed = (container: WinRmContainer, at: readonly string[]): PSValue[] => container.children.flatMap(child => [
    wsmanItem(child, at), ...(recurse && isWinRmContainer(child) ? listed(child, [...at, child.name]) : []),
  ]);
  return listed(node, segments);
}

function securityQuery(name: string): string | null {
  if (name === 'TrustedHosts') return TRUSTED_HOSTS_QUERY;
  return name === 'RootSDDL' ? ROOT_SDDL_QUERY : null;
}

function concatenated(current: string, added: string): string {
  const known = current.split(',').map(entry => entry.trim()).filter(entry => entry !== '');
  const fresh = added.split(',').map(entry => entry.trim())
    .filter(entry => entry !== '' && !known.some(host => host.toLowerCase() === entry.toLowerCase()));
  return [...known, ...fresh].join(',');
}

export function setWsmanItem(ctx: CmdletContext, path: string, value: PSValue): PSValue {
  const segments = segmentsOf(path);
  const force = ctx.named['force'] === true;
  if (segments.length < 2) throw refuse(SET_NOT_SUPPORTED);
  if (Array.isArray(value)) {
    throw refuse("Cannot convert 'System.Object[]' to the type 'System.String' required by the parameter. Specified method is not supported.");
  }
  const text = psValueToString(value);
  if (!ctx.shouldProcess(`WinRM configuration setting "${segments.join('\\')}" to update the value to "${text}"`, 'Set-Item')) return null;
  const node = winRmNodeAt(openedRoot(ctx, force), segments);
  if (node === null) {
    ctx.emitFailure(pathNotFound(path));
    return null;
  }
  if (isWinRmContainer(node) || node.write === undefined) throw refuse(NO_CHANGE);
  const query = securityQuery(node.name);
  if (query !== null && !force && !shouldContinue(ctx, SECURITY_CAPTION, query)) return null;
  node.write(node.name === 'TrustedHosts' && ctx.named['concatenate'] === true ? concatenated(node.value, text) : text);
  return ctx.named['passthru'] === true ? getWsmanItem(ctx, path) : null;
}

function transportOf(value: string): 'HTTP' | 'HTTPS' {
  return value.toUpperCase() === 'HTTPS' ? 'HTTPS' : 'HTTP';
}

export function newWsmanItem(ctx: CmdletContext, path: string): PSValue {
  const segments = segmentsOf(path);
  const force = ctx.named['force'] === true;
  if (segments.length !== 2 || segments[1].toLowerCase() !== 'listener') throw refuse(NEW_NOT_SUPPORTED);
  openedRoot(ctx, force);
  if (!force && !shouldContinue(ctx, LISTENER_CAPTION, LISTENER_QUERY)) return null;
  const transport = transportOf(psValueToString(ctx.named['transport'] ?? 'http'));
  const refusal = ctx.providers.remoting?.addListener(transport, {
    hostname: psValueToString(ctx.named['hostname'] ?? ''),
    thumbprint: psValueToString(ctx.named['certificatethumbprint'] ?? ''),
    ...(ctx.named['port'] === undefined ? {} : { port: Number(psValueToString(ctx.named['port'])) }),
  }) ?? null;
  if (refusal !== null) throw refuse(refusal);
  const created = winRmNodeAt(openedRoot(ctx, true), segments);
  const listener = created !== null && isWinRmContainer(created)
    ? created.children.find(child => isWinRmContainer(child) && child.keys?.Transport === transport) : undefined;
  return listener === undefined ? null : wsmanItem(listener, segments);
}

export function removeWsmanItem(ctx: CmdletContext, path: string): void {
  const segments = segmentsOf(path);
  const node = winRmNodeAt(openedRoot(ctx, ctx.named['force'] === true), segments);
  if (node === null) {
    ctx.emitFailure(pathNotFound(path));
    return;
  }
  if (!isWinRmContainer(node) || node.keys === undefined) throw refuse(REMOVE_NOT_SUPPORTED);
  if (ctx.shouldProcess(path, 'Remove Item')) ctx.providers.remoting?.removeListener(transportOf(node.keys.Transport));
}
