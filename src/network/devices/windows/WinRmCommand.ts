import type { WindowsWinRmConfig, WinRmTransport } from './WindowsWinRmConfig';
import { WINRM_CANNOT_CONNECT } from './server/winrm/WinRmClient';
import { isWinRmContainer, renderWinRmNode, winRmConfigTree, winRmNodeAt } from './WinRmConfigTree';

export interface WinRmCommandHost {
  readonly config: WindowsWinRmConfig;
  readonly administrator: boolean;
  readonly addresses: readonly string[];
  quickConfigure(): void;
}

function fault(message: string, code: string): string {
  return `WSManFault\n    Message = ${message}\n\nError number:  ${code}\n${message}`;
}

const ACCESS_DENIED = fault('Access is denied.', '-2147024891 0x80070005');
const CANNOT_CONNECT = fault(WINRM_CANNOT_CONNECT, '-2144108526 0x80338012');
const INVALID_USE = 'Error: Invalid use of command line. Type "winrm -?" for help.';
const NOT_RECOGNIZED = 'WinRM command not recognized.';
const NO_LISTENER = 'WSManFault\n    Message = No listeners were found that are compatible with the request.';

function quickConfig(host: WinRmCommandHost): string {
  const running = host.config.serviceRunning;
  const listening = host.config.httpListener() !== undefined;
  const service = running ? ['WinRM service is already running on this machine.'] : ['WinRM service is not running on this machine.', 'WinRM service started.'];
  host.quickConfigure();
  if (listening) return [...service, 'WinRM is already set up to receive requests on this machine.'].join('\n');
  return [
    ...service,
    'WinRM is not set up to allow remote access to this machine for management.',
    'The following changes must be made:',
    '',
    'Create a WinRM listener on HTTP://* to accept WS-Man requests to any IP on this machine.',
    '',
    'WinRM has been updated to receive requests.',
    'A listener has been created on this machine for the HTTP protocol using address * with port 5985.',
  ].join('\n');
}

function selectedTransport(target: string): WinRmTransport | null {
  if (!target.toLowerCase().startsWith('winrm/config/listener?')) return null;
  const named = /transport=(https?)/i.exec(target)?.[1]?.toUpperCase();
  return named === 'HTTP' || named === 'HTTPS' ? named : null;
}

function createListener(host: WinRmCommandHost, transport: WinRmTransport, settings: string): string {
  const hostname = /hostname\s*=\s*"?([^";}]+)"?/i.exec(settings)?.[1]?.trim() ?? '';
  const thumbprint = /certificatethumbprint\s*=\s*"?([0-9a-f]+)"?/i.exec(settings)?.[1] ?? '';
  const port = /port\s*=\s*"?(\d+)"?/i.exec(settings)?.[1];
  const refusal = host.config.addListener(transport, { hostname, thumbprint, ...(port === undefined ? {} : { port: Number(port) }) });
  return refusal !== null ? fault(refusal, transport === 'HTTPS' ? '-2144108267 0x80338115' : '-2144108493 0x80338033') : [
    'ResourceCreated',
    '    Address = http://schemas.xmlsoap.org/ws/2004/08/addressing/role/anonymous',
    '    ReferenceParameters',
    '        ResourceURI = http://schemas.microsoft.com/wbem/wsman/1/config/listener',
    '        SelectorSet',
    `            Selector: Address = *, Transport = ${transport}`,
  ].join('\n');
}

function enumerateListeners(host: WinRmCommandHost): string {
  if (host.config.listeners.length === 0) return NO_LISTENER;
  return host.config.listeners.map(l => [
    'Listener',
    '    Address = *',
    `    Transport = ${l.transport}`,
    `    Port = ${l.port}`,
    l.hostname === undefined ? '    Hostname' : `    Hostname = ${l.hostname}`,
    '    Enabled = true',
    '    URLPrefix = wsman',
    l.certificateThumbprint === undefined ? '    CertificateThumbprint' : `    CertificateThumbprint = ${l.certificateThumbprint}`,
    `    ListeningOn = ${host.addresses.join(', ')}`,
  ].join('\n')).join('\n\n');
}

function configSegments(target: string): string[] | null {
  const [root, config, ...rest] = target.split('/');
  return root?.toLowerCase() === 'winrm' && config?.toLowerCase() === 'config' ? rest : null;
}

function setConfig(host: WinRmCommandHost, target: string, settings: string): string {
  const segments = configSegments(target);
  const node = segments === null ? null : winRmNodeAt(winRmConfigTree(host.config), segments);
  if (segments === null || node === null || !isWinRmContainer(node)) return NOT_RECOGNIZED;
  const assignments = [...settings.matchAll(/(\w+)\s*=\s*(?:"([^"]*)"|([^";}]*))/g)];
  if (assignments.length === 0) return INVALID_USE;
  for (const [, name, quoted, bare] of assignments) {
    const leaf = node.children.find(child => child.name.toLowerCase() === name.toLowerCase());
    if (leaf === undefined || isWinRmContainer(leaf) || leaf.write === undefined) return INVALID_USE;
    leaf.write(quoted ?? bare);
  }
  const updated = winRmNodeAt(winRmConfigTree(host.config), segments);
  return updated === null ? '' : renderWinRmNode(updated).join('\n');
}

export function cmdWinrm(host: WinRmCommandHost, args: readonly string[]): string {
  const sub = (args[0] ?? '').toLowerCase();
  const target = args[1] ?? '';
  const known = ['quickconfig', 'qc', 'get', 'g', 'set', 's', 'create', 'c', 'delete', 'd', 'enumerate', 'e'];
  if (!known.includes(sub)) return NOT_RECOGNIZED;
  if (!host.administrator) return ACCESS_DENIED;
  if (sub === 'quickconfig' || sub === 'qc') return quickConfig(host);
  if (!host.config.serviceRunning) return CANNOT_CONNECT;
  const transport = selectedTransport(target);
  if (sub === 'create' || sub === 'c') {
    return transport === null ? NOT_RECOGNIZED : createListener(host, transport, args.slice(2).join(' '));
  }
  if (sub === 'delete' || sub === 'd') {
    if (transport === null) return NOT_RECOGNIZED;
    return host.config.removeListener(transport) ? '' : 'WSManFault\n    Message = The WS-Management service cannot find the listener.';
  }
  if (sub === 'enumerate' || sub === 'e') return target.toLowerCase() === 'winrm/config/listener' ? enumerateListeners(host) : NOT_RECOGNIZED;
  if (sub === 'set' || sub === 's') return setConfig(host, target, args.slice(2).join(' '));
  const segments = configSegments(target);
  const node = segments === null ? null : winRmNodeAt(winRmConfigTree(host.config), segments);
  return node === null ? NOT_RECOGNIZED : renderWinRmNode(node).join('\n');
}
