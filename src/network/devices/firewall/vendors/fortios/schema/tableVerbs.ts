import type { FortiTableSpec } from './types';

export interface TableVerbs {
  readonly clone: boolean;
  readonly rename: boolean;
  readonly move: boolean;
}

const MEASURED: Readonly<Record<string, TableVerbs>> = Object.freeze({
  'antivirus profile': { clone: true, rename: true, move: false },
  'dnsfilter domain-filter': { clone: false, rename: true, move: false },
  'dnsfilter profile': { clone: true, rename: true, move: false },
  'file-filter profile': { clone: true, rename: true, move: false },
  'firewall DoS-policy': { clone: false, rename: true, move: true },
  'firewall DoS-policy6': { clone: false, rename: true, move: true },
  'firewall access-proxy': { clone: false, rename: true, move: true },
  'firewall access-proxy-virtual-host': { clone: false, rename: true, move: true },
  'firewall address': { clone: false, rename: true, move: false },
  'firewall address6': { clone: false, rename: true, move: false },
  'firewall addrgrp': { clone: false, rename: true, move: false },
  'firewall addrgrp6': { clone: false, rename: true, move: false },
  'firewall central-snat-map': { clone: false, rename: false, move: true },
  'firewall ippool': { clone: false, rename: true, move: false },
  'firewall ldb-monitor': { clone: false, rename: true, move: false },
  'firewall local-in-policy': { clone: true, rename: false, move: true },
  'firewall local-in-policy6': { clone: true, rename: false, move: true },
  'firewall proxy-policy': { clone: true, rename: false, move: true },
  'firewall schedule group': { clone: false, rename: true, move: false },
  'firewall schedule onetime': { clone: false, rename: true, move: false },
  'firewall schedule recurring': { clone: false, rename: true, move: false },
  'firewall service category': { clone: true, rename: true, move: true },
  'firewall service custom': { clone: true, rename: true, move: false },
  'firewall service group': { clone: false, rename: true, move: false },
  'firewall shaping-policy': { clone: true, rename: false, move: true },
  'firewall vip': { clone: false, rename: true, move: true },
  'firewall vipgrp': { clone: false, rename: true, move: false },
  'router access-list': { clone: false, rename: false, move: false },
  'router aspath-list': { clone: false, rename: false, move: false },
  'router community-list': { clone: false, rename: false, move: false },
  'router key-chain': { clone: false, rename: false, move: false },
  'router prefix-list': { clone: false, rename: false, move: false },
  'router route-map': { clone: false, rename: false, move: false },
  'system arp-table': { clone: false, rename: true, move: false },
  'system gre-tunnel': { clone: false, rename: false, move: false },
  'system interface': { clone: false, rename: false, move: false },
  'system proxy-arp': { clone: false, rename: true, move: false },
  'system snmp community': { clone: false, rename: true, move: false },
  'system snmp mib-view': { clone: false, rename: true, move: false },
  'system switch-interface': { clone: false, rename: false, move: false },
  'system vdom-link': { clone: false, rename: false, move: false },
  'system vxlan': { clone: false, rename: false, move: false },
  'system zone': { clone: false, rename: true, move: false },
  'webfilter profile': { clone: true, rename: true, move: false },
  'webfilter search-engine': { clone: false, rename: true, move: false },
  'webfilter urlfilter': { clone: false, rename: true, move: false },
  'router static': { clone: false, rename: false, move: false },
  'firewall policy': { clone: true, rename: false, move: true },
});

export function applyTableVerbs(specs: readonly FortiTableSpec[]): readonly FortiTableSpec[] {
  return specs.map((spec) => {
    const verbs = MEASURED[spec.path.join(' ')];
    return verbs === undefined ? spec : { ...spec, verbs };
  });
}
