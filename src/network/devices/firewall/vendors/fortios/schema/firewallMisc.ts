import { choice, count, enable, refList, reference, text, type FortiTableSpec } from './types';

export const FIREWALL_SSL_SETTING: FortiTableSpec = {
  path: ['firewall', 'ssl', 'setting'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 22.3,
  help: 'SSL proxy settings.',
  attributes: [
    count('proxy-connect-timeout', 'Time limit to make an internal connection to the appropriate proxy process (1 - 60 sec, default = 30).', 1, 60, 30),
    choice('ssl-dh-bits', 'Bit-size of Diffie-Hellman (DH) prime used in DHE-RSA negotiation (default = 2048).', [
      { keyword: '768', description: '768-bit RSA key.' }, { keyword: '1024', description: '1024-bit RSA key.' },
      { keyword: '1536', description: '1536-bit RSA key.' }, { keyword: '2048', description: '2048-bit RSA key.' },
    ], '2048'),
    enable('ssl-send-empty-frags', 'Enable/disable sending empty fragments to avoid attack on CBC IV (for SSL 3.0 and TLS 1.0 only).', true),
    choice('no-matching-cipher-action', 'Bypass or drop the connection when no matching cipher is found.', [
      { keyword: 'bypass', description: 'Bypass connection when no matching cipher is found.' },
      { keyword: 'drop', description: 'Drop connection when no matching cipher is found.' },
    ], 'bypass'),
    count('cert-cache-capacity', 'Maximum capacity of the host certificate cache (0 - 500, default = 200).', 0, 500, 200),
    count('cert-cache-timeout', 'Time limit to keep certificate cache (1 - 120 min, default = 10).', 1, 120, 10),
    count('session-cache-capacity', 'Capacity of the SSL session cache (--Obsolete--) (1 - 1000, default = 500).', 0, 1000, 500),
    count('session-cache-timeout', 'Time limit to keep SSL session state (1 - 60 min, default = 20).', 1, 60, 20),
    enable('abbreviate-handshake', 'Enable/disable use of SSL abbreviated handshake.', true),
  ],
  onCommit() {},
};

export const FIREWALL_AUTH_PORTAL: FortiTableSpec = {
  path: ['firewall', 'auth-portal'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 22.4,
  help: 'Configure firewall authentication portals.',
  attributes: [
    { ...refList('groups', 'Firewall user groups permitted to authenticate through this portal. Separate group names with spaces.', ['user group']), datasourceReference: true },
    { ...text('portal-addr', 'Address (or FQDN) of the authentication portal.'), quoted: true },
    { ...text('portal-addr6', 'IPv6 address (or FQDN) of authentication portal.'), quoted: true },
    { ...reference('identity-based-route', 'Name of the identity-based route that applies to this portal.', ['firewall identity-based-route']), datasourceReference: true },
    enable('proxy-auth', 'Enable/disable authentication by proxy daemon (default = disable).'),
  ],
  onCommit() {},
};

export const FIREWALL_MISC_SPECS: readonly FortiTableSpec[] = Object.freeze([
  FIREWALL_SSL_SETTING, FIREWALL_AUTH_PORTAL,
]);
