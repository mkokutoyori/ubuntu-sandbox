import { addressMask, choice, count, enable, isoMoment, moment, reference, refList, text, word, type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec } from './types';

function isHttpsBalancedVip(object: FortiObjectView): boolean {
  const type = object.effective('type')[0];
  return (type === 'server-load-balance' || type === 'access-proxy') && object.effective('server-type')[0] === 'https';
}

const list = (name: string, help: string): FortiAttributeSpec => ({
  name, help, quoted: true, multiValue: true, parts: [{ name, type: 'WORD', description: help }],
});

export function isServerBalancedVip(object: FortiObjectView): boolean {
  return object.effective('type')[0] === 'server-load-balance';
}

export function isStaticNatVip(object: FortiObjectView): boolean {
  return object.effective('type')[0] === 'static-nat';
}

export function forwardsVipPorts(object: FortiObjectView): boolean {
  return isStaticNatVip(object) && object.effective('portforward')[0] === 'enable';
}

function speaksHttpToServers(object: FortiObjectView): boolean {
  const server = object.effective('server-type')[0];
  return isServerBalancedVip(object) && (server === 'http' || server === 'https');
}

function speaksNoPlainHttp(object: FortiObjectView): boolean {
  return !isServerBalancedVip(object) || object.effective('server-type')[0] !== 'http';
}

export function vipQuicSettings(table: 'vip' | 'vip6', renderOrder: number, anchor: Pick<FortiTableSpec, 'getAfter' | 'getAfterOtherwise'>): FortiTableSpec {
  return {
    path: ['firewall', table, 'quic'],
    kind: 'object',
    scope: 'vdom',
    accessGroup: 'fwgrp',
    ...anchor,
    availableWhen: speaksNoPlainHttp,
    renderOrder,
    help: 'QUIC setting.',
    attributes: [
      count('max-idle-timeout', 'Maximum idle timeout milliseconds (1 - 60000, default = 30000).', 1, 60000, 30000),
      count('max-udp-payload-size', 'Maximum UDP payload size in bytes (1200 - 1500, default = 1500).', 1200, 1500, 1500),
      count('active-connection-id-limit', 'Active connection ID limit (1 - 8, default = 2).', 1, 8, 2),
      count('ack-delay-exponent', 'ACK delay exponent (1 - 20, default = 3).', 1, 20, 3),
      count('max-ack-delay', 'Maximum ACK delay in milliseconds (1 - 16383, default = 25).', 1, 16383, 25),
      count('max-datagram-frame-size', 'Maximum datagram frame size in bytes (1 - 1500, default = 1500).', 1, 1500, 1500),
      enable('active-migration', 'Enable/disable active migration (default = disable).'),
      enable('grease-quic-bit', 'Enable/disable grease QUIC bit (default = enable).', true),
    ],
  };
}

