export const PREDEFINED_ENTRY_SETTINGS: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>>> = {
  'webfilter ftgd-risk-level': {
    high: { high: ['100'], low: ['91'] },
    suspicious: { high: ['90'], low: ['71'] },
    moderate: { high: ['70'], low: ['51'] },
    low: { high: ['50'], low: ['21'] },
    trustworthy: { high: ['20'], low: ['1'] },
    unrated: {},
  },
  'firewall multicast-address6': { all: { ip6: ['ff00::/8'] } },
  'firewall proxy-address': {
    'IPv4-address': { type: ['host-regex'], 'host-regex': ['^([0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])(\\.([0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])){3}$'] },
    'IPv6-address': { type: ['host-regex'], 'host-regex': ['^\\[(([0-9a-f]{0,4}:){1,7}[0-9a-f]{1,4})\\]$'] },
  },
  'system object-tagging': { default: {} },
  'system health-check-fortiguard': { Fortinet: { server: ['www.fortinet.com'], protocol: ['http'] } },
  'system replacemsg-image': {
    logo_fnet: { 'image-base64': [''] },
    logo_fguard_wf: { 'image-base64': [''] },
    logo_v3_fguard_app: { 'image-base64': [''] },
  },
  'system storage': {
    'Virtual-Disk': {
      status: ['enable'], 'media-status': ['enable'], order: ['1'], partition: ['LOGUSEDX9A793DEC'],
      device: ['/dev/vdb1'], size: ['30108'], usage: ['log'],
    },
  },
  'system custom-language': Object.fromEntries(['en', 'fr', 'sp', 'pg', 'x-sjis', 'big5', 'GB2312', 'euc-kr'].map(name => [name, { filename: [name] }])),
};
