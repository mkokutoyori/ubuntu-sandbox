export const PREDEFINED_ENTRY_SETTINGS: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>>> = {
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
