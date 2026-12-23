import type { PolkitRequest } from '../../../polkit/PolkitAuthority';

interface GuardedSetter {
  readonly action: string;
  readonly message: string;
  readonly subject: string;
}

const RESOLVE_ACTION = 'org.freedesktop.resolve1';

export const LINK_SETTERS: Readonly<Record<string, GuardedSetter>> = {
  dns: { action: `${RESOLVE_ACTION}.set-dns-servers`, message: 'Authentication is required to set DNS servers.', subject: 'DNS' },
  domain: { action: `${RESOLVE_ACTION}.set-domains`, message: 'Authentication is required to set domains.', subject: 'domain' },
  'default-route': { action: `${RESOLVE_ACTION}.set-default-route`, message: 'Authentication is required to set default route.', subject: 'default route' },
  llmnr: { action: `${RESOLVE_ACTION}.set-llmnr`, message: 'Authentication is required to enable or disable LLMNR.', subject: 'LLMNR' },
  mdns: { action: `${RESOLVE_ACTION}.set-mdns`, message: 'Authentication is required to enable or disable multicast DNS.', subject: 'MulticastDNS' },
  dnsovertls: { action: `${RESOLVE_ACTION}.set-dns-over-tls`, message: 'Authentication is required to enable or disable DNS over TLS.', subject: 'DNSOverTLS' },
  dnssec: { action: `${RESOLVE_ACTION}.set-dnssec`, message: 'Authentication is required to enable or disable DNSSEC.', subject: 'DNSSEC' },
  nta: {
    action: `${RESOLVE_ACTION}.set-dnssec-negative-trust-anchors`, message: 'Authentication is required to set DNSSEC Negative Trust Anchors.', subject: 'DNSSEC NTA',
  },
};

export function settingFailure(verb: string, reason: string): string {
  return verb === 'revert' ? `Failed to revert interface configuration: ${reason}` : `Failed to set ${LINK_SETTERS[verb].subject} configuration: ${reason}`;
}

export function resolvectlPolkitRequests(args: readonly string[]): PolkitRequest[] {
  const [verb, ...operands] = args.filter((word) => !word.startsWith('-'));
  const refused = (reason: string): string => settingFailure(verb, reason);
  if (verb === 'revert' && operands.length === 1) {
    return [{ action: `${RESOLVE_ACTION}.revert`, message: 'Authentication is required to reset name resolution settings.', refused }];
  }
  const setter = verb === undefined ? undefined : LINK_SETTERS[verb];
  return setter === undefined || operands.length < 2 ? [] : [{ action: setter.action, message: setter.message, refused }];
}
