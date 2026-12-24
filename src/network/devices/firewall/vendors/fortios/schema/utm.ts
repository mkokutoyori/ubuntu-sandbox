import { COMMIT_HINT_MARKER } from '../FortiMessages';
import {
  address, choice, count, enable, reference, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiRejection, type FortiTableSpec,
} from './types';
import { DNS_CATEGORY_FILTERS, WEB_CATEGORY_FILTERS } from './categoryFilters';
import { DEFAULT_SEARCH_ENGINES } from '../../../inspection/SearchEngines';
import { isValidIPv6 } from '../../../../../core/ip';
import { parseIpsSignature } from '../../../inspection/IpsEngine';
import { applicationNameOfId } from '../../../inspection/ApplicationSignatures';
import { invalidQuarantineExpiry, invalidUnsignedInteger } from './rejections';
import { quarantineSeconds } from '../../../policy/BannedSources';
import {
  DEFAULT_OVERSIZE_LIMIT_MB, MIN_OVERSIZE_LIMIT_MB, MAX_OVERSIZE_LIMIT_MB,
} from '../../../inspection/StreamAssembler';

const NO_SIGNATURES = 'this simulator has no FortiGuard signature database, and will '
  + 'have none. Accepting the profile would install an inspection that never '
  + 'inspects — the worst possible defect, since a learner would believe a threat '
  + 'was blocked.';

const isZero = (value: string): boolean => value === '0';

const NO_WIRE_CLOCK = 'frames are delivered synchronously, with no wire clock, so a '
  + 'shaper cannot slow anything down. Counting without limiting would let a learner '
  + 'believe the limit applies.';

const SCAN_ACTIONS = [
  { keyword: 'block', description: 'Block the infected file.' },
  { keyword: 'monitor', description: 'Log the detection and let the file through.' },
  { keyword: 'disable', description: 'Do not scan.' },
];

function scanChannel(name: string, help: string): FortiTableSpec {
  return {
    path: [name],
    kind: 'object',
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder: 1,
    help,
    attributes: [
      choice('av-scan', 'Enable/disable AV scan service.', SCAN_ACTIONS, 'block'),
      choice('outbreak-prevention', 'Enable virus outbreak prevention service.',
        SCAN_ACTIONS, 'disable'),
    ],
    onCommit() {},
  };
}

function multiChoice(
  name: string, help: string, values: readonly string[], defaults: readonly string[] = [],
): FortiAttributeSpec {
  return {
    name, help, quoted: false, multiValue: true,
    parts: [{ name, type: 'ENUM', description: help, values: values.map(keyword => ({ keyword, description: help })) }],
    defaultValue: [...defaults],
  };
}

const ENABLED = true;

