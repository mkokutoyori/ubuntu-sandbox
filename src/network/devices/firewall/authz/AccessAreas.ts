import type { AccessGroup } from './AccessMatrix';

export const CUSTOM_AREAS: Readonly<Partial<Record<AccessGroup, readonly string[]>>> = Object.freeze({
  fwgrp: ['policy', 'address', 'service', 'schedule', 'others'],
  loggrp: ['config', 'data-access', 'report-access', 'threat-weight'],
  utmgrp: [
    'antivirus', 'ips', 'webfilter', 'emailfilter', 'dlp', 'file-filter', 'application-control',
    'icap', 'voip', 'waf', 'dnsfilter', 'endpoint-control', 'videofilter', 'virtual-patch', 'casb',
  ],
  sysgrp: ['admin', 'upd', 'cfg', 'mnt'],
  netgrp: ['cfg', 'packet-capture', 'route-cfg'],
});

const FIREWALL_POLICIES = ['policy', 'policy6', 'proxy-policy', 'local-in-policy', 'local-in-policy6'];
const FIREWALL_ADDRESSES = ['address', 'address6', 'addrgrp', 'addrgrp6', 'multicast-address', 'multicast-address6'];
const UTM_AREA_OF_BRANCH: Readonly<Record<string, string>> = Object.freeze({
  antivirus: 'antivirus', ips: 'ips', webfilter: 'webfilter', emailfilter: 'emailfilter', dlp: 'dlp',
  'file-filter': 'file-filter', application: 'application-control', icap: 'icap', voip: 'voip', waf: 'waf',
  dnsfilter: 'dnsfilter', videofilter: 'videofilter', casb: 'casb', 'virtual-patch': 'virtual-patch',
});
const ADMIN_TABLES = ['admin', 'accprofile', 'api-user', 'sso-admin', 'password-policy'];

export function accessAreaOf(group: AccessGroup, path: readonly string[]): string {
  const branch = path[0] ?? '';
  const table = path[1] ?? '';
  switch (group) {
    case 'fwgrp':
      if (branch !== 'firewall') return 'others';
      if (FIREWALL_POLICIES.includes(table)) return 'policy';
      if (FIREWALL_ADDRESSES.includes(table)) return 'address';
      if (table === 'service') return 'service';
      if (table === 'schedule') return 'schedule';
      return 'others';
    case 'loggrp':
      return table === 'threat-weight' ? 'threat-weight' : 'config';
    case 'utmgrp':
      return UTM_AREA_OF_BRANCH[branch] ?? 'endpoint-control';
    case 'sysgrp':
      return branch === 'system' && ADMIN_TABLES.includes(table) ? 'admin' : 'cfg';
    case 'netgrp':
      return branch === 'router' ? 'route-cfg' : 'cfg';
    default:
      return '';
  }
}
