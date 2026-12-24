import type { WindowsWinRmConfig, WinRmListener } from './WindowsWinRmConfig';

export interface WinRmLeaf {
  readonly name: string;
  readonly value: string;
  readonly write?: (value: string) => void;
}

export interface WinRmContainer {
  readonly name: string;
  readonly keys?: Readonly<Record<string, string>>;
  readonly children: readonly WinRmNode[];
}

export type WinRmNode = WinRmLeaf | WinRmContainer;

export function isWinRmContainer(node: WinRmNode): node is WinRmContainer {
  return 'children' in node;
}

const NO_LIMIT = '2147483647';
const DEFAULT_ROOT_SDDL = 'O:NSG:BAD:P(A;;GA;;;BA)(A;;GR;;;IU)S:P(AU;FA;GA;;;WD)(AU;SA;GXGW;;;WD)';
const LISTENER_KEYS: Readonly<Record<WinRmListener['transport'], string>> = {
  HTTP: 'Listener_1084132640', HTTPS: 'Listener_1305953032',
};

function leaves(values: Readonly<Record<string, string>>): WinRmLeaf[] {
  return Object.entries(values).map(([name, value]) => ({ name, value }));
}

export function winRmConfigTree(config: WindowsWinRmConfig): WinRmContainer {
  const settings = (section: readonly string[], defaults: Readonly<Record<string, string>>): WinRmLeaf[] =>
    Object.entries(defaults).map(([name, value]) => ({
      name, value: config.setting(section, name) ?? value,
      write: (next) => { config.writeSetting(section, name, next); },
    }));
  const defaultPorts = (side: string): WinRmContainer => ({
    name: 'DefaultPorts', children: settings([side, 'DefaultPorts'], { HTTP: '5985', HTTPS: '5986' }),
  });
  return {
    name: 'Config',
    children: [
      ...settings([], { MaxEnvelopeSizekb: '500', MaxTimeoutms: '60000', MaxBatchItems: '32000', MaxProviderRequests: '4294967295' }),
      {
        name: 'Client',
        children: [
          ...settings(['Client'], { NetworkDelayms: '5000', URLPrefix: 'wsman', AllowUnencrypted: 'false' }),
          {
            name: 'Auth',
            children: settings(['Client', 'Auth'], { Basic: 'true', Digest: 'true', Kerberos: 'true', Negotiate: 'true', Certificate: 'true', CredSSP: 'false' }),
          },
          defaultPorts('Client'),
          { name: 'TrustedHosts', value: config.trustedHosts, write: (value) => { config.trustedHosts = value; } },
        ],
      },
      {
        name: 'Service',
        children: [
          ...settings(['Service'], {
            RootSDDL: DEFAULT_ROOT_SDDL, MaxConcurrentOperations: '4294967295', MaxConcurrentOperationsPerUser: '1500',
            EnumerationTimeoutms: '240000', MaxConnections: '300', MaxPacketRetrievalTimeSeconds: '120', AllowUnencrypted: 'false',
          }),
          {
            name: 'Auth',
            children: settings(['Service', 'Auth'], { Basic: 'false', Kerberos: 'true', Negotiate: 'true', Certificate: 'false', CredSSP: 'false', CbtHardeningLevel: 'Relaxed' }),
          },
          defaultPorts('Service'),
          ...settings(['Service'], {
            IPv4Filter: '*', IPv6Filter: '*', EnableCompatibilityHttpListener: 'false', EnableCompatibilityHttpsListener: 'false',
            CertificateThumbprint: '',
          }),
          ...leaves({ AllowRemoteAccess: 'true' }),
        ],
      },
      {
        name: 'Winrs',
        children: settings(['Winrs'], {
          AllowRemoteShellAccess: 'true', IdleTimeout: '7200000', MaxConcurrentUsers: NO_LIMIT, MaxShellRunTime: NO_LIMIT,
          MaxProcessesPerShell: NO_LIMIT, MaxMemoryPerShellMB: NO_LIMIT, MaxShellsPerUser: NO_LIMIT,
        }),
      },
    ],
  };
}

export function winRmListenerContainer(config: WindowsWinRmConfig, addresses: readonly string[]): WinRmContainer {
  return {
    name: 'Listener',
    children: config.listeners.map((listener): WinRmContainer => ({
      name: LISTENER_KEYS[listener.transport],
      keys: { Transport: listener.transport, Address: '*' },
      children: [
        ...leaves({ Address: '*', Transport: listener.transport }),
        { name: 'Port', value: String(listener.port), write: (port: string) => { config.setListenerPort(listener.transport, Number(port)); } },
        ...leaves({
          Hostname: listener.hostname ?? '', Enabled: 'true', URLPrefix: 'wsman', CertificateThumbprint: listener.certificateThumbprint ?? '',
          ListeningOn: addresses.join(', '),
        }),
      ],
    })),
  };
}

export function winRmNodeAt(root: WinRmContainer, segments: readonly string[]): WinRmNode | null {
  let node: WinRmNode = root;
  for (const segment of segments) {
    if (!isWinRmContainer(node)) return null;
    const next: WinRmNode | undefined = node.children.find(child => child.name.toLowerCase() === segment.toLowerCase());
    if (next === undefined) return null;
    node = next;
  }
  return node;
}

export function renderWinRmNode(node: WinRmNode, depth = 0): string[] {
  const indent = '    '.repeat(depth);
  if (!isWinRmContainer(node)) return [node.value === '' ? `${indent}${node.name}` : `${indent}${node.name} = ${node.value}`];
  return [`${indent}${node.name}`, ...node.children.flatMap(child => renderWinRmNode(child, depth + 1))];
}