const NAC_QUARANTINE: FortiTableSpec = {
  path: ['nac-quar'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 400.9,
  help: 'Configure AntiVirus quarantine settings.',
  attributes: [
    choice('infected', 'Enable/Disable quarantining infected hosts to the banned user list.', [
      { keyword: 'none', description: 'Do not quarantine infected hosts.' },
      { keyword: 'quar-src-ip', description: "Quarantine all traffic from the infected hosts source IP." },
    ], 'none'),
    { ...word('expiry', 'Duration of quarantine.', '5m'), quoted: false, rejects: invalidQuarantineExpiry },
    enable('log', 'Enable/disable AntiVirus quarantine logging.'),
  ],
};

function infectedQuarantine(profile: FortiObjectView): number | undefined {
  if (profile.childSetting('nac-quar', 'infected')[0] !== 'quar-src-ip') return undefined;
  return quarantineSeconds(profile.childSetting('nac-quar', 'expiry')[0] || '5m');
}

export const ANTIVIRUS_PROFILE: FortiTableSpec = {
  path: ['antivirus', 'profile'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 400,
  help: 'Configure AntiVirus profiles.',
  attributes: [
    { ...word('name', 'Profile name.'), readOnly: true },
    text('comment', 'Comment.'),
    { ...word('replacemsg-group', 'Replacement message group customized for this profile.'), acceptsEmptyValue: true },
    choice('feature-set', 'Flow/proxy feature set.', [
      { keyword: 'flow', description: 'Flow-based inspection.' },
      { keyword: 'proxy', description: 'Proxy-based inspection.' },
    ], 'flow'),
    choice('mobile-malware-db', 'Enable/disable using the mobile malware signature database.', [
      { keyword: 'disable', description: 'Do not use the mobile malware signature database.' },
      { keyword: 'enable', description: 'Also use the mobile malware signature database.' },
    ], 'enable'),
    enable('outbreak-prevention-archive-scan', 'Enable/disable outbreak-prevention archive scanning.', ENABLED),
    enable('external-blocklist-enable-all', 'Enable/disable all external blocklists.'),
    enable('av-virus-log', 'Enable/disable AntiVirus logging.', ENABLED),
    enable('extended-log', 'Enable/disable extended logging.'),
  ],
  children: [
    scanChannel('http', 'Configure HTTP AntiVirus options.'),
    scanChannel('ftp', 'Configure FTP AntiVirus options.'),
    scanChannel('smtp', 'Configure SMTP AntiVirus options.'),
    NAC_QUARANTINE,
  ],
  onCommit(object, context) {
    context.device.applyAntivirusProfile({
      name: object.key,
      http: channelAction(object, 'http'),
      ftp: channelAction(object, 'ftp'),
      smtp: channelAction(object, 'smtp'),
      quarantineSec: infectedQuarantine(object),
      comment: object.effective('comment')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeAntivirusProfile(key);
  },
};

const RATING_NOT_CARRIED = 'the rating table of this simulator rates host names, so there is no rating of the server address and no explicit CONNECT request to bypass.';

const FTGD_OPTIONS: FortiAttributeSpec = {
  name: 'options', help: 'Options for FortiGuard Web Filter.', quoted: false, multiValue: true,
  parts: [{
    name: 'options', type: 'ENUM', description: 'Options for FortiGuard Web Filter.',
    values: [
      { keyword: 'error-allow', description: 'Allow web pages with a rating error to pass through.' },
      { keyword: 'rate-server-ip', description: 'Rate the server IP in addition to the domain name.' },
      { keyword: 'connect-request-bypass', description: 'Bypass connection which has CONNECT request.' },
      { keyword: 'ftgd-disable', description: 'Disable FortiGuard scanning.' },
    ],
  }],
  unimplementedValues: { 'rate-server-ip': RATING_NOT_CARRIED, 'connect-request-bypass': RATING_NOT_CARRIED },
  defaultValue: [], showDefault: true, unsetWhenEmpty: true,
};

export const WEBFILTER_PROFILE: FortiTableSpec = {
  path: ['webfilter', 'profile'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 410,
  help: 'Configure Web filter profiles.',
  attributes: [
    { ...word('name', 'Profile name.'), readOnly: true },
    text('comment', 'Comment.'),
    choice('feature-set', 'Flow/proxy feature set.', [
      { keyword: 'flow', description: 'Flow-based inspection.' },
      { keyword: 'proxy', description: 'Proxy-based inspection.' },
    ], 'flow'),
    { ...word('replacemsg-group', 'Replacement message group.'), acceptsEmptyValue: true },
    multiChoice('options', 'Options.', ['cookiefilter', 'block-invalid-url']),
    enable('https-replacemsg', 'Enable replacement messages for HTTPS.', ENABLED),
    choice('web-flow-log-encoding', 'Log encoding in flow mode.', [
      { keyword: 'utf-8', description: 'UTF-8 encoding.' },
      { keyword: 'punycode', description: 'Punycode encoding.' },
    ], 'utf-8'),
    multiChoice('ovrd-perm', 'Permitted override types.',
      ['bannedword-override', 'urlfilter-override', 'fortiguard-wf-override', 'contenttype-check-override']),
    choice('post-action', 'Action taken for HTTP POST traffic.', [
      { keyword: 'normal', description: 'Normal, POST requests are allowed.' },
      { keyword: 'block', description: 'POST requests are blocked.' },
    ], 'normal'),
    enable('wisp', 'Enable/disable web proxy WISP.'),
    enable('log-all-url', 'Enable/disable logging all URLs visited.'),
    enable('web-content-log', 'Enable/disable logging logging blocked web content.', ENABLED),
    enable('web-filter-command-block-log', 'Enable/disable logging blocked commands.', ENABLED),
    enable('web-filter-cookie-log', 'Enable/disable logging cookie filtering.', ENABLED),
    enable('web-url-log', 'Enable/disable logging URL filtering.', ENABLED),
    enable('web-invalid-domain-log', 'Enable/disable logging invalid domain names.', ENABLED),
    enable('web-ftgd-err-log', 'Enable/disable logging rating errors.', ENABLED),
    enable('extended-log', 'Enable/disable extended logging.'),
  ],
  children: [
    {
      path: ['web'],
      kind: 'object',
      scope: 'vdom',
      accessGroup: 'utmgrp',
      renderOrder: 411,
      help: 'Configure web content filtering.',
      getAfter: 'post-action',
      attributes: [
        count('bword-threshold', 'Banned word score threshold.', 0, 2147483647, 10),
        count('bword-table', 'Banned word table ID.', 0, 4294967295, 0),
        count('content-header-list', 'Content header list.', 0, 4294967295, 0),
        enable('blocklist', 'Enable/disable automatic addition of URLs detected by FortiSandbox to blocklist.'),
        { ...count('urlfilter-table', 'URL filter table ID.', 0, 65535, 0), referenceTo: ['webfilter urlfilter'], referenceExempts: isZero, datasourceReference: true },
        {
          name: 'safe-search', help: 'Safe search type.', quoted: false, multiValue: true,
          parts: [{
            name: 'safe-search', type: 'ENUM', description: 'Safe search type.',
            values: [
              { keyword: 'url', description: 'Insert safe search string into URL.' },
              { keyword: 'header', description: 'Insert safe search header.' },
            ],
          }],
          defaultValue: [],
        },
        choice('youtube-restrict', 'YouTube EDU filter level.', [
          { keyword: 'none', description: 'Full access for YouTube.' },
          { keyword: 'strict', description: 'Strict access for YouTube.' },
          { keyword: 'moderate', description: 'Moderate access for YouTube.' },
        ], 'none'),
        word('vimeo-restrict', 'Set Vimeo-restrict ("7" = don\'t show mature content, "134" = don\'t show unrated and mature content). A value of cookie "content_rating".'),
      ],
      onCommit() {},
    },
    {
      path: ['ftgd-wf'],
      kind: 'object',
      scope: 'vdom',
      accessGroup: 'utmgrp',
      renderOrder: 412,
      help: 'Configure FortiGuard Web Filter service.',
      children: [WEB_CATEGORY_FILTERS],
      getAfter: 'post-action',
      attributes: [FTGD_OPTIONS],
      onCommit() {},
    },
  ],
  onCommit(object, context) {
    context.device.applyWebFilterProfile({
      name: object.key,
      urlFilterTable: tableReference(object, 'web', 'urlfilter-table'),
      categoryFilters: categoryEntries(object, 'ftgd-wf'),
      logAllUrl: object.effective('log-all-url')[0] === 'enable',
      featureSet: object.effective('feature-set')[0] ?? 'flow',
      safeSearch: object.childSetting('web', 'safe-search'),
      youtubeRestrict: object.childSetting('web', 'youtube-restrict')[0] ?? 'none',
      vimeoRestrict: object.childSetting('web', 'vimeo-restrict')[0] ?? '',
      comment: object.effective('comment')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeWebFilterProfile(key);
  },
};

const DNS_NO_BOTNET_FEED = 'this firewall carries no FortiGuard botnet C&C domain feed, so no lookup could be classified as botnet; blocked domains come from the domain filter table and the FortiGuard categories (config ftgd-dns).';

export const DNSFILTER_PROFILE: FortiTableSpec = {
  path: ['dnsfilter', 'profile'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 420,
  help: 'Configure DNS domain filter profiles.',
  attributes: [
    { ...word('name', 'Profile name.'), readOnly: true },
    text('comment', 'Comment.'),
    enable('log-all-domain', 'Enable/disable logging of all domains visited.'),
    enable('sdns-ftgd-err-log', 'Enable/disable FortiGuard SDNS rating error logging.', ENABLED),
    enable('sdns-domain-log', 'Enable/disable domain filtering and botnet domain logging.', ENABLED),
    choice('block-action', 'Action to take for blocked domains.', [
      { keyword: 'block', description: 'Return NXDOMAIN for blocked domains.' },
      { keyword: 'redirect', description: 'Redirect blocked domains to SDNS portal.' },
      { keyword: 'block-sevrfail', description: 'Return SERVFAIL for blocked domains.' },
    ], 'redirect'),
    { ...enable('block-botnet', 'Enable/disable blocking botnet C&C DNS lookups.', false), unimplemented: DNS_NO_BOTNET_FEED },
    choice('safe-search', 'Enable/disable Google, Bing, YouTube, Qwant, DuckDuckGo safe search.', [
      { keyword: 'disable', description: 'Disable Google, Bing, YouTube, Qwant, DuckDuckGo safe search.' },
      { keyword: 'enable', description: 'Enable Google, Bing, YouTube, Qwant, DuckDuckGo safe search.' },
    ], 'disable'),
    choice('strip-ech', 'Enable/disable removal of the encrypted client hello service parameter.', [
      { keyword: 'disable', description: 'Disable removal of the encrypted client hello service parameter.' },
      { keyword: 'enable', description: 'Enable removal of the encrypted client hello service parameter.' },
    ], 'enable'),
    address('redirect-portal', 'IPv4 address of the SDNS redirect portal.', '0.0.0.0'),
    {
      name: 'redirect-portal6', help: 'IPv6 address of the SDNS redirect portal.', quoted: false,
      parts: [{ name: 'redirect-portal6', type: 'WORD', description: 'IPv6 address of the SDNS redirect portal.' }],
      defaultValue: ['::'],
    },
  ],
  children: [
    {
      path: ['domain-filter'],
      kind: 'object',
      scope: 'vdom',
      accessGroup: 'utmgrp',
      renderOrder: 421,
      help: 'Configure domain filter settings.',
      getAfter: 'comment',
      attributes: [
        { ...count('domain-filter-table', 'Domain filter table ID.', 0, 65535, 0), referenceTo: ['dnsfilter domain-filter'], referenceExempts: isZero, datasourceReference: true },
      ],
      onCommit() {},
    },
    {
      path: ['ftgd-dns'],
      kind: 'object',
      scope: 'vdom',
      accessGroup: 'utmgrp',
      renderOrder: 422,
      help: 'Configure FortiGuard DNS Filter.',
      children: [DNS_CATEGORY_FILTERS],
      getAfter: 'comment',
      attributes: [],
      onCommit() {},
    },
  ],
  onCommit(object, context) {
    const portal6 = object.effective('redirect-portal6')[0] ?? '::';
    if (portal6 !== '::' && !isValidIPv6(portal6)) return `value parse error: ${portal6} is not an IPv6 address`;
    context.device.applyDnsFilterProfile({
      name: object.key,
      blockAction: (object.effective('block-action')[0] ?? 'redirect') as 'block' | 'redirect' | 'block-sevrfail',
      redirectPortal: object.effective('redirect-portal')[0] ?? '0.0.0.0',
      redirectPortal6: portal6 === '::' ? undefined : portal6,
      domainFilterTable: tableReference(object, 'domain-filter', 'domain-filter-table'),
      categoryFilters: categoryEntries(object, 'ftgd-dns'),
      comment: object.effective('comment')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeDnsFilterProfile(key);
  },
};

function fileDirection(value: string): 'any' | 'incoming' | 'outgoing' {
  return value === 'incoming' || value === 'outgoing' ? value : 'any';
}

function unknownIpsSeverity(value: string): FortiRejection | null {
  return value === '' || value === 'all' || IPS_SEVERITIES.includes(value) ? null : {
    lines: [`user define attr severity parse operator return error ${value}`, '', 'internal error in the end'], code: -160, bare: true,
  };
}

const FILE_FILTER_PROTOCOLS: readonly string[] = ['http', 'ftp', 'smtp', 'imap', 'pop3', 'cifs'];

export const FILE_FILTER_PROFILE: FortiTableSpec = {
  path: ['file-filter', 'profile'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 430,
  help: 'Configure file-filter profiles.',
  attributes: [
    { ...word('name', 'Profile name.'), readOnly: true },
    text('comment', 'Comment.'),
    choice('feature-set', 'Flow/proxy feature set.', [
      { keyword: 'flow', description: 'Flow-based inspection.' },
      { keyword: 'proxy', description: 'Proxy-based inspection.' },
    ], 'flow'),
    { ...reference('replacemsg-group', 'Replacement message group.', ['system replacemsg-group'], ''), acceptsEmptyValue: true, datasourceReference: true },
    enable('log', 'Enable/disable file-filter logging.', true),
    enable('extended-log', 'Enable/disable file-filter extended logging.'),
    enable('scan-archive-contents', 'Enable/disable archive contents scan.', true),
  ],
  children: [
    {
      path: ['rules'],
      kind: 'table',
      keyType: 'name',
      ordered: true,
      scope: 'vdom',
      accessGroup: 'utmgrp',
      renderOrder: 431,
      help: 'File filter rules.',
      attributes: [
        text('comment', 'Comment.'),
        {
          name: 'protocol',
          help: 'Protocols to apply the rule to.',
          quoted: false,
          multiValue: true,
          parts: [{
            name: 'protocol', type: 'ENUM', description: 'Protocol.',
            values: [
              { keyword: 'http', description: 'Filter on HTTP.' },
              { keyword: 'ftp', description: 'Filter on FTP.' },
              { keyword: 'smtp', description: 'Filter on SMTP.' },
              { keyword: 'imap', description: 'Filter on IMAP.' },
              { keyword: 'pop3', description: 'Filter on POP3.' },
              { keyword: 'mapi', description: 'Filter on MAPI. (Proxy mode only.)' },
              { keyword: 'cifs', description: 'Filter on CIFS.' },
              { keyword: 'ssh', description: 'Filter on SFTP and SCP. (Proxy mode only.)' },
              { keyword: 'websocket', description: 'Filter on WEBSOCKET. (Proxy mode only.)' },
            ],
          }],
          defaultValue: FILE_FILTER_PROTOCOLS,
        },
        choice('action', 'Action taken for the matched file.', [
          { keyword: 'block', description: 'Block the file.' },
          { keyword: 'log-only', description: 'Log the file and let it through.' },
        ], 'log-only'),
        choice('direction', 'Traffic direction.', [
          { keyword: 'any', description: 'Any direction.' },
          { keyword: 'incoming', description: "Match files transmitted in the session's reply direction." },
          { keyword: 'outgoing', description: "Match files transmitted in the session's originating direction." },
        ], 'any'),
        choice('password-protected', 'Match password-protected files.', [
          { keyword: 'yes', description: 'Match only password-protected files.' },
          { keyword: 'any', description: 'Match any file.' },
        ], 'any'),
        {
          name: 'file-type',
          help: 'Select file types recognised by their magic number.',
          quoted: true,
          multiValue: true,
          datasourceReference: true,
          parts: [{
            name: 'file-type', type: 'ENUM', description: 'File type.',
            values: [
              { keyword: 'exe', description: 'Windows executable (MZ).' },
              { keyword: 'zip', description: 'ZIP archive (PK).' },
              { keyword: 'pdf', description: 'PDF document (%PDF-).' },
              { keyword: 'elf', description: 'ELF binary.' },
              { keyword: 'gzip', description: 'gzip archive.' },
              { keyword: 'gif', description: 'GIF image.' },
              { keyword: 'png', description: 'PNG image.' },
              { keyword: 'jpeg', description: 'JPEG image.' },
              { keyword: 'msi', description: 'Windows installer (OLE compound file).' },
              { keyword: 'bat', description: 'Windows batch script.' },
            ],
          }],
          unimplementedValues: {
            bat: 'a batch script has no magic number; this build recognises a file '
              + 'type by its leading bytes, so `bat` could never match.',
          },
          defaultValue: [],
        },
      ],
      onCommit() {},
    },
  ],
  onCommit(object, context) {
    context.device.applyFileFilterProfile({
      name: object.key,
      entries: listOf(object, 'rules').map(entry => ({
        id: entry.key,
        fileTypes: [...entry.effective('file-type')],
        protocols: [...entry.effective('protocol')],
        action: field(entry, 'action') === 'block' ? 'block' : 'monitor',
        direction: fileDirection(field(entry, 'direction')),
        passwordProtectedOnly: field(entry, 'password-protected') === 'yes',
      })),
      scanArchiveContents: object.effective('scan-archive-contents')[0] !== 'disable',
      log: object.effective('log')[0] !== 'disable',
      comment: object.effective('comment')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeFileFilterProfile(key);
  },
};

export const SSL_SSH_PROFILE: FortiTableSpec = {
  path: ['firewall', 'ssl-ssh-profile'],
  getListColumns: ['use-ssl-server'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 440,
  help: 'Configure SSL/SSH protocol options.',
  predefined: [
    'certificate-inspection', 'deep-inspection',
    'no-inspection', 'custom-deep-inspection',
  ],
  attributes: [
    { ...word('name', 'Profile name.'), readOnly: true },
    text('comment', 'Comment.'),
    choice('server-cert-mode', 'How the server certificate is handled.', [
      { keyword: 're-sign', description: 'Re-sign the server certificate with the CA below.' },
      { keyword: 'replace', description: 'Replace it with a certificate of this FortiGate.' },
    ], 're-sign'),
    reference('caname', 'CA certificate used by SSL inspection.',
      ['vpn certificate local'], 'Fortinet_CA_SSL'),
    reference('untrusted-caname', 'CA used when the server certificate is untrusted.',
      ['vpn certificate local'], 'Fortinet_CA_Untrusted'),
    reference('server-cert', 'Certificate presented under `replace` mode.',
      ['vpn certificate local']),
  ],
  children: [
    {
      path: ['ssl-exempt'],
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'vdom',
      accessGroup: 'utmgrp',
      renderOrder: 442,
      help: 'Servers to exempt from SSL inspection.',
      attributes: [
        { ...word('id', 'Entry identifier.'), readOnly: true },
        choice('type', 'Type of the exemption.', [
          { keyword: 'fortiguard-category', description: 'Exempt a FortiGuard category.' },
          { keyword: 'address', description: 'Exempt an IPv4 address object.' },
          { keyword: 'address6', description: 'Exempt an IPv6 address object.' },
          { keyword: 'wildcard-fqdn', description: 'Exempt a wildcard FQDN object.' },
          { keyword: 'regex', description: 'Exempt hosts matching a regular expression.' },
        ], 'fortiguard-category'),
        count('fortiguard-category', 'FortiGuard category identifier.', 0, 255, 0),
        reference('address', 'IPv4 address object to exempt.', ['firewall address']),
        reference('address6', 'IPv6 address object to exempt.', ['firewall address6']),
        reference('wildcard-fqdn', 'Wildcard FQDN object to exempt.',
          ['firewall wildcard-fqdn custom']),
        word('regex', 'Regular expression matched against the server name.'),
      ],
    },
    {
      path: ['https'],
      kind: 'object',
      scope: 'vdom',
      accessGroup: 'utmgrp',
      renderOrder: 441,
      help: 'Configure HTTPS options.',
      attributes: [
        {
          name: 'ports', help: 'Ports to scan for content.', quoted: false,
          multiValue: true,
          parts: [{ name: 'ports', type: 'INT', description: 'Port number.', range: [1, 65535] }],
          defaultValue: ['443'],
        },
        {
          ...choice('status', 'Configure protocol inspection status.', [
            { keyword: 'disable', description: 'Do not inspect.' },
            {
              keyword: 'certificate-inspection',
              description: 'Read the SNI of the ClientHello without decrypting.',
            },
            {
              keyword: 'deep-inspection',
              description: 'Intercept and decrypt the session.',
            },
          ], 'certificate-inspection'),
        },
        choice('min-allowed-ssl-version', 'Minimum SSL version to be allowed. Flow-based inspection does not support SSL version control.', [
          { keyword: 'ssl-3.0', description: 'SSL 3.0.' },
          { keyword: 'tls-1.0', description: 'TLS 1.0.' },
          { keyword: 'tls-1.1', description: 'TLS 1.1.' },
          { keyword: 'tls-1.2', description: 'TLS 1.2.' },
          { keyword: 'tls-1.3', description: 'TLS 1.3.' },
        ], 'tls-1.1'),
        choice('client-certificate', 'Action based on received client certificate.', [
          { keyword: 'bypass', description: 'Bypass the session.' },
          { keyword: 'inspect', description: 'Inspect the session.' },
          { keyword: 'block', description: 'Block the session.' },
        ], 'bypass'),
        choice('sni-server-cert-check', 'Check the SNI in the client hello message with the CN or SAN fields in the returned server certificate.', [
          { keyword: 'enable', description: 'Check the SNI against the certificate; if mismatched, use the certificate CN for URL filtering.' },
          { keyword: 'strict', description: 'Check the SNI against the certificate; if mismatched, close the connection.' },
          { keyword: 'disable', description: 'Do not check the SNI against the certificate.' },
        ], 'enable'),
        choice('untrusted-server-cert', 'Action based on server certificate is not issued by a trusted CA.', [
          { keyword: 'allow', description: 'Allow the server certificate.' },
          { keyword: 'block', description: 'Block the session.' },
          { keyword: 'ignore', description: 'Re-sign the server certificate as trusted.' },
        ], 'allow'),
      ],
      onCommit() {},
    },
  ],
  onCommit(object, context) {
    const declared = object.childSetting('https', 'status')[0] ?? 'certificate-inspection';

    context.device.applySslSshProfile({
      name: object.key,
      httpsMode: declared,
      httpsPorts: channelPorts(object, 'https', 443),
      caName: object.effective('caname')[0] ?? 'Fortinet_CA_SSL',
      untrustedCaName: object.effective('untrusted-caname')[0] ?? 'Fortinet_CA_Untrusted',
      serverCertMode: object.effective('server-cert-mode')[0] ?? 're-sign',
      untrustedCert: object.childSetting('https', 'untrusted-server-cert')[0] ?? 'allow',
      sniServerCertCheck: object.childSetting('https', 'sni-server-cert-check')[0] ?? 'enable',
      minSslVersion: object.childSetting('https', 'min-allowed-ssl-version')[0] ?? 'tls-1.1',
      clientCertificate: object.childSetting('https', 'client-certificate')[0] ?? 'bypass',
      exemptions: object.childEntries('ssl-exempt').map(entry => ({
        type: entry.effective('type')[0] ?? 'fortiguard-category',
        category: Number.parseInt(entry.effective('fortiguard-category')[0] ?? '0', 10),
        regex: entry.effective('regex')[0] || entry.effective('wildcard-fqdn')[0] || undefined,
        addressName: entry.effective('address')[0] || entry.effective('address6')[0] || undefined,
      })),
      comment: object.effective('comment')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeSslSshProfile(key);
  },
};

export const PROTOCOL_OPTIONS: FortiTableSpec = {
  path: ['firewall', 'profile-protocol-options'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 450,
  help: 'Configure protocol options.',
  predefined: ['default'],
  attributes: [
    { ...word('name', 'Profile name.'), readOnly: true },
    text('comment', 'Comment.'),
  ],
  children: [
    portChannel('http', 'Configure HTTP protocol options.', '80'),
    portChannel('https', 'Configure HTTPS protocol options.', '443'),
    portChannel('ftp', 'Configure FTP protocol options.', '21', ['splice']),
    portChannel('dns', 'Configure DNS protocol options.', '53'),
  ],
  onCommit(object, context) {
    context.device.applyProtocolOptions({
      name: object.key,
      httpPorts: channelPorts(object, 'http', 80),
      httpsPorts: channelPorts(object, 'https', 443),
      ftpPorts: channelPorts(object, 'ftp', 21),
      dnsPorts: channelPorts(object, 'dns', 53),
      oversizeLimitMb: channelNumber(object, 'http', 'oversize-limit',
        DEFAULT_OVERSIZE_LIMIT_MB),
      blockOversize: object.childSetting('http', 'options').includes('oversize'),
      comment: object.effective('comment')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeProtocolOptions(key);
  },
};

function portChannel(name: string, help: string, byDefault: string, extraOptions: readonly string[] = []): FortiTableSpec {
  return {
    path: [name],
    kind: 'object',
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder: 451,
    help,
    attributes: [
      {
        name: 'ports', help: 'Ports to scan for content.', quoted: false,
        multiValue: true,
        parts: [{ name: 'ports', type: 'INT', description: 'Port number.', range: [1, 65535] }],
        defaultValue: [byDefault],
      },
      enable('status', 'Enable/disable the active status of scanning.', true),
      count('oversize-limit',
        'Maximum in-memory file size that can be scanned, in megabytes.',
        MIN_OVERSIZE_LIMIT_MB, MAX_OVERSIZE_LIMIT_MB, DEFAULT_OVERSIZE_LIMIT_MB),
      {
        ...choice('options', 'One or more options that can be applied to the session.', [
          {
            keyword: 'oversize',
            description: 'Block files larger than oversize-limit instead of'
              + ' letting them through unscanned.',
          },
          ...extraOptions.map(keyword => ({ keyword, description: keyword })),
        ], ''),
        multiValue: true,
        defaultValue: [],
      },
    ],
    onCommit() {},
  };
}

const applicationSelected = (entry: FortiObjectView): boolean => entry.effective('application').length > 0;
const applicationFilter = (entry: FortiObjectView): boolean => entry.effective('application').length === 0;
const appQuarantineOn = (entry: FortiObjectView): boolean => entry.effective('quarantine')[0] === 'attacker';

export const APPLICATION_LIST: FortiTableSpec = {
  path: ['application', 'list'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 460,
  help: 'Configure application control lists.',
  attributes: [
    { ...word('name', 'List name.'), readOnly: true },
    text('comment', 'Comment.'),
    { ...word('replacemsg-group', 'Replacement message group.'), acceptsEmptyValue: true },
    enable('extended-log', 'Enable/disable extended logging.'),
    choice('other-application-action', 'Action for an application with no entry.', [
      { keyword: 'pass', description: 'Let it through.' },
      { keyword: 'block', description: 'Block it.' },
    ], 'pass'),
    enable('app-replacemsg', 'Enable/disable replacement messages for blocked applications.', ENABLED),
    enable('other-application-log', 'Enable/disable logging for other applications.'),
    enable('enforce-default-app-port', 'Enable/disable default application port enforcement for allowed applications.'),
    enable('force-inclusion-ssl-di-sigs', 'Enable/disable forced inclusion of SSL deep inspection signatures.'),
    choice('unknown-application-action', 'Pass or block traffic from unknown applications.', [
      { keyword: 'pass', description: 'Pass or allow unknown applications.' },
      { keyword: 'block', description: 'Drop or block unknown applications.' },
    ], 'pass'),
    enable('unknown-application-log', 'Enable/disable logging for unknown applications.'),
    { ...multiChoice('p2p-block-list', 'P2P applications to be blocked.', ['skype', 'edonkey', 'bittorrent']), unsetWhenEmpty: true },
    enable('deep-app-inspection', 'Enable/disable deep application inspection.', ENABLED),
    multiChoice('options', 'Basic application protocol signatures allowed by default.',
      ['allow-dns', 'allow-icmp', 'allow-http', 'allow-ssl'], ['allow-dns']),
    enable('control-default-network-services', 'Enable/disable enforcement of protocols over selected ports.'),
  ],
  children: [
    {
      path: ['entries'],
      kind: 'table',
      keyType: 'integer',
      ordered: true,
      scope: 'vdom',
      accessGroup: 'utmgrp',
      renderOrder: 464,
      help: 'Application control entries.',
      attributes: [
        { ...word('id', 'Entry identifier.'), readOnly: true },
        { ...word('protocols', 'Application protocol filter.', 'all'), quoted: false, availableWhen: applicationFilter },
        { ...word('vendor', 'Application vendor filter.', 'all'), quoted: false, availableWhen: applicationFilter },
        { ...word('technology', 'Application technology filter.', 'all'), quoted: false, availableWhen: applicationFilter },
        { ...word('behavior', 'Application behavior filter.', 'all'), quoted: false, availableWhen: applicationFilter },
        { name: 'popularity', help: 'Application popularity filter (1 - 5, from least to most popular).', quoted: false, multiValue: true,
          parts: [{ name: 'level', type: 'INT', description: 'Popularity level.', range: [1, 5] }], defaultValue: ['1', '2', '3', '4', '5'], availableWhen: applicationFilter },
        { name: 'risk', help: 'Risk, or impact, of allowing traffic from this application to occur (1 - 5; Low, Elevated, Medium, High, and Critical).', quoted: false, multiValue: true,
          parts: [{ name: 'level', type: 'INT', description: 'Risk, or impact, of allowing traffic from this application to occur (1 - 5; Low, Elevated, Medium, High, and Critical).' }], defaultValue: [], omittedWhenEmpty: true, availableWhen: applicationSelected },
        { name: 'category', help: 'Category ID list.', quoted: false, multiValue: true,
          parts: [{ name: 'category', type: 'WORD', description: 'Category ID.' }], defaultValue: [], omittedWhenEmpty: true },
        { name: 'application', help: 'ID of allowed Application.', quoted: false, multiValue: true,
          parts: [{ name: 'id', type: 'INT', description: 'Application IDs.', range: [0, 4294967295] }], defaultValue: [], omittedWhenEmpty: true,
          rejects: invalidUnsignedInteger },
        choice('action', 'Action taken for the matched application.', [
          { keyword: 'pass', description: 'Let the flow through.' },
          { keyword: 'block', description: 'Block the flow.' },
          { keyword: 'reset', description: 'Reset the connection.' },
        ], 'block'),
        enable('log', 'Enable/disable logging for this application list entry.', true),
        enable('log-packet', 'Enable/disable packet logging.', false),
        { ...count('rate-count', 'Count of the rate.', 0, 65535, 0), availableWhen: applicationSelected },
        { ...count('rate-duration', 'Duration (sec) of the rate.', 1, 65535, 60), availableWhen: applicationSelected },
        { ...choice('rate-mode', 'Rate limit mode.', [
          { keyword: 'periodical', description: 'Allow configured number of packets every rate-duration.' },
          { keyword: 'continuous', description: 'Block packets once the rate is reached.' },
        ], 'continuous'), availableWhen: applicationSelected },
        { ...choice('rate-track', 'Track the packet protocol field.', [
          { keyword: 'none', description: 'none' },
          { keyword: 'src-ip', description: 'Source IP.' },
          { keyword: 'dest-ip', description: 'Destination IP.' },
          { keyword: 'dhcp-client-mac', description: 'DHCP client.' },
          { keyword: 'dns-domain', description: 'DNS domain.' },
        ], 'none'), availableWhen: applicationSelected },
        count('session-ttl', 'Session TTL (0 = default).', 0, 4294967295, 0),
        choice('quarantine', 'Quarantine method.', [
          { keyword: 'none', description: 'Quarantine is disabled.' },
          { keyword: 'attacker', description: "Block all traffic sent from attacker's IP address." },
        ], 'none'),
        { ...word('quarantine-expiry', 'Duration of quarantine.', '5m'), showDefault: true, quoted: false, availableWhen: appQuarantineOn, rejects: invalidQuarantineExpiry },
        { ...enable('quarantine-log', 'Enable/disable quarantine logging.', true), availableWhen: appQuarantineOn },
      ],
    },
  ],
  onCommit(object, context) {
    context.device.applyApplicationList({
      name: object.key,
      entries: listOf(object, 'entries').flatMap(entry =>
        [...entry.effective('application')].flatMap(identifier => applicationNameOfId(Number(identifier)) ?? []).map(application => ({
          id: entry.key,
          application,
          action: field(entry, 'action') === 'pass' ? 'allow' : 'block',
          log: entry.effective('log')[0] !== 'disable',
          quarantineSec: appQuarantineOn(entry) ? quarantineSeconds(field(entry, 'quarantine-expiry')) : undefined,
        }))),
      otherApplicationAction: object.effective('other-application-action')[0] ?? 'pass',
      comment: object.effective('comment')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeApplicationList(key);
  },
};

const IPS_NO_DB = 'this firewall carries no FortiGuard signature feed, so the signatures a CVE, a vulnerability type or a botnet list select do not exist; custom signatures (config ips custom) are the ones it evaluates.';
const IPS_NO_RATE = 'needs a per-attacker rate tracker over the matched signature, which the inspection engine does not keep.';
const IPS_NO_PACKET_LOG = 'needs a packet capture store attached to log records; the log records here carry no packet.';

function listAttribute(name: string, help: string): FortiAttributeSpec {
  return { name, help, quoted: false, multiValue: true, parts: [{ name, type: 'WORD', description: help }], defaultValue: [] };
}

const IPS_SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'];

export const IPS_CUSTOM: FortiTableSpec = {
  path: ['ips', 'custom'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 466,
  help: 'Configure IPS custom signature.',
  attributes: [
    { ...word('tag', 'Signature tag.'), readOnly: true },
    { ...text('signature', 'Custom signature enclosed in single quotes.'),
      allowsReservedCharacters: true },
    { ...count('rule-id', 'Signature ID. Read-only.', 0, 4294967295, 0), readOnly: true, showInGet: true, hidden: true },
    { rejects: unknownIpsSeverity, ...word('severity', 'Relative severity of the signature, from info to critical. Log messages generated by the signature include the severity.'), unsetWhenEmpty: true },
    { ...word('location', 'Protect client or server traffic.'), unsetWhenEmpty: true },
    { ...word('os', 'Operating system(s) that the signature protects. Blank for all operating systems.'), unsetWhenEmpty: true },
    { ...word('application', 'Applications to be protected. Blank for all applications.'), unsetWhenEmpty: true },
    { ...word('protocol', 'Protocol(s) that the signature scans. Blank for all protocols.'), unsetWhenEmpty: true },
    enable('status', 'Enable/disable this signature.', true),
    enable('log', 'Enable/disable logging.', true),
    enable('log-packet', 'Enable/disable packet logging.', false),
    choice('action', 'Default action (pass or block) for this signature.', [
      { keyword: 'pass', description: 'Pass or allow matching traffic.' },
      { keyword: 'block', description: 'Block or drop matching traffic.' },
    ], 'pass'),
    { ...text('comment', 'Comment.'), showDefault: true },
  ],
  onCommit(object, context) {
    const source = (object.effective('signature')[0] ?? '').replace(/^'|'$/g, '');
    if (source === '') return 'object set operator error, -714 discard the setting\n@end -714';
    const parsed = parseIpsSignature(source);
    if (!parsed.ok) return `object set operator error, -714 discard the setting${COMMIT_HINT_MARKER}${parsed.error}`;
    return context.device.applyIpsCustom({
      tag: object.key,
      body: parsed.signature,
      action: object.effective('action')[0] === 'block' ? 'block' : 'pass',
      enabled: object.effective('status')[0] !== 'disable',
      severity: object.effective('severity')[0] || parsed.signature.severity,
      location: object.effective('location')[0] || undefined,
      protocol: object.effective('protocol')[0] || undefined,
      os: object.effective('os')[0] || undefined,
      application: object.effective('application')[0] || undefined,
      log: object.effective('log')[0] !== 'disable',
    });
  },
  onDelete(key, context) {
    context.device.removeIpsCustom(key);
  },
};

const filterMode = (entry: FortiObjectView): boolean => entry.effective('rule').length === 0;
const ruleMode = (entry: FortiObjectView): boolean => entry.effective('rule').length > 0;
const quarantineOn = (entry: FortiObjectView): boolean => entry.effective('quarantine')[0] === 'attacker';

function listAttributeAlways(name: string, help: string): FortiAttributeSpec {
  return listAttribute(name, help);
}

export const IPS_SENSOR: FortiTableSpec = {
  path: ['ips', 'sensor'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 461,
  help: 'Configure IPS sensors.',
  fullShowsEmpty: true,
  attributes: [
    { ...word('name', 'Sensor name.'), readOnly: true },
    text('comment', 'Comment.'),
    { ...reference('replacemsg-group', 'Replacement message group.', ['system replacemsg-group']), acceptsEmptyValue: true, datasourceReference: true, showDefault: true },
    enable('block-malicious-url', 'Enable/disable malicious URL blocking.', false),
    choice('scan-botnet-connections', 'Block or monitor connections to Botnet servers, or disable Botnet scanning.', [
      { keyword: 'disable', description: 'Do not scan connections to botnet servers.' },
      { keyword: 'block', description: 'Block connections to botnet servers.' },
      { keyword: 'monitor', description: 'Log connections to botnet servers.' },
    ], 'disable'),
    enable('extended-log', 'Enable/disable extended logging.', false),
  ],
  children: [
    {
      path: ['entries'],
      kind: 'table',
      keyType: 'integer',
      ordered: true,
      scope: 'vdom',
      accessGroup: 'utmgrp',
      renderOrder: 462,
      help: 'IPS sensor filter.',
      attributes: [
        listAttributeAlways('rule', 'Identifiers of the rules selected by the filter.'),
        { ...word('location', 'Protect client or server traffic.', 'all'), multiValue: true, quoted: false, availableWhen: filterMode },
        { ...word('severity', 'Relative severity of the signature, from info to critical.', 'all'), rejects: unknownIpsSeverity, multiValue: true, quoted: false, availableWhen: filterMode },
        { ...word('protocol', 'Protocols to be examined. Use all for every protocol and other for unlisted protocols.', 'all'), multiValue: true, quoted: false, availableWhen: filterMode },
        { ...word('os', 'Operating systems to be protected. Use all for every operating system and other for unlisted operating systems.', 'all'), multiValue: true, quoted: false, availableWhen: filterMode },
        { ...word('application', 'Operating systems to be protected. Use all for every application and other for unlisted application.', 'all'), multiValue: true, quoted: false, availableWhen: filterMode },
        { ...choice('default-action', 'Signature default action filter.', [
          { keyword: 'all', description: 'Selects signatures with any default action.' },
          { keyword: 'pass', description: "Selects signatures with default action 'pass'." },
          { keyword: 'block', description: "Selects signatures with default action 'block'." },
        ], 'all'), availableWhen: filterMode },
        { ...choice('default-status', 'Signature default status filter.', [
          { keyword: 'all', description: 'Selects signatures with any default status.' },
          { keyword: 'enable', description: 'Selects signatures enabled by default.' },
          { keyword: 'disable', description: 'Selects signatures disabled by default.' },
        ], 'all'), availableWhen: filterMode },
        { ...word('last-modified', 'Filter by signature last modified date.'), unsetWhenEmpty: true, quoted: false, availableWhen: filterMode },
        choice('status', 'Status of the signatures included in filter. Only those filtered signatures with a status are enabled.', [
          { keyword: 'disable', description: 'Disable status of selected rules.' },
          { keyword: 'enable', description: 'Enable status of selected rules.' },
          { keyword: 'default', description: 'Default.' },
        ], 'default'),
        enable('log', 'Enable/disable logging of signatures included in filter.', true),
        enable('log-packet', 'Enable/disable packet logging.', false),
        enable('log-attack-context', 'Enable/disable logging of attack context: URL buffer, header buffer, body buffer, packet buffer.', false),
        choice('action', 'Action taken with traffic in which signatures are detected.', [
          { keyword: 'pass', description: 'Pass or allow matching traffic.' },
          { keyword: 'block', description: 'Block or drop matching traffic.' },
          { keyword: 'reset', description: 'Reset sessions for matching traffic.' },
          { keyword: 'default', description: 'Pass or drop matching traffic, depending on the default action of the signature.' },
        ], 'default'),
        { ...count('rate-count', 'Count of the rate.', 0, 65535, 0), availableWhen: ruleMode },
        { ...count('rate-duration', 'Duration (sec) of the rate.', 1, 65535, 60), availableWhen: ruleMode },
        { ...choice('rate-mode', 'Rate limit mode.', [
          { keyword: 'periodical', description: 'Allow configured number of packets every rate-duration.' },
          { keyword: 'continuous', description: 'Block packets once the rate is reached.' },
        ], 'continuous'), availableWhen: ruleMode },
        { ...choice('rate-track', 'Track the packet protocol field.', [
          { keyword: 'none', description: 'none' },
          { keyword: 'src-ip', description: 'Source IP.' },
          { keyword: 'dest-ip', description: 'Destination IP.' },
          { keyword: 'dhcp-client-mac', description: 'DHCP client.' },
          { keyword: 'dns-domain', description: 'DNS domain.' },
        ], 'none'), availableWhen: ruleMode },
        choice('quarantine', 'Quarantine method.', [
          { keyword: 'none', description: 'Quarantine is disabled.' },
          { keyword: 'attacker', description: "Block all traffic sent from attacker's IP address." },
        ], 'none'),
        { ...word('quarantine-expiry', 'Duration of quarantine.', '5m'), showDefault: true, quoted: false, availableWhen: quarantineOn, rejects: invalidQuarantineExpiry },
        { ...enable('quarantine-log', 'Enable/disable quarantine logging.', true), availableWhen: quarantineOn },
        { ...listAttribute('cve', 'List of CVE IDs of the signatures to add to the sensor.'), unimplemented: IPS_NO_DB, availableWhen: filterMode },
        { ...listAttribute('vuln-type', 'List of signature vulnerability types to filter by.'), unimplemented: IPS_NO_DB, availableWhen: filterMode },
      ],
      onCommit() {},
    },
  ],
  onCommit(object, context) {
    const split = (entry: FortiObjectView, name: string): string[] =>
      (entry.effective(name).length === 0 ? ['all'] : [...entry.effective(name)]).flatMap(value => value.split(/\s+/)).filter(token => token !== '');
    context.device.applyIpsSensor({
      name: object.key,
      entries: listOf(object, 'entries').map(entry => ({
        id: entry.key,
        rules: [...entry.effective('rule')].map(Number).filter(Number.isFinite),
        severities: split(entry, 'severity'),
        locations: split(entry, 'location'),
        protocols: split(entry, 'protocol'),
        oses: split(entry, 'os'),
        applications: split(entry, 'application'),
        defaultActions: split(entry, 'default-action'),
        defaultStatuses: split(entry, 'default-status'),
        action: (entry.effective('action')[0] ?? 'default') as 'pass' | 'block' | 'reset' | 'default',
        status: (entry.effective('status')[0] ?? 'default') as 'enable' | 'disable' | 'default',
        log: entry.effective('log')[0] !== 'disable',
        quarantineSec: quarantineOn(entry) ? quarantineSeconds(field(entry, 'quarantine-expiry')) : undefined,
      })),
      comment: object.effective('comment')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeIpsSensor(key);
  },
};

export const IPS_GLOBAL: FortiTableSpec = {
  path: ['ips', 'global'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'utmgrp',
  renderOrder: 465,
  help: 'Configure IPS global parameters.',
  attributes: [
    enable('fail-open',
      'Enable to allow new sessions through when the IPS engine cannot scan'
      + ' them. Disabled by default, so flow-based inspection fails CLOSED.'),
    choice('database', 'Regular or extended IPS database. Regular protects against the latest common and in-the-wild attacks. Extended includes protection from legacy attacks.', [
      { keyword: 'regular', description: 'IPS regular database package.' },
      { keyword: 'extended', description: 'IPS extended database package.' },
    ], 'extended'),
    enable('traffic-submit', 'Enable/disable submitting attack data found by this FortiGate to FortiGuard.'),
    choice('anomaly-mode', 'Global blocking mode for rate-based anomalies.', [
      { keyword: 'periodical', description: 'After an anomaly is detected, allow the number of packets per second according to the anomaly configuration.' },
      { keyword: 'continuous', description: 'Block packets once an anomaly is detected. Overrides individual anomaly settings.' },
    ], 'continuous'),
    choice('session-limit-mode', 'Method of counting concurrent sessions used by session limit anomalies. Choose between greater accuracy (accurate) or improved performance (heuristics).', [
      { keyword: 'accurate', description: 'Accurately count concurrent sessions, demands more resources.' },
      { keyword: 'heuristic', description: 'Use heuristics to estimate the number of concurrent sessions. Acceptable in most cases.' },
    ], 'heuristic'),
    { ...count('socket-size', 'IPS socket buffer size. Max and default value depend on available memory. Can be changed to tune performance.', 0, 256, 128), getDisplay: (value: string) => `${value} (MB)` },
    count('engine-count', 'Number of IPS engines running. If set to the default value of 0, FortiOS sets the number to optimize performance depending on the number of CPU cores.', 0, 255, 0),
    enable('sync-session-ttl', 'Enable/disable use of kernel session TTL for IPS sessions.', true),
    { ...count('deep-app-insp-timeout', 'Timeout for Deep application inspection (1 - 2147483647 sec., 0 = use recommended setting).', 0, 2147483647, 0), getDisplay: (value: string) => (value === '0' ? '86400' : value) },
    { ...count('deep-app-insp-db-limit', 'Limit on number of entries in deep application inspection database (1 - 2147483647, use recommended setting = 0).', 0, 2147483647, 0), getDisplay: (value: string) => (value === '0' ? '100000' : value) },
    choice('exclude-signatures', 'Excluded signatures.', [
      { keyword: 'none', description: 'No signatures excluded.' },
      { keyword: 'ot', description: 'Exclude ot signatures.' },
    ], 'ot'),
    count('packet-log-queue-depth', 'Packet/pcap log queue depth per IPS engine.', 128, 4096, 128),
    count('ngfw-max-scan-range', 'NGFW policy-mode app detection threshold.', 0, 4096, 4096),
    { ...count('av-mem-limit', 'Maximum percentage of system memory allowed for use on AV scanning (10 - 50, default = zero). To disable set to zero. When disabled, there is no limit on the AV memory usage.', 0, 50, 0), rejects: (value: string) => Number(value) === 0 || (Number(value) >= 10 && Number(value) <= 50) ? null : { lines: ['The av-mem-limit value ' + value + ' must be in the range of 10-50 or =0.'], code: -61 } },
  ],
  onCommit(object, context) {
    context.device.applyIpsGlobal({
      failOpen: object.effective('fail-open')[0] === 'enable',
    });
  },
};

export const DLP_SENSOR: FortiTableSpec = {
  path: ['dlp', 'sensor'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 462,
  help: 'Configure DLP sensors.',
  attributes: [
    { ...word('name', 'Name of the DLP sensor.'), readOnly: true },
    choice('match-type', 'Logical relation between entries (default = match-any).', [
      { keyword: 'match-all', description: 'Match all of the DLP entries.' },
      { keyword: 'match-any', description: 'Match any of the DLP entries.' },
    ], 'match-any'),
    { ...text('comment', 'Comment.'), quoted: true },
  ],
  children: [{
    path: ['entries'],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder: 462.1,
    help: 'DLP sensor entries.',
    attributes: [
      { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
      { ...reference('dictionary', 'Select a DLP dictionary or exact-data-match.', ['dlp dictionary']), datasourceReference: true },
      count('count', 'Count of dictionary matches to trigger sensor entry match (Dictionary might not be able to trigger more than once based on its settings).', 1, 255, 1),
      enable('status', 'Enable/disable this entry.', true),
    ],
    onCommit(object) {
      return (object.effective('dictionary')[0] ?? '') === '' ? "Attribute 'dictionary' MUST be set." : undefined;
    },
  }],
  onCommit() {},
};

const SHAPER_UNITS = [
  { keyword: 'kbps', description: 'Kilobits per second.' },
  { keyword: 'mbps', description: 'Megabits per second.' },
  { keyword: 'gbps', description: 'Gigabits per second.' },
];

const SHAPER_MARKING = [
  { keyword: 'static', description: 'Static marking.' },
  { keyword: 'multi-stage', description: 'Multistage marking.' },
];

const SHAPER_QUEUE = 'needs a scheduler that arbitrates a congested egress queue between '
  + 'shapers; this firewall meters each shaper on its own bucket and has no shared egress queue.';

const SHAPER_VLAN = 'needs a 802.1p field on the frames; the frames this firewall forwards '
  + 'carry no CoS.';

function shaperCode(object: FortiObjectView, name: string): number | undefined {
  const raw = object.effective(name)[0];
  return raw === undefined || raw === '' ? undefined : Number.parseInt(raw, 2);
}

const SHAPER_CODE = (value: string): boolean => /^[01]{6}$/.test(value);

export const TRAFFIC_SHAPER: FortiTableSpec = {
  path: ['firewall', 'shaper', 'traffic-shaper'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 463,
  help: 'Configure shared traffic shaper.',
  attributes: [
    { ...word('name', 'Traffic shaper name.'), readOnly: true },
    choice('bandwidth-unit', 'Unit of measurement for guaranteed and maximum bandwidth for this shaper (Kbps, Mbps or Gbps).', SHAPER_UNITS, 'kbps'),
    count('guaranteed-bandwidth', 'Amount of bandwidth guaranteed for this shaper (0 - 80000000). Units depend on the bandwidth-unit setting.', 0, 80000000, 0),
    count('maximum-bandwidth', 'Upper bandwidth limit enforced by this shaper (0 - 80000000). 0 means no limit. Units depend on the bandwidth-unit setting.', 0, 80000000, 0),
    count('exceed-bandwidth', 'Exceed bandwidth used for DSCP/VLAN CoS multi-stage marking. Units depend on the bandwidth-unit setting.', 0, 80000000, 0),
    count('overhead', 'Per-packet size overhead used in rate computations.', 0, 100, 0),
    enable('per-policy', 'Enable/disable applying a separate shaper for each policy. For example, if enabled the guaranteed bandwidth is applied separately for each policy.', false),
    enable('diffserv', 'Enable/disable changing the DiffServ setting applied to traffic accepted by this shaper.', false),
    { ...word('diffservcode', 'DiffServ setting to be applied to traffic accepted by this shaper.'), acceptsValue: SHAPER_CODE },
    choice('dscp-marking-method', 'Select DSCP marking method.', SHAPER_MARKING, 'static'),
    { ...word('exceed-dscp', 'DSCP mark for traffic in guaranteed-bandwidth and exceed-bandwidth.'), acceptsValue: SHAPER_CODE },
    { ...word('maximum-dscp', 'DSCP mark for traffic in exceed-bandwidth and maximum-bandwidth.'), acceptsValue: SHAPER_CODE },
    { ...choice('priority', 'Higher priority traffic is more likely to be forwarded without delays and without compromising the guaranteed bandwidth.', [
      { keyword: 'low', description: 'Low priority.' },
      { keyword: 'medium', description: 'Medium priority.' },
      { keyword: 'high', description: 'High priority.' },
    ], 'high'), unimplemented: SHAPER_QUEUE },
    { ...enable('cos-marking', 'Enable/disable VLAN CoS marking.', false), unimplemented: SHAPER_VLAN },
    { ...choice('cos-marking-method', 'Select VLAN CoS marking method.', SHAPER_MARKING, 'static'), unimplemented: SHAPER_VLAN },
    { ...word('cos', 'VLAN CoS mark.'), unimplemented: SHAPER_VLAN },
    { ...word('exceed-cos', 'VLAN CoS mark for traffic in [guaranteed-bandwidth, exceed-bandwidth].'), unimplemented: SHAPER_VLAN },
    { ...word('maximum-cos', 'VLAN CoS mark for traffic in [exceed-bandwidth, maximum-bandwidth].'), unimplemented: SHAPER_VLAN },
    { ...count('exceed-class-id', 'Class ID for traffic in guaranteed-bandwidth and maximum-bandwidth.', 0, 4294967295, 0), unimplemented: SHAPER_QUEUE },
  ],
  onCommit(object, context) {
    const amount = (name: string): number => Number.parseInt(object.effective(name)[0] ?? '0', 10) || 0;
    const multi = object.effective('dscp-marking-method')[0] === 'multi-stage';
    context.device.applyTrafficShaper({
      name: object.key,
      unit: (object.effective('bandwidth-unit')[0] ?? 'kbps') as 'kbps' | 'mbps' | 'gbps',
      guaranteed: amount('guaranteed-bandwidth'),
      exceed: amount('exceed-bandwidth'),
      maximum: amount('maximum-bandwidth'),
      overheadBytes: amount('overhead'),
      perPolicy: object.effective('per-policy')[0] === 'enable',
      diffserv: object.effective('diffserv')[0] === 'enable' && !multi
        ? shaperCode(object, 'diffservcode') : undefined,
      multiStageDscp: multi
        ? { guaranteedExceed: shaperCode(object, 'exceed-dscp'), exceedMaximum: shaperCode(object, 'maximum-dscp') }
        : undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeTrafficShaper(key);
  },
};

export const PER_IP_SHAPER: FortiTableSpec = {
  path: ['firewall', 'shaper', 'per-ip-shaper'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 464,
  help: 'Configure per-IP traffic shaper.',
  attributes: [
    { ...word('name', 'Traffic shaper name.'), readOnly: true },
    choice('bandwidth-unit', 'Unit of measurement for maximum bandwidth for this shaper (Kbps, Mbps or Gbps).', SHAPER_UNITS, 'kbps'),
    enable('diffserv-forward', 'Enable/disable changing the Forward (original) DiffServ setting applied to traffic accepted by this shaper.', false),
    enable('diffserv-reverse', 'Enable/disable changing the Reverse (reply) DiffServ setting applied to traffic accepted by this shaper.', false),
    { ...word('diffservcode-forward', 'Forward (original) DiffServ setting to be applied to traffic accepted by this shaper.'), acceptsValue: SHAPER_CODE },
    { ...word('diffservcode-rev', 'Reverse (reply) DiffServ setting to be applied to traffic accepted by this shaper.'), acceptsValue: SHAPER_CODE },
    count('max-bandwidth', 'Upper bandwidth limit enforced by this shaper (0 - 80000000). 0 means no limit. Units depend on the bandwidth-unit setting.', 0, 80000000, 0),
    count('max-concurrent-session', 'Maximum number of concurrent sessions allowed by this shaper (0 - 2097000). 0 means no limit.', 0, 2097000, 0),
    count('max-concurrent-tcp-session', 'Maximum number of concurrent TCP sessions allowed by this shaper (0 - 2097000). 0 means no limit.', 0, 2097000, 0),
    count('max-concurrent-udp-session', 'Maximum number of concurrent UDP sessions allowed by this shaper (0 - 2097000). 0 means no limit.', 0, 2097000, 0),
  ],
  onCommit(object, context) {
    const amount = (name: string): number => Number.parseInt(object.effective(name)[0] ?? '0', 10) || 0;
    context.device.applyPerIpShaper({
      name: object.key,
      unit: (object.effective('bandwidth-unit')[0] ?? 'kbps') as 'kbps' | 'mbps' | 'gbps',
      maximum: amount('max-bandwidth'),
      forwardDscp: object.effective('diffserv-forward')[0] === 'enable'
        ? shaperCode(object, 'diffservcode-forward') : undefined,
      reverseDscp: object.effective('diffserv-reverse')[0] === 'enable'
        ? shaperCode(object, 'diffservcode-rev') : undefined,
      maxSessions: amount('max-concurrent-session'),
      maxTcpSessions: amount('max-concurrent-tcp-session'),
      maxUdpSessions: amount('max-concurrent-udp-session'),
    });
  },
  onDelete(key, context) {
    context.device.removePerIpShaper(key);
  },
};

function listOf(object: FortiObjectView, name: string): readonly FortiObjectView[] {
  return object.childEntries(name);
}

const URL_FILTER_ACTIONS = [
  { keyword: 'exempt', description: 'Exempt matches.' },
  { keyword: 'block', description: 'Block matches.' },
  { keyword: 'allow', description: 'Allow matches (no log).' },
  { keyword: 'monitor', description: 'Allow matches (with log).' },
];

const DOMAIN_FILTER_ACTIONS = [
  { keyword: 'block', description: 'Block DNS requests matching the domain filter.' },
  { keyword: 'allow', description: 'Allow DNS requests matching the domain filter without logging the request.' },
  { keyword: 'monitor', description: 'Allow DNS requests matching the domain filter and log the request.' },
];

function filterEntryTable(
  path: readonly string[], renderOrder: number, field_: string, help: string,
  actions: readonly { keyword: string; description: string }[], defaultAction: string, emptyEntryRefusal: string,
): FortiTableSpec {
  return {
    path: [...path],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder,
    help,
    attributes: [
      {
        name: 'id', help: 'ID.', quoted: false, readOnly: true,
        parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 65535] }],
      },
      word('name', 'Table name.'),
      text('comment', 'Optional comments.'),
    ],
    children: [
      {
        path: ['entries'],
        kind: 'table',
        keyType: 'integer',
        ordered: true,
        scope: 'vdom',
        accessGroup: 'utmgrp',
        renderOrder: renderOrder + 1,
        help: 'Filter entries.',
        attributes: [
          { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
          word(field_, help),
          choice('type', 'Filter type.', [
            { keyword: 'simple', description: 'Simple substring match.' },
            { keyword: 'wildcard', description: 'Wildcard match.' },
            { keyword: 'regex', description: 'Regular expression match.' },
          ], 'simple'),
          choice('action', 'Action taken for a match.', actions, defaultAction),
          enable('status', 'Enable/disable this entry.', true),
        ],
        onCommit(object) {
          return field(object, field_) === '' ? emptyEntryRefusal : undefined;
        },
      },
    ],
    onCommit() {},
  };
}

function filterTablePatch(object: FortiObjectView, field_: string) {
  return {
    id: object.key,
    name: object.effective('name')[0] || object.key,
    entries: listOf(object, 'entries').map(entry => ({
      id: entry.key,
      pattern: field(entry, field_),
      type: field(entry, 'type') || 'simple',
      action: field(entry, 'action') || 'block',
      enabled: field(entry, 'status') !== 'disable',
    })),
    comment: object.effective('comment')[0] || undefined,
  };
}

function categoryEntries(object: FortiObjectView, group: string) {
  const service = object.childGroup(group);
  if (service === undefined || service.effective('options').includes('ftgd-disable')) return [];
  return service.childEntries('filters').map(entry => ({
    id: entry.key,
    category: Number.parseInt(field(entry, 'category') || '0', 10),
    action: field(entry, 'action') || 'monitor',
    logged: field(entry, 'log') !== 'disable',
    warnSec: quarantineSeconds(field(entry, 'warn-duration') || '5m'),
    prompt: field(entry, 'warning-prompt') || 'per-category',
    groups: [...entry.effective('auth-usr-grp')],
  }));
}

function tableReference(
  object: FortiObjectView, group: string, attribute: string,
): string | undefined {
  const declared = object.childSetting(group, attribute)[0];
  if (declared === undefined || declared === '' || declared === '0') return undefined;
  return declared;
}

export const WEBFILTER_URLFILTER: FortiTableSpec = {
  ...filterEntryTable(['webfilter', 'urlfilter'], 405, 'url', 'URL to be filtered.', URL_FILTER_ACTIONS, 'exempt',
    'url field cannot be empty!\nobject set operator error, -56 discard the setting'),
  help: 'Configure URL filter lists.',
  onCommit(object, context) {
    if (field(object, 'name') === '') return "Attribute 'name' MUST be set.";
    context.device.applyUrlFilterTable(filterTablePatch(object, 'url'));
  },
  onDelete(key, context) {
    context.device.removeUrlFilterTable(key);
  },
};

export const WEBFILTER_SEARCH_ENGINE: FortiTableSpec = {
  path: ['webfilter', 'search-engine'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 406,
  predefined: DEFAULT_SEARCH_ENGINES.map(entry => entry.name),
  help: 'Configure web filter search engines.',
  attributes: [
    { ...word('name', 'Search engine name.'), readOnly: true },
    { ...text('hostname', 'Hostname (regular expression).'), allowsReservedCharacters: true },
    { ...text('url', 'URL (regular expression).'), allowsReservedCharacters: true },
    text('query', 'Code used to prefix a query (must end with an equals character).'),
    choice('safesearch', 'Safe search method.', [
        { keyword: 'disable', description: 'Site does not support safe search.' },
        { keyword: 'url', description: 'Safe search selected with a parameter in the URL.' },
        { keyword: 'header', description: 'Safe search selected by search header (i.e. youtube.edu).' },
        { keyword: 'translate', description: 'Perform URL FortiGuard check on translated URL.' },
        { keyword: 'yt-pattern', description: 'Pattern to match YouTube channel ID.' },
        { keyword: 'yt-scan', description: 'Perform IPS scan.' },
        { keyword: 'yt-video', description: 'Pattern to match YouTube video name.' },
        { keyword: 'yt-channel', description: 'Pattern to match YouTube channel name.' },
      ], 'disable'),
    { ...text('safesearch-str', 'Safe search parameter used in the URL in URL mode, or the header inserted in header mode.'), allowsReservedCharacters: true },
    choice('charset', 'Search engine charset.', [
      { keyword: 'utf-8', description: 'UTF-8 encoding.' },
      { keyword: 'gb2312', description: 'GB2312 encoding.' },
    ], 'utf-8'),
  ],
  children: [],
  onCommit(object, context) {
    context.device.applySearchEngine({
      name: object.key,
      hostname: field(object, 'hostname'),
      url: field(object, 'url'),
      query: field(object, 'query'),
      safesearch: field(object, 'safesearch'),
      safesearchStr: field(object, 'safesearch-str'),
    });
  },
  onDelete(key, context) {
    context.device.removeSearchEngine(key);
  },
};

export const DNSFILTER_DOMAINFILTER: FortiTableSpec = {
  ...filterEntryTable(['dnsfilter', 'domain-filter'], 415, 'domain', 'Domain entry name.', DOMAIN_FILTER_ACTIONS, 'block',
    'Invalid domain value.\nobject check operator error, -257, discard the setting'),
  help: 'Configure DNS domain filters.',
  onCommit(object, context) {
    if (field(object, 'name') === '') return "Attribute 'name' MUST be set.";
    context.device.applyDomainFilterTable(filterTablePatch(object, 'domain'));
  },
  onDelete(key, context) {
    context.device.removeDomainFilterTable(key);
  },
};

function channelAction(object: FortiObjectView, name: string): string {
  return object.childSetting(name, 'av-scan')[0] ?? 'disable';
}

function channelNumber(
  object: FortiObjectView, channel: string, setting: string, byDefault: number,
): number {
  const declared = object.childSetting(channel, setting)[0];
  const value = Number.parseInt(declared ?? '', 10);
  return Number.isFinite(value) && value > 0 ? value : byDefault;
}

function channelPorts(
  object: FortiObjectView, name: string, byDefault: number,
): number[] {
  const declared = object.childSetting(name, 'ports');
  const ports = declared.map(port => Number.parseInt(port, 10)).filter(Number.isFinite);
  return ports.length > 0 ? ports : [byDefault];
}

function field(entry: FortiObjectView, name: string): string {
  return entry.effective(name)[0] ?? '';
}

export const UTM_SPECS: readonly FortiTableSpec[] = Object.freeze([
  ANTIVIRUS_PROFILE,
  WEBFILTER_URLFILTER,
  WEBFILTER_SEARCH_ENGINE,
  DNSFILTER_DOMAINFILTER,
  WEBFILTER_PROFILE,
  DNSFILTER_PROFILE,
  FILE_FILTER_PROFILE,
  SSL_SSH_PROFILE,
  PROTOCOL_OPTIONS,
  APPLICATION_LIST,
  IPS_CUSTOM,
  IPS_SENSOR,
  IPS_GLOBAL,
  DLP_SENSOR,
  TRAFFIC_SHAPER,
  PER_IP_SHAPER,
]);

export { NO_SIGNATURES, NO_WIRE_CLOCK };


