export interface ServiceProbe {
  name: string;
  rarity: number;
  payload: string;
  ports: ReadonlySet<number>;
  matches?: readonly ServiceMatch[];
}

export interface ServiceMatch {
  service: string;
  pattern: RegExp;
  product?: string;
  version?: string;
  info?: string;
  ostype?: string;
  devicetype?: string;
  cpes?: readonly string[];
  soft?: boolean;
}

export interface ServiceIdentification {
  readonly service: string;
  readonly version?: string;
  readonly ostype?: string;
  readonly devicetype?: string;
  readonly cpes?: readonly string[];
}

export const DEFAULT_VERSION_INTENSITY = 7;
export const LIGHT_VERSION_INTENSITY = 2;
export const ALL_VERSION_INTENSITY = 9;

export const NULL_PROBE_WAIT_MS = 6000;
export const SERVICE_PROBE_WAIT_MS = 5000;

function ports(spec: string): ReadonlySet<number> {
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const range = /^(\d+)-(\d+)$/.exec(part);
    if (range) {
      for (let p = Number(range[1]); p <= Number(range[2]); p++) out.add(p);
    } else out.add(Number(part));
  }
  return out;
}

const VERSION_EXCLUDED_PORTS = ports('9100-9107');

export function versionScanExcludes(port: number): boolean {
  return VERSION_EXCLUDED_PORTS.has(port);
}

export const NULL_PROBE: ServiceProbe = {
  name: 'NULL', rarity: 5, payload: '', ports: new Set(),
};

const GET_REQUEST: ServiceProbe = {
  name: 'GetRequest',
  rarity: 1,
  payload: 'GET / HTTP/1.0\r\n\r\n',
  ports: ports('1,70,79,80-85,88,113,139,143,280,497,505,514,515,540,554,591,620,'
    + '631,783,888,898,900,901,1026,1080,1042,1214,1220,1234,1314,1344,1503,1610,'
    + '1611,1830,1900,2001,2002,2030,2064,2160,2306,2396,2525,2715,2869,3000,3002,'
    + '3052,3128,3280,3372,3531,3689,3872,4000,4444,4567,4660,4711,5000,5001,5427,'
    + '5060,5222,5269,5280,5432,5800-5803,5900,5985,6103,6346,6544,6600,6699,6969,'
    + '7002,7007,7070,7100,7402,7776,8000-8010,8080-8085,8088,8118,8181,8530,'
    + '8880-8888,9000,9001,9030,9050,9080,9090,9999,10000,10001,10005,11371,13013,'
    + '13666,13722,14534,15000,17988,18264,31337,40193,50000,55555'),
};

const HTTP_MATCHES: ReadonlyArray<ServiceMatch> = [
  {
    service: 'http',
    pattern: /^HTTP\/1\.[01] \d\d\d[\s\S]*?\r\nServer: nginx\/([\d.]+) \(([^)\r\n]+)\)\r\n/,
    product: 'nginx', version: '$1', info: '$2',
  },
  {
    service: 'http',
    pattern: /^HTTP\/1\.[01] \d\d\d[\s\S]*?\r\nServer: nginx\/([\d.]+)\r\n/,
    product: 'nginx', version: '$1',
  },
  {
    service: 'http',
    pattern: /^HTTP\/1\.[01] \d\d\d[\s\S]*?\r\nServer: nginx\r\n/,
    product: 'nginx',
  },
  {
    service: 'http',
    pattern: /^HTTP\/1\.[01] \d\d\d (?:[^\r\n]*\r\n(?!\r\n))*?Server: Apache[/ ](\d[-.\w]+) ([^\r\n]+)/,
    product: 'Apache httpd', version: '$1', info: '$2',
  },
  {
    service: 'http',
    pattern: /^HTTP\/1\.[01] \d\d\d (?:[^\r\n]*\r\n(?!\r\n))*?Server: Apache[/ ](\d[.\w-]+)\s*\r?\n/,
    product: 'Apache httpd', version: '$1',
  },
  {
    service: 'http',
    pattern: /^HTTP\/1\.[01][\s\S]*?\r\nServer: Microsoft-IIS\/([-.\w]+)\r\n/,
    product: 'Microsoft IIS httpd', version: '$1', ostype: 'Windows',
  },
  {
    service: 'http',
    pattern: /^HTTP\/1\.1 \d\d\d.*\r\nContent-Type: text\/html(?:; charset=us-ascii)?\r\nServer: Microsoft-HTTPAPI\/([\d.]+)\r\n/,
    product: 'Microsoft HTTPAPI httpd', version: '$1', info: 'SSDP/UPnP', ostype: 'Windows',
  },
];