export const VIP_REFERENCE_ATTRIBUTES: readonly FortiAttributeSpec[] = Object.freeze([
  { ...enable('add-nat46-route', 'Enable/disable adding NAT46 route.', true), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.' },
  { ...enable('client-cert', 'Enable/disable requesting client certificate.', true), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.' },
  { ...count('dns-mapping-ttl', 'DNS mapping TTL (Set to zero to use TTL in DNS response, default = 0).', 0, 604800, 0), unimplemented: 'there is no global server load balancing or DNS translation engine behind it.' },
  { ...choice('empty-cert-action', 'Action for an empty client certificate.', [{ keyword: 'accept', description: 'Accept the SSL handshake if the client certificate is empty.' }, { keyword: 'block', description: 'Block the SSL handshake if the client certificate is empty.' }], 'block'), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.' },
  { ...list('extaddr', 'External FQDN address name. Address name.'), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.' },
  { ...count('gratuitous-arp-interval', 'Enable to have the VIP send gratuitous ARPs. 0=disabled. Set from 5 up to 8640000 seconds to enable.', 5, 8640000, 0), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.', showInGet: true },
  { ...word('gslb-domain-name', 'Domain to use when integrating with FortiGSLB.'), unimplemented: 'there is no global server load balancing or DNS translation engine behind it.' },
  { ...word('gslb-hostname', 'Hostname to use within the configured FortiGSLB domain.'), unimplemented: 'there is no global server load balancing or DNS translation engine behind it.' },
  { ...enable('h2-support', 'Enable/disable HTTP2 support (default = enable).', true), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.', showInGet: true, availableWhen: speaksHttpToServers },
  { ...enable('h3-support', 'Enable/disable HTTP3/QUIC support (default = disable).', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.', showInGet: true, availableWhen: speaksHttpToServers },
  { ...count('http-cookie-age', 'Time in minutes that client web browsers should keep a cookie. Default is 60 minutes. 0 = no time limit.', 0, 525600, 60), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...word('http-cookie-domain', 'Domain that HTTP cookie persistence should apply to.'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('http-cookie-domain-from-host', 'Enable/disable use of HTTP cookie domain from host field in HTTP.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('http-cookie-generation', 'Generation of HTTP cookie to be accepted. Changing invalidates all existing cookies.', 0, 4294967295, 0), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...word('http-cookie-path', 'Limit HTTP cookie persistence to the specified path.'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('http-cookie-share', 'Control sharing of cookies across virtual servers. Use of same-ip means a cookie from one virtual server can be used by another. Disable stops cookie sharing.', [{ keyword: 'disable', description: 'Only allow HTTP cookie to match this virtual server.' }, { keyword: 'same-ip', description: 'Allow HTTP cookie to match any virtual server with same IP.' }], 'same-ip'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('http-ip-header', 'For HTTP multiplexing, enable to add the original client IP address in the X- Forwarded-For HTTP header.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.', showInGet: true, availableWhen: speaksHttpToServers },
  { ...word('http-ip-header-name', 'For HTTP multiplexing, enter a custom HTTPS header name. The original client IP address is added to this header. If empty, X-Forwarded-For is used.'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('http-multiplex', 'Enable/disable HTTP multiplexing.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.', showInGet: true, availableWhen: speaksHttpToServers },
  { ...count('http-multiplex-max-concurrent-request', 'Maximum number of concurrent requests that a multiplex server can handle (default = unlimited).', 0, 2147483647, 0), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('http-multiplex-max-request', 'Maximum number of requests that a multiplex server can handle before disconnecting sessions (default = unlimited).', 0, 2147483647, 0), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('http-multiplex-ttl', 'Time-to-live for idle connections to servers.', 0, 2147483647, 15), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('http-redirect', 'Enable/disable redirection of HTTP to HTTPS.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.', showInGet: true, availableWhen: speaksHttpToServers },
  { ...enable('https-cookie-secure', 'Enable/disable verification that inserted HTTPS cookies are secure.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('id', 'Custom defined ID.', 0, 65535, 0), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.', showInGet: true },
  { ...word('ipv6-mappedip', 'Range of mapped IPv6 addresses. Specify the start IPv6 address followed by a space and the end IPv6 address.'), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.' },
  { ...word('ipv6-mappedport', 'Ipv6-.'), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.' },
  { ...count('max-embryonic-connections', 'Maximum number of incomplete connections.', 0, 100000, 1000), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.', showInGet: true, availableWhen: speaksHttpToServers },
  { ...enable('nat44', 'Enable/disable NAT44.', true), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.', showInGet: true, availableWhen: isStaticNatVip },
  { ...enable('nat46', 'Enable/disable NAT46.', false), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.', showInGet: true },
  { ...enable('one-click-gslb-server', 'Enable/disable one click GSLB server integration with FortiGSLB.', false), unimplemented: 'there is no global server load balancing or DNS translation engine behind it.', showInGet: true, availableWhen: isServerBalancedVip },
  { ...enable('outlook-web-access', 'Enable to add the Front-End-Https header for Microsoft Outlook Web Access.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('persistence', 'Configure how to make sure that clients connect to the same server every time they make a request that is part of the same session.', [{ keyword: 'none', description: 'None.' }, { keyword: 'http-cookie', description: 'HTTP cookie.' }, { keyword: 'ssl-session-id', description: 'SSL session ID.' }], 'none'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.', showInGet: true, availableWhen: speaksHttpToServers },
  { ...choice('portmapping-type', 'Port mapping type.', [{ keyword: '1-to-1', description: 'One to one.' }, { keyword: 'm-to-n', description: 'Many to many.' }], '1-to-1'), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.', showInGet: true, availableWhen: forwardsVipPorts },
  { ...word('service', 'Service name.'), defaultValue: [], unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.', showInGet: true, availableWhen: isStaticNatVip },
  { ...list('src-filter', 'Source address filter. Each address must be either an IP/subnet (x.x.x.x/n) or a range (x.x.x.x-y.y.y.y). Separate addresses with spaces. Source-filter range.'), acceptsValue: (value: string) => /^\d+(\.\d+){3}(\/\d+|-\d+(\.\d+){3})?$/.test(value) },
  { ...enable('src-vip-filter', 'Enable/disable use of \'src-filter\' to match destinations for the reverse SNAT rule.', false), unimplemented: 'this simulator does not evaluate it, so accepting it would store a setting with no effect.' },
  { ...enable('ssl-accept-ffdhe-groups', 'Enable/disable FFDHE cipher suite for SSL key exchange.', true), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-algorithm', 'Permitted encryption algorithms for SSL sessions according to encryption strength.', [{ keyword: 'high', description: 'High encryption. Allow only AES and ChaCha.' }, { keyword: 'medium', description: 'Medium encryption. Allow AES, ChaCha, 3DES, and RC4.' }, { keyword: 'low', description: 'Low encryption. Allow AES, ChaCha, 3DES, RC4, and DES.' }, { keyword: 'custom', description: 'Custom encryption. Use config ssl-cipher-suites to select the cipher' }], 'high'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...refList('ssl-certificate', 'Name of the certificate to use for SSL handshake. Certificate list.', ['vpn certificate local']), availableWhen: isHttpsBalancedVip },
  { ...enable('ssl-client-fallback', 'Enable/disable support for preventing Downgrade Attacks on client connections (RFC 7507).', true), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('ssl-client-rekey-count', 'Maximum length of data in MB before triggering a client rekey (0 = disable).', 200, 1048576, 0), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.', showInGet: true, availableWhen: speaksNoPlainHttp },
  { ...choice('ssl-client-renegotiation', 'Allow, deny, or require secure renegotiation of client sessions to comply with RFC 5746.', [{ keyword: 'allow', description: 'Allow a SSL client to renegotiate.' }, { keyword: 'deny', description: 'Abort any client initiated SSL re-negotiation attempt.' }, { keyword: 'secure', description: 'Abort any client initiated SSL re-negotiation attempt that does not use' }], 'secure'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('ssl-client-session-state-max', 'Maximum number of client to FortiGate SSL session states to keep.', 1, 10000, 1000), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('ssl-client-session-state-timeout', 'Number of minutes to keep client to FortiGate SSL session state.', 1, 14400, 30), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-client-session-state-type', 'How to expire SSL sessions for the segment of the SSL connection between the client and the FortiGate.', [{ keyword: 'disable', description: 'Do not keep session states.' }, { keyword: 'time', description: 'Expire session states after this many minutes.' }, { keyword: 'count', description: 'Expire session states when this maximum is reached.' }, { keyword: 'both', description: 'Expire session states based on time or count, whichever occurs first.' }], 'both'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-dh-bits', 'Number of bits to use in the Diffie- Hellman exchange for RSA encryption of SSL sessions.', [{ keyword: '768', description: '768-bit Diffie-Hellman prime.' }, { keyword: '1024', description: '1024-bit Diffie-Hellman prime.' }, { keyword: '1536', description: '1536-bit Diffie-Hellman prime.' }, { keyword: '2048', description: '2048-bit Diffie-Hellman prime.' }, { keyword: '3072', description: '3072-bit Diffie-Hellman prime.' }, { keyword: '4096', description: '4096-bit Diffie-Hellman prime.' }], '2048'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-hpkp', 'Enable/disable including HPKP header in response.', [{ keyword: 'disable', description: 'Do not add a HPKP header to each HTTP response.' }, { keyword: 'enable', description: 'Add a HPKP header to each a HTTP response.' }, { keyword: 'report-only', description: 'Add a HPKP Report-Only header to each HTTP response.' }], 'disable'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('ssl-hpkp-age', 'Number of seconds the client should honor the HPKP setting.', 60, 157680000, 5184000), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...word('ssl-hpkp-backup', 'Certificate to generate backup HPKP pin from.'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('ssl-hpkp-include-subdomains', 'Indicate that HPKP header applies to all subdomains.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...word('ssl-hpkp-primary', 'Certificate to generate primary HPKP pin from.'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...text('ssl-hpkp-report-uri', 'URL to report HPKP violations to.'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('ssl-hsts', 'Enable/disable including HSTS header in response.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('ssl-hsts-age', 'Number of seconds the client should honor the HSTS setting.', 60, 157680000, 5184000), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('ssl-hsts-include-subdomains', 'Indicate that HSTS header applies to all subdomains.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('ssl-http-location-conversion', 'Enable to replace HTTP with HTTPS in the reply\'s Location HTTP header field.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('ssl-http-match-host', 'Enable/disable HTTP host matching for location conversion.', true), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-max-version', 'Highest SSL/TLS version acceptable from a client.', [{ keyword: 'ssl-3.0', description: 'SSL 3.0.' }, { keyword: 'tls-1.0', description: 'TLS 1.0.' }, { keyword: 'tls-1.1', description: 'TLS 1.1.' }, { keyword: 'tls-1.2', description: 'TLS 1.2.' }, { keyword: 'tls-1.3', description: 'TLS 1.3.' }], 'tls-1.3'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-min-version', 'Lowest SSL/TLS version acceptable from a client.', [{ keyword: 'ssl-3.0', description: 'SSL 3.0.' }, { keyword: 'tls-1.0', description: 'TLS 1.0.' }, { keyword: 'tls-1.1', description: 'TLS 1.1.' }, { keyword: 'tls-1.2', description: 'TLS 1.2.' }, { keyword: 'tls-1.3', description: 'TLS 1.3.' }], 'tls-1.1'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-mode', 'Apply SSL offloading between the client and the FortiGate (half) or from the client to the FortiGate and from the FortiGate to the server (full).', [{ keyword: 'half', description: 'Client to FortiGate SSL.' }, { keyword: 'full', description: 'Client to FortiGate and FortiGate to Server SSL.' }], 'half'), availableWhen: isHttpsBalancedVip },
  { ...choice('ssl-pfs', 'Select the cipher suites that can be used for SSL perfect forward secrecy (PFS). Applies to both client and server sessions.', [{ keyword: 'require', description: 'Allow only Diffie-Hellman cipher-suites, so PFS is applied.' }, { keyword: 'deny', description: 'Allow only non-Diffie-Hellman cipher-suites, so PFS is not applied.' }, { keyword: 'allow', description: 'Allow use of any cipher suite so PFS may or may not be used' }], 'require'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('ssl-send-empty-frags', 'Enable/disable sending empty fragments to avoid CBC IV attacks (SSL 3.0 & TLS 1.0 only). May need to be disabled for compatibility with older systems.', true), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-server-algorithm', 'Permitted encryption algorithms for the server side of SSL full mode sessions according to encryption strength.', [{ keyword: 'high', description: 'High encryption. Allow only AES and ChaCha.' }, { keyword: 'medium', description: 'Medium encryption. Allow AES, ChaCha, 3DES, and RC4.' }, { keyword: 'low', description: 'Low encryption. Allow AES, ChaCha, 3DES, RC4, and DES.' }, { keyword: 'custom', description: 'Custom encryption. Use ssl-server-cipher-suites to select the cipher' }, { keyword: 'client', description: 'Use the same encryption algorithms for both client and server' }], 'client'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-server-max-version', 'Highest SSL/TLS version acceptable from a server. Use the client setting by default.', [{ keyword: 'ssl-3.0', description: 'SSL 3.0.' }, { keyword: 'tls-1.0', description: 'TLS 1.0.' }, { keyword: 'tls-1.1', description: 'TLS 1.1.' }, { keyword: 'tls-1.2', description: 'TLS 1.2.' }, { keyword: 'tls-1.3', description: 'TLS 1.3.' }, { keyword: 'client', description: 'Use same value as client configuration.' }], 'client'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-server-min-version', 'Lowest SSL/TLS version acceptable from a server. Use the client setting by default.', [{ keyword: 'ssl-3.0', description: 'SSL 3.0.' }, { keyword: 'tls-1.0', description: 'TLS 1.0.' }, { keyword: 'tls-1.1', description: 'TLS 1.1.' }, { keyword: 'tls-1.2', description: 'TLS 1.2.' }, { keyword: 'tls-1.3', description: 'TLS 1.3.' }, { keyword: 'client', description: 'Use same value as client configuration.' }], 'client'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('ssl-server-renegotiation', 'Enable/disable secure renegotiation to comply with RFC 5746.', true), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('ssl-server-session-state-max', 'Maximum number of FortiGate to Server SSL session states to keep.', 1, 10000, 100), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...count('ssl-server-session-state-timeout', 'Number of minutes to keep FortiGate to Server SSL session state.', 1, 14400, 60), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...choice('ssl-server-session-state-type', 'How to expire SSL sessions for the segment of the SSL connection between the server and the FortiGate.', [{ keyword: 'disable', description: 'Do not keep session states.' }, { keyword: 'time', description: 'Expire session states after this many minutes.' }, { keyword: 'count', description: 'Expire session states when this maximum is reached.' }, { keyword: 'both', description: 'Expire session states based on time or count, whichever occurs first.' }], 'both'), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('status', 'Enable/disable VIP.', true), showInGet: false },
  { ...enable('user-agent-detect', 'Enable/disable detecting device type by HTTP user-agent if no client certificate is provided.', true), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('weblogic-server', 'Enable to add an HTTP header to indicate SSL offloading for a WebLogic server.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
  { ...enable('websphere-server', 'Enable to add an HTTP header to indicate SSL offloading for a WebSphere server.', false), unimplemented: 'the application-layer load balancer (SSL offload, HTTP persistence, multiplexing) is not modelled.' },
] as const);
