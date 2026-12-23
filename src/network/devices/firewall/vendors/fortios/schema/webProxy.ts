import { choice, count, enable, reference, refList, text, word, type FortiObjectView, type FortiTableSpec } from './types';
import { validRegularExpression, type ProxyAddress } from '../../../proxy/ProxyAddresses';

const ADDRESS_TARGETS = ['firewall address', 'firewall addrgrp'];
const INTERFACE_TARGETS = ['system interface', 'system zone', 'system sdwan zone'];
const SCHEDULE_TARGETS = ['firewall schedule recurring', 'firewall schedule onetime', 'firewall schedule group'];

export const WEB_PROXY_EXPLICIT: FortiTableSpec = {
  path: ['web-proxy', 'explicit'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 247,
  help: 'Configure explicit Web proxy settings.',
  attributes: [
    enable('status', 'Enable/disable the explicit Web proxy for HTTP and HTTPS session.'),
    count('http-incoming-port', 'Accept incoming HTTP requests on one or more ports (0 - 65535, default = 8080).', 0, 65535, 8080),
    choice('sec-default-action', 'Accept or deny explicit web proxy sessions when no web proxy firewall policy exists.', [
      { keyword: 'accept', description: 'Accept requests. All explicit web proxy traffic is accepted whether there is an explicit web proxy policy or not.' },
      { keyword: 'deny', description: 'Deny requests unless there is a matching explicit web proxy policy.' },
    ], 'deny'),
  ],
  onCommit(object, context) {
    const port = Number.parseInt(object.effective('http-incoming-port')[0] ?? '8080', 10);
    if (object.effective('status')[0] === 'enable' && port === 0) {
      return 'the explicit web proxy needs an http-incoming-port between 1 and 65535.';
    }
    context.device.applyExplicitProxy({
      status: object.effective('status')[0] === 'enable',
      port,
      defaultAction: object.effective('sec-default-action')[0] === 'accept' ? 'accept' : 'deny',
    });
  },
};

const NO_OTHER_PROXY = 'only the explicit web proxy exists here; transparent, FTP, SSH, access-proxy and WAN optimisation proxies are not built.';

export const FIREWALL_PROXY_POLICY: FortiTableSpec = {
  path: ['firewall', 'proxy-policy'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 706,
  help: 'Configure proxy policies.',
  attributes: [
    { ...word('policyid', 'Policy ID.'), readOnly: true },
    word('name', 'Policy name.'),
    {
      ...choice('proxy', 'Type of explicit proxy.', [
        { keyword: 'explicit-web', description: 'Explicit Web Proxy.' },
        { keyword: 'transparent-web', description: 'Transparent Web Proxy.' },
        { keyword: 'ftp', description: 'Explicit FTP Proxy.' },
        { keyword: 'ssh', description: 'SSH Proxy.' },
        { keyword: 'ssh-tunnel', description: 'SSH Tunnel.' },
        { keyword: 'access-proxy', description: 'Access Proxy.' },
        { keyword: 'ztna-proxy', description: 'ZTNA Proxy.' },
        { keyword: 'wanopt', description: 'WAN Optimization Proxy.' },
      ], 'explicit-web'),
      unimplementedValues: {
        'transparent-web': NO_OTHER_PROXY, ftp: NO_OTHER_PROXY, ssh: NO_OTHER_PROXY, 'ssh-tunnel': NO_OTHER_PROXY,
        'access-proxy': NO_OTHER_PROXY, 'ztna-proxy': NO_OTHER_PROXY, wanopt: NO_OTHER_PROXY,
      },
    },
    { ...refList('srcintf', 'Source interface names.', INTERFACE_TARGETS), datasourceReference: true, availableWhen: (object: FortiObjectView) => object.effective('proxy')[0] !== 'explicit-web' },
    { ...refList('dstintf', 'Destination interface names.', INTERFACE_TARGETS), datasourceReference: true },
    refList('srcaddr', 'Source address objects.', ADDRESS_TARGETS),
    refList('dstaddr', 'Destination address objects.', [...ADDRESS_TARGETS, 'firewall proxy-address']),
    {
      ...choice('action', 'Accept or deny traffic matching the policy parameters.', [
        { keyword: 'accept', description: 'Action accept.' },
        { keyword: 'deny', description: 'Action deny.' },
        { keyword: 'redirect', description: 'Action redirect.' },
      ], 'deny'),
      unimplementedValues: { redirect: 'a redirect needs the replacement-page machinery (redirect-url) the web proxy does not have.' },
    },
    reference('schedule', 'Name of schedule object.', SCHEDULE_TARGETS, 'always'),
    enable('status', 'Enable/disable the active status of the policy.', true),
    text('comments', 'Optional comments.'),
  ],
  onCommit(object, context) {
    context.device.applyProxyPolicy(object.key, {
      id: object.key,
      name: object.effective('name')[0] ?? '',
      srcIntf: [...object.effective('srcintf')],
      dstIntf: [...object.effective('dstintf')],
      srcAddr: object.effective('srcaddr').filter(entry => entry !== 'all'),
      dstAddr: object.effective('dstaddr').filter(entry => entry !== 'all'),
      schedule: object.effective('schedule')[0] ?? 'always',
      action: object.effective('action')[0] === 'accept' ? 'accept' : 'deny',
      enabled: object.effective('status')[0] !== 'disable',
    });
  },
  onDelete(key, context) {
    context.device.removeProxyPolicy(key);
  },
};

const NOT_EVALUABLE_PROXY_ADDRESS = 'the explicit web proxy sees the host, the URL, the method and the headers of a request; a FortiGuard category, '
  + 'a SaaS application, a user-agent family or an advanced source or destination group are not decided by anything here.';

const proxyAddressRegex = (attribute: string) => (value: string) => (validRegularExpression(value) ? null
  : { lines: [`node_check_object fail! for ${attribute} ${value}`], code: -653, compact: true });

const proxyAddressWhen = (...types: string[]) => (object: FortiObjectView): boolean =>
  types.includes(object.effective('type')[0] ?? 'url');

export const FIREWALL_PROXY_ADDRESS: FortiTableSpec = {
  path: ['firewall', 'proxy-address'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 705.5,
  help: 'Configure web proxy address.',
  attributes: [
    { ...word('name', 'Address name.'), readOnly: true },
    { ...word('uuid', 'Universally Unique Identifier (UUID; automatically assigned but can be manually reset).'), quoted: false },
    {
      ...choice('type', 'Proxy address type.', [
        { keyword: 'host-regex', description: 'Host regular expression.' },
        { keyword: 'url', description: 'HTTP URL.' },
        { keyword: 'category', description: 'FortiGuard URL catgegory.' },
        { keyword: 'method', description: 'HTTP request method.' },
        { keyword: 'ua', description: 'HTTP request user agent.' },
        { keyword: 'header', description: 'HTTP request header.' },
        { keyword: 'src-advanced', description: 'HTTP advanced source criteria.' },
        { keyword: 'dst-advanced', description: 'HTTP advanced destination criteria.' },
        { keyword: 'saas', description: 'SaaS application.' },
      ], 'url'),
      unimplementedValues: {
        category: NOT_EVALUABLE_PROXY_ADDRESS, ua: NOT_EVALUABLE_PROXY_ADDRESS, 'src-advanced': NOT_EVALUABLE_PROXY_ADDRESS,
        'dst-advanced': NOT_EVALUABLE_PROXY_ADDRESS, saas: NOT_EVALUABLE_PROXY_ADDRESS,
      },
    },
    { ...reference('host', 'Address object for the host.', ADDRESS_TARGETS), availableWhen: proxyAddressWhen('url', 'method', 'header') },
    {
      ...text('host-regex', 'Host name as a regular expression.'),
      quoted: true, allowsReservedCharacters: true, rejects: proxyAddressRegex('host-regex'), availableWhen: proxyAddressWhen('host-regex'),
    },
    {
      ...text('path', 'URL path as a regular expression.'),
      quoted: true, allowsReservedCharacters: true, rejects: proxyAddressRegex('path'), availableWhen: proxyAddressWhen('url'),
    },
    {
      ...text('query', 'Match the query part of the URL as a regular expression.'),
      quoted: true, allowsReservedCharacters: true, rejects: proxyAddressRegex('query'), availableWhen: proxyAddressWhen('url'),
    },
    {
      name: 'method', help: 'HTTP request methods to be used.', quoted: false, multiValue: true,
      parts: [{ name: 'method', type: 'ENUM', description: 'An HTTP method.', values: ['get', 'post', 'put', 'head', 'connect', 'trace', 'options', 'delete'].map(keyword => ({ keyword, description: keyword })) }],
      defaultValue: [], availableWhen: proxyAddressWhen('method'),
    },
    { ...text('header-name', 'Name of HTTP header.'), quoted: true, availableWhen: proxyAddressWhen('header') },
    {
      ...text('header', 'HTTP header name as a regular expression.'),
      quoted: true, allowsReservedCharacters: true, rejects: proxyAddressRegex('header'), availableWhen: proxyAddressWhen('header'),
    },
    enable('referrer', 'Enable/disable use of referrer field in the HTTP header to match the address.'),
    enable('case-sensitivity', 'Enable to make the pattern case sensitive.'),
    count('color', 'Integer value to determine the color of the icon in the GUI (1 - 32, default = 0, which sets the value to 1).', 0, 32, 0),
    { ...text('comment', 'Optional comments.'), quoted: true },
  ],
  onCommit(object, context) {
    const type = (object.effective('type')[0] ?? 'url') as ProxyAddress['type'];
    if (['url', 'method', 'header'].includes(type) && (object.effective('host')[0] ?? '') === '') return "Attribute 'host' MUST be set.";
    context.device.applyProxyAddress({
      name: object.key,
      type,
      host: object.effective('host')[0] ?? '',
      hostRegex: object.effective('host-regex')[0] ?? '',
      path: object.effective('path')[0] ?? '',
      query: object.effective('query')[0] ?? '',
      methods: [...object.effective('method')],
      headerName: object.effective('header-name')[0] ?? '',
      header: object.effective('header')[0] ?? '',
      caseSensitive: object.effective('case-sensitivity')[0] === 'enable',
    });
    return undefined;
  },
  onDelete(key, context) {
    context.device.removeProxyAddress(key);
  },
};

export const WEB_PROXY_SPECS: readonly FortiTableSpec[] = Object.freeze([WEB_PROXY_EXPLICIT, FIREWALL_PROXY_ADDRESS, FIREWALL_PROXY_POLICY]);