export const NULL_MATCHES: ReadonlyArray<ServiceMatch> = [
  {
    service: 'ftp', pattern: /^220 vsFTPd (.*) ready\.\.\.\r\n/,
    product: 'vsftpd', version: '$1', cpes: ['cpe:/a:vsftpd:vsftpd:$1'],
  },
  {
    service: 'ftp', pattern: /^220 vsFTPd (.*) ready\.\.\. \[charset=\w+\]\r\n/,
    product: 'vsftpd', version: '$1', cpes: ['cpe:/a:vsftpd:vsftpd:$1'],
  },
  {
    service: 'ftp', pattern: /^220 ready, dude \(vsFTPd (\d[0-9.]+): beat me, break me\)\r\n/,
    product: 'vsftpd', version: '$1', ostype: 'Unix', cpes: ['cpe:/a:vsftpd:vsftpd:$1'],
  },
  {
    service: 'ftp', pattern: /^220 \(vsFTPd ([-.\w]+)\)\r\n$/,
    product: 'vsftpd', version: '$1', ostype: 'Unix', cpes: ['cpe:/a:vsftpd:vsftpd:$1'],
  },
  {
    service: 'ssh', pattern: /^SSH-([\d.]+)-OpenSSH_(?:([\w._-]+)[ -]{1,2}Debian)[ -_]((?:[^\r\n]*?ubuntu)[^\r\n]*)\r\n/,
    product: 'OpenSSH', version: '$2 Debian $3', info: 'Ubuntu Linux; protocol $1', ostype: 'Linux',
    cpes: ['cpe:/a:openbsd:openssh:$2', 'cpe:/o:canonical:ubuntu_linux', 'cpe:/o:linux:linux_kernel'],
  },
  {
    service: 'ssh', pattern: /^SSH-([\d.]+)-OpenSSH_(?:([\w._-]+)[ -]{1,2}Ubuntu)[ -_]([^\r\n]+)\r?\n/,
    product: 'OpenSSH', version: '$2 Ubuntu $3', info: 'Ubuntu Linux; protocol $1', ostype: 'Linux',
    cpes: ['cpe:/a:openbsd:openssh:$2', 'cpe:/o:canonical:ubuntu_linux', 'cpe:/o:linux:linux_kernel'],
  },
  {
    service: 'ssh', pattern: /^SSH-([\d.]+)-OpenSSH[_-]([\w.]+)\s*\r?\n/i,
    product: 'OpenSSH', version: '$2', info: 'protocol $1', cpes: ['cpe:/a:openbsd:openssh:$2'],
  },
  {
    service: 'ssh', pattern: /^SSH-(\d[\d.]+)-Cisco-(\d[\d.]+)\r?\n$/,
    product: 'Cisco SSH', version: '$2', info: 'protocol $1', ostype: 'IOS', cpes: ['cpe:/a:cisco:ssh:$2', 'cpe:/o:cisco:ios'],
  },
  {
    service: 'ssh', pattern: /^SSH-([\d.]+)-HUAWEI-VRP([\d.]+)\r?\n/,
    product: 'Huawei VRP sshd', info: 'protocol $1', devicetype: 'router', ostype: 'VRP $2', cpes: ['cpe:/o:huawei:vrp:$2'],
  },
  {
    service: 'ssh', pattern: /^SSH-([\d.]+)-HUAWEI-([\d.]+)\r?\n/,
    product: 'Huawei WAP sshd', version: '$2', info: 'protocol $1', devicetype: 'WAP',
  },
  { service: 'ssh', pattern: /^SSH-([\d.]+)-/, info: 'protocol $1', soft: true },
];

