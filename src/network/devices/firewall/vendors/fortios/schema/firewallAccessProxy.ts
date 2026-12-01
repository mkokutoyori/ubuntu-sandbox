import {
  address, choice, count, enable, reference, refList, text, word,
  type FortiObjectView, type FortiTableSpec,
} from './types';

const SERVICE_UNBUILT = 'this build reverse-proxies the http and https services (TLS terminated on the VIP, client certificate checked, real servers picked); a tcp-forwarding, ssh, samlsp, web-portal or saas gateway needs a FortiClient or an authentication portal that this repository does not have, so it would be stored and never served.';

const REALSERVERS: FortiTableSpec = {
  path: ['realservers'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 157,
  help: 'Select the real servers that this Access Proxy will distribute traffic to.',
  attributes: [
    address('ip', 'IP address of the real server.'),
    count('port', 'Port for communicating with the real server.', 1, 65535, 80),
    count('weight', 'Weight of the real server.', 1, 255, 1),
    choice('status', 'Set the status of the real server to active so that it can accept traffic, or on standby or disabled so no traffic is sent.', [
      { keyword: 'active', description: 'Server status active.' },
      { keyword: 'standby', description: 'Server status standby.' },
      { keyword: 'disable', description: 'Server status disable.' },
    ], 'active'),
  ],
  onCommit() {},
};

const API_GATEWAY: FortiTableSpec = {
  path: ['api-gateway'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 156,
  help: 'Set IPv4 API Gateway.',
  attributes: [
    {
      ...choice('service', 'Service.', [
        { keyword: 'http', description: 'HTTP.' },
        { keyword: 'https', description: 'HTTPS.' },
        { keyword: 'tcp-forwarding', description: 'TCP forwarding.' },
        { keyword: 'samlsp', description: 'SAML service provider.' },
        { keyword: 'web-portal', description: 'Web portal.' },
        { keyword: 'saas', description: 'SaaS.' },
      ], 'https'),
      unimplementedValues: {
        'tcp-forwarding': SERVICE_UNBUILT, samlsp: SERVICE_UNBUILT, 'web-portal': SERVICE_UNBUILT, saas: SERVICE_UNBUILT,
      },
    },
    reference('virtual-host', 'Virtual host.', ['firewall access-proxy-virtual-host']),
    text('url-map', 'URL pattern to match.', '/'),
  ],
  children: [REALSERVERS],
  onCommit() {},
};

export const ACCESS_PROXY_VIRTUAL_HOST: FortiTableSpec = {
  path: ['firewall', 'access-proxy-virtual-host'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 154,
  help: 'Configure Access Proxy virtual hosts.',
  attributes: [
    { ...word('name', 'Virtual host name.'), readOnly: true },
    enable('client-cert', 'Enable/disable requesting client certificate.', true),
    choice('empty-cert-action', 'Action for an empty client certificate.', [
      { keyword: 'accept', description: 'Accept the SSL handshake if the client certificate is empty.' },
      { keyword: 'block', description: 'Block the SSL handshake if the client certificate is empty.' },
      { keyword: 'accept-unmanageable', description: 'Accept the SSL handshake only if the end-point is unmanageable.' },
    ], 'block'),
    text('host', 'The host name.'),
    choice('host-type', 'Type of host pattern.', [
      { keyword: 'sub-string', description: 'Match the pattern if a string contains the sub-string.' },
      { keyword: 'wildcard', description: 'Match the pattern with wildcards.' },
    ], 'sub-string'),
    refList('ssl-certificate', 'SSL certificates for this host.', ['vpn certificate local']),
  ],
  children: [],
  onCommit(object, context) {
    context.device.applyAccessProxyVirtualHost({
      name: object.key,
      clientCert: object.effective('client-cert')[0] !== 'disable',
      emptyCertAction: (object.effective('empty-cert-action')[0] ?? 'block') as 'accept' | 'block' | 'accept-unmanageable',
    });
  },
  onDelete(key, context) {
    context.device.removeAccessProxyVirtualHost(key);
  },
};

const UNSPECIFIED_SERVER = /^(0\.0\.0\.0|255\.255\.255\.255)$/;

function gatewayOf(object: FortiObjectView): string | { service: 'http' | 'https'; virtualHost: string | undefined; servers: Array<{ id: string; address: string; port: number; weight: number; enabled: boolean; maxConnections: number }> } {
  const gateways = object.childEntries('api-gateway');
  if (gateways.length === 0) return 'There must be at least one api-gateway or api-gateway6.';
  if (gateways.length > 1) return 'only one api-gateway per access proxy is served: a TLS session is relayed whole to one real server, so a second url-map could never be told apart from the first.';
  const gateway = gateways[0];
  const realservers = gateway.childEntries('realservers');
  if (realservers.length === 0) return 'api-gateway must have at least one realserver.';
  const servers = [];
  for (const entry of realservers) {
    const ip = entry.effective('ip')[0] ?? '0.0.0.0';
    if (UNSPECIFIED_SERVER.test(ip)) return 'Realserver IP cannot be 0.0.0.0 or 255.255.255.255';
    servers.push({
      id: entry.key, address: ip, port: Number.parseInt(entry.effective('port')[0] ?? '80', 10) || 80,
      weight: Number.parseInt(entry.effective('weight')[0] ?? '1', 10) || 1,
      enabled: entry.effective('status')[0] !== 'disable', maxConnections: 0,
    });
  }
  return {
    service: gateway.effective('service')[0] === 'http' ? 'http' : 'https',
    virtualHost: gateway.effective('virtual-host')[0] || undefined,
    servers,
  };
}

export const ACCESS_PROXY: FortiTableSpec = {
  path: ['firewall', 'access-proxy'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 155,
  help: 'Configure IPv4 access proxy.',
  attributes: [
    { ...word('name', 'Access Proxy name.'), readOnly: true },
    reference('vip', 'Virtual IP name.', ['firewall vip']),
    enable('log-blocked-traffic', 'Enable/disable logging of blocked traffic.', true),
  ],
  children: [API_GATEWAY],
  onCommit(object, context) {
    const gateway = gatewayOf(object);
    if (typeof gateway === 'string') return gateway;
    const vip = object.effective('vip')[0];
    if (vip === undefined || vip === '') return "Attribute 'vip' MUST be set.";
    return context.device.applyAccessProxy({
      name: object.key, vip,
      gateway: { id: '1', service: gateway.service, virtualHost: gateway.virtualHost, servers: gateway.servers },
    });
  },
  onDelete(key, context) {
    context.device.removeAccessProxy(key);
  },
};
