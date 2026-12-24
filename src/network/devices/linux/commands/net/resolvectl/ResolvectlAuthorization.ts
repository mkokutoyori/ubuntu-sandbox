import {
  REVERT_LINK, SET_DEFAULT_ROUTE, SET_DNS_OVER_TLS, SET_DNS_SERVERS, SET_DNSSEC, SET_DOMAINS, SET_LLMNR, SET_MDNS, SET_NEGATIVE_TRUST_ANCHORS,
} from '../../../polkit/PolkitPolicies';

interface GuardedSetter { readonly action: string; readonly subject: string }

export const LINK_SETTERS: Readonly<Record<string, GuardedSetter>> = {
  dns: { action: SET_DNS_SERVERS, subject: 'DNS' },
  domain: { action: SET_DOMAINS, subject: 'domain' },
  'default-route': { action: SET_DEFAULT_ROUTE, subject: 'default route' },
  llmnr: { action: SET_LLMNR, subject: 'LLMNR' },
  mdns: { action: SET_MDNS, subject: 'MulticastDNS' },
  dnsovertls: { action: SET_DNS_OVER_TLS, subject: 'DNSOverTLS' },
  dnssec: { action: SET_DNSSEC, subject: 'DNSSEC' },
  nta: { action: SET_NEGATIVE_TRUST_ANCHORS, subject: 'DNSSEC NTA' },
};

export const settingAction = (verb: string): string => (verb === 'revert' ? REVERT_LINK : LINK_SETTERS[verb].action);

export function settingFailure(verb: string, reason: string): string {
  return verb === 'revert' ? `Failed to revert interface configuration: ${reason}` : `Failed to set ${LINK_SETTERS[verb].subject} configuration: ${reason}`;
}