const WINDOWS_CPE = ['cpe:/o:microsoft:windows'] as const;

const TERMINAL_SERVER_MATCHES: ReadonlyArray<ServiceMatch> = [
  {
    service: 'ms-wbt-server', pattern: /^\x03\0\0\x0b\x06\xd0\0\0\x12[\s\S]\0$/,
    product: 'Microsoft Terminal Service', ostype: 'Windows', cpes: WINDOWS_CPE,
  },
  { service: 'ms-wbt-server', pattern: /^\x03\0\0\x0b\x06\xd0\0\0\0\0\0/, product: 'xrdp', cpes: ['cpe:/a:jay_sorg:xrdp'] },
];

const TERMINAL_SERVER_COOKIE: ServiceProbe = {
  name: 'TerminalServerCookie',
  rarity: 7,
  payload: '\x03\0\0*%\xe0\0\0\0\0\0Cookie: mstshash=nmap\r\n\x01\0\x08\0\x03\0\0\0',
  ports: ports('3388,3389'),
  matches: [
    {
      service: 'ms-wbt-server', pattern: /^\x03\0\0\x13\x0e\xd0\0\0\x124\0\x02[\x07\x0f\x17\x1f\x27\x2f\x37\x3f]\x08\0\x02\0\0\0/,
      product: 'Microsoft Terminal Services', ostype: 'Windows', cpes: WINDOWS_CPE,
    },
    {
      service: 'ms-wbt-server', pattern: /^\x03\0\0\x0b\x06\xd0\0\0\x124\0$/,
      product: 'Microsoft Terminal Services', ostype: 'Windows XP', cpes: ['cpe:/o:microsoft:windows_xp'],
    },
    ...TERMINAL_SERVER_MATCHES,
  ],
};

const TERMINAL_SERVER: ServiceProbe = {
  name: 'TerminalServer',
  rarity: 6,
  payload: '\x03\0\0\x0b\x06\xe0\0\0\0\0\0',
  ports: ports('515,1028,1068,1503,1720,1935,2040,3388,3389'),
  matches: TERMINAL_SERVER_MATCHES,
};

export const TCP_PROBES: ReadonlyArray<ServiceProbe> = [GET_REQUEST, TERMINAL_SERVER_COOKIE, TERMINAL_SERVER];

export function probesForPort(port: number, intensity: number): ServiceProbe[] {
  const matching = TCP_PROBES.filter((p) => p.ports.has(port));
  const rest = TCP_PROBES.filter((p) => !p.ports.has(port) && p.rarity <= intensity);
  return [...matching, ...rest];
}

function expand(template: string | undefined, m: RegExpExecArray): string | undefined {
  if (template === undefined) return undefined;
  return template.replace(/\$(\d)/g, (_, d: string) => m[Number(d)] ?? '');
}

export function matchProbeResponse(
  response: string, matches: ReadonlyArray<ServiceMatch> = HTTP_MATCHES,
): ServiceIdentification | null {
  for (const rule of matches) {
    const m = rule.pattern.exec(response);
    if (!m) continue;
    const parts = [
      rule.product, expand(rule.version, m),
      rule.info === undefined ? undefined : `(${expand(rule.info, m)})`,
    ].filter((s): s is string => s !== undefined && s !== '');
    return {
      service: rule.service,
      version: parts.length > 0 ? parts.join(' ') : undefined,
      ...(rule.ostype === undefined ? {} : { ostype: expand(rule.ostype, m) }),
      ...(rule.devicetype === undefined ? {} : { devicetype: rule.devicetype }),
      ...(rule.cpes === undefined ? {} : { cpes: rule.cpes.map((cpe) => expand(cpe, m) ?? cpe) }),
    };
  }
  return null;
}
