import type { TlsProtocolVersion } from '@/network/tls/legacy/legacyCipherSuites';
import { curlHelp, curlKnowsLong, curlKnowsShort } from './CurlHelp';
export interface CurlResolveEntry {
  readonly host: string;
  readonly port: number;
  readonly address: string;
}

export interface CurlOptions {
  proxy: string | null;
  head: boolean;
  include: boolean;
  insecure: boolean;
  certStatus: boolean;
  pinnedPublicKey: string | null;
  http2: boolean;
  tlsMin: TlsProtocolVersion | null;
  tlsMax: TlsProtocolVersion | null;
  ciphers: string | null;
  tls13Ciphers: string | null;
  curves: string | null;
  cert: string | null;
  certType: string | null;
  key: string | null;
  keyType: string | null;
  keyPassphrase: string | null;
  silent: boolean;
  showError: boolean;
  verbose: boolean;
  fail: boolean;
  location: boolean;
  remoteName: boolean;
  writeOut: string | null;
  method: string | null;
  data: string[];
  json: boolean;
  headers: string[];
  user: string | null;
  userAgent: string;
  maxRedirs: number;
  resolve: CurlResolveEntry[];
  caCert: string | null;
  crlFile: string | null;
  /** `-b` : un fichier de témoins à lire, ou une chaîne `nom=valeur`. */
  cookie: string | null;
  /** `-c` : où écrire le bocal en sortie. */
  cookieJar: string | null;
  /** `-V`/`--version` : n'effectue aucun transfert, imprime et sort. */
  version: boolean;
  help: string | null;
  dataInQuery: boolean;
  /** `-e` : l'en-tête `Referer`. */
  referer: string | null;
  range: string | null;
  /** `-D` : où écrire les en-têtes de réponse. */
  dumpHeader: string | null;
  /** `-T` : le fichier à téléverser, qui fait de la requête un `PUT`. */
  uploadFile: string | null;
  /** `-F` : les parties d'un `multipart/form-data`, dans l'ordre saisi. */
  form: string[];
  /** `--retry` : combien de NOUVELLES tentatives après un échec transitoire. */
  retry: number;
  /** `--retry-all-errors` : réessayer même ce que curl juge définitif. */
  retryAllErrors: boolean;
  connectTimeoutMs: number | null;
  maxTimeMs: number | null;
  localPorts: LocalPortRange | null;
  outputs: string[];
  ftpPort: string | null;
  listOnly: boolean;
  useAscii: boolean;
  disableEprt: boolean;
  compressed: boolean;
  disableEpsv: boolean;
  ipFamily: 4 | 6 | null;
  urls: string[];
}

export type CurlParseResult =
  | { ok: true; options: CurlOptions }
  | { ok: false; message: string; exitCode: number };

export const CURL_USER_AGENT = 'curl/8.5.0';

const TRY_HELP = "curl: try 'curl --help' for more information";
const TRY_HELP_OR_MANUAL = "curl: try 'curl --help' or 'curl --manual' for more information";

export function helpHint(manualBuiltIn: boolean): string {
  return manualBuiltIn ? TRY_HELP_OR_MANUAL : TRY_HELP;
}

export interface CurlArgsSources {
  readonly readFile: (path: string) => string | null;
  readonly manualBuiltIn: boolean;
}

const NO_SOURCES: CurlArgsSources = { readFile: () => null, manualBuiltIn: false };

/**
 * Marque interne d'une valeur de `--form-string`, dont `@` et `<`
 * doivent rester des caractères ordinaires. Elle ne peut pas apparaître
 * dans une saisie : c'est un octet de contrôle.
 */
export const LITTERAL = '\u0000';

const SHORT_NO_ARG = 'IksSvfLOiVl46GNgB';

const SHORT_WITH_ARG = 'owXdHuAbceDTFmEPxr';

const LONG_NO_ARG: Record<string, string> = {
  head: 'I',
  insecure: 'k',
  compressed: 'compressed',
  ipv4: '4',
  ipv6: '6',
  'cert-status': 'cert-status',
  http2: 'http2',
  silent: 's',
  'show-error': 'S',
  verbose: 'v',
  fail: 'f',
  location: 'L',
  'remote-name': 'O',
  include: 'i',
  version: 'V',
  'retry-all-errors': 'retry-all-errors',
  'list-only': 'l',
  'use-ascii': 'B',
  'disable-eprt': 'disable-eprt',
  eprt: 'eprt',
  'disable-epsv': 'disable-epsv',
  epsv: 'epsv',
  'ftp-pasv': 'ftp-pasv',
  tlsv1: 'tlsv1.0',
  'tlsv1.0': 'tlsv1.0',
  'tlsv1.1': 'tlsv1.1',
  'tlsv1.2': 'tlsv1.2',
  'tlsv1.3': 'tlsv1.3',
  get: 'G',
  buffer: 'N',
  'no-buffer': 'N',
  globoff: 'g',
  basic: 'no-effect',
  'http1.1': 'no-effect',
  'tcp-nodelay': 'no-effect',
  'no-progress-meter': 'no-effect',
  'no-keepalive': 'no-effect',
};

const LONG_WITH_ARG: Record<string, string> = {
  output: 'o',
  'write-out': 'w',
  request: 'X',
  proxy: 'x',
  data: 'd',
  'data-raw': 'data-raw',
  'data-binary': 'data-binary',
  json: 'json',
  'data-ascii': 'd',
  header: 'H',
  user: 'u',
  'user-agent': 'A',
  resolve: 'resolve',
  'max-redirs': 'max-redirs',
  cacert: 'cacert',
  crlfile: 'crlfile',
  pinnedpubkey: 'pinnedpubkey',
  cookie: 'b',
  'cookie-jar': 'c',
  referer: 'e',
  range: 'r',
  'dump-header': 'D',
  'upload-file': 'T',
  'data-urlencode': 'data-urlencode',
  form: 'F',
  'form-string': 'form-string',
  retry: 'retry',
  'connect-timeout': 'connect-timeout',
  'max-time': 'm',
  'local-port': 'local-port',
  'ftp-port': 'P',
  'tls-max': 'tls-max',
  ciphers: 'ciphers',
  'tls13-ciphers': 'tls13-ciphers',
  curves: 'curves',
  cert: 'E',
  'cert-type': 'cert-type',
  key: 'key',
  'key-type': 'key-type',
  pass: 'pass',
  url: 'url',
  'oauth2-bearer': 'oauth2-bearer',
};

const NEEDS_ABSENT_LIBCURL_FEATURE: ReadonlySet<string> = new Set([
  'http2-prior-knowledge', 'http3', 'http3-only',
]);

export interface LocalPortRange {
  readonly first: number;
  readonly count: number;
}

export function splitCertParameter(parameter: string): { name: string | null; passphrase: string | null } {
  if (parameter.length === 0) return { name: null, passphrase: null };
  if (parameter.toLowerCase().startsWith('pkcs11:') || !/[:\\]/.test(parameter)) {
    return { name: parameter, passphrase: null };
  }
  let name = '';
  let i = 0;
  while (i < parameter.length) {
    const ch = parameter[i];
    if (ch === '\\') {
      const next = parameter[i + 1];
      if (next === undefined) { name += '\\'; i += 1; } else if (next === '\\' || next === ':') { name += next; i += 2; } else { name += `\\${next}`; i += 2; }
    } else if (ch === ':') {
      const rest = parameter.slice(i + 1);
      return { name, passphrase: rest.length > 0 ? rest : null };
    } else {
      name += ch;
      i += 1;
    }
  }
  return { name, passphrase: null };
}

function parseLocalPortRange(value: string): LocalPortRange | null {
  const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(value);
  if (!match) return null;
  const first = Number(match[1]);
  const last = match[2] === undefined ? first : Number(match[2]);
  if (first > 65535 || last > 65535 || last < first) return null;
  return { first, count: last - first + 1 };
}

function defaults(): CurlOptions {
  return {
    head: false,
    include: false,
    insecure: false,
    certStatus: false,
    pinnedPublicKey: null,
    http2: false,
    proxy: null,
    tlsMin: null,
    tlsMax: null,
    ciphers: null,
    tls13Ciphers: null,
    curves: null,
    cert: null,
    certType: null,
    key: null,
    keyType: null,
    keyPassphrase: null,
    silent: false,
    showError: false,
    verbose: false,
    fail: false,
    location: false,
    remoteName: false,
    outputs: [],
    writeOut: null,
    method: null,
    data: [],
    json: false,
    headers: [],
    user: null,
    userAgent: CURL_USER_AGENT,
    maxRedirs: 50,
    resolve: [],
    caCert: null,
    crlFile: null,
    cookie: null,
    cookieJar: null,
    version: false,
    help: null,
    dataInQuery: false,
    referer: null,
    range: null,
    dumpHeader: null,
    uploadFile: null,
    form: [],
    retry: 0,
    retryAllErrors: false,
    connectTimeoutMs: null,
    maxTimeMs: null,
    localPorts: null,
    ftpPort: null,
    listOnly: false,
    useAscii: false,
    disableEprt: false,
    compressed: false,
    disableEpsv: false,
    ipFamily: null,
    urls: [],
  };
}

function usageFailure(first: string | null, exitCode = 2): CurlParseResult {
  return { ok: false, message: first ? `${first}\n${TRY_HELP}` : TRY_HELP, exitCode };
}

function escapedForForm(text: string): string {
  return encodeURIComponent(text)
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, '+');
}

function unreadableFile(opts: CurlOptions, spelling: string, path: string): CurlParseResult {
  const opened = opts.silent ? '' : `curl: Failed to open ${path}\n`;
  return usageFailure(`${opened}curl: option ${spelling}: error encountered when reading a file`, 26);
}

function withoutLineEnds(text: string): string {
  return text.replace(/[^\n]*\n?/g, (line) => line.split(/[\r\n]/, 1)[0]);
}

function urlEncodedData(value: string, readFile: CurlArgsSources['readFile']): { text: string } | { missing: string } {
  const at = value.indexOf('=') >= 0 ? value.indexOf('=') : value.indexOf('@');
  const name = at > 0 ? `${value.slice(0, at)}=` : '';
  if (at < 0 || value[at] === '=') return { text: name + escapedForForm(value.slice(at + 1)) };
  const path = value.slice(at + 1);
  const content = readFile(path);
  if (content === null) return { missing: path };
  return { text: content === '' ? '' : name + escapedForForm(content) };
}

function pushFileOrData(
  opts: CurlOptions, value: string, spelling: string, readFile: CurlArgsSources['readFile'], raw: boolean,
): CurlParseResult | null {
  if (!value.startsWith('@')) {
    opts.data.push(value);
    return null;
  }
  const content = readFile(value.slice(1));
  if (content === null) return unreadableFile(opts, spelling, value.slice(1));
  opts.data.push(raw ? content : withoutLineEnds(content));
  return null;
}

function unknownShort(letter: string): CurlParseResult {
  return usageFailure(`curl: option -${letter}: is unknown`);
}

function unknownLong(name: string): CurlParseResult {
  return usageFailure(`curl: option --${name}: is unknown`);
}

function unsupported(spelling: string): CurlParseResult {
  return usageFailure(`curl: option ${spelling}: is not implemented in this simulator`);
}

function missingParam(spelling: string): CurlParseResult {
  return usageFailure(`curl: option ${spelling}: requires parameter`);
}

function parseResolveEntry(raw: string): CurlResolveEntry | null {
  const cleaned = raw.startsWith('+') ? raw.slice(1) : raw;
  const parts = cleaned.split(':');
  if (parts.length < 3) return null;
  const host = parts[0];
  const port = Number(parts[1]);
  const address = parts.slice(2).join(':');
  if (!host || !Number.isInteger(port) || port <= 0 || !address) return null;
  return { host, port, address };
}

function applyValued(
  opts: CurlOptions,
  key: string,
  value: string,
  spelling: string,
  sources: CurlArgsSources,
): CurlParseResult | null {
  switch (key) {
    case 'o': opts.outputs.push(value); break;
    case 'w': opts.writeOut = value; break;
    case 'X': opts.method = value.toUpperCase(); break;
    case 'x': opts.proxy = value; break;
    case 'd': return pushFileOrData(opts, value, spelling, sources.readFile, false);
    case 'data-binary': return pushFileOrData(opts, value, spelling, sources.readFile, true);
    case 'data-raw': opts.data.push(value); break;
    case 'json': {
      const refused = pushFileOrData(opts, value, spelling, sources.readFile, true);
      if (refused !== null) return refused;
      const last = opts.data.pop() ?? '';
      if (opts.json && opts.data.length > 0) opts.data[opts.data.length - 1] += last;
      else opts.data.push(last);
      opts.json = true;
      break;
    }
    case 'H': {
      if (!value.startsWith('@')) {
        opts.headers.push(value);
        break;
      }
      const lines = sources.readFile(value.slice(1));
      if (lines === null) return unreadableFile(opts, spelling, value.slice(1));
      opts.headers.push(...lines.split(/[\r\n]+/).filter((line) => line !== ''));
      break;
    }
    case 'u': opts.user = value; break;
    case 'P': opts.ftpPort = value; break;
    case 'b': opts.cookie = value; break;
    case 'c': opts.cookieJar = value; break;
    case 'e': opts.referer = value; break;
    case 'r': opts.range = value; break;
    case 'D': opts.dumpHeader = value; break;
    case 'T': opts.uploadFile = value; break;
    case 'F': opts.form.push(value); break;
    case 'form-string': {
      // `--form-string` ne donne AUCUN sens à `@` ni `<` : c'est sa
      // raison d'être, envoyer une valeur qui commence par l'un des
      // deux sans qu'elle soit prise pour un fichier.
      const eq = value.indexOf('=');
      opts.form.push(eq > 0
        ? `${value.slice(0, eq)}=${LITTERAL}${value.slice(eq + 1)}`
        : value);
      break;
    }
    case 'retry': {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0) {
        return { ok: false, message: `curl: (2) retry is not a valid number: ${value}`, exitCode: 2 };
      }
      opts.retry = n;
      break;
    }
    case 'data-urlencode': {
      const encoded = urlEncodedData(value, sources.readFile);
      if ('missing' in encoded) return unreadableFile(opts, spelling, encoded.missing);
      opts.data.push(encoded.text);
      break;
    }
    case 'A': opts.userAgent = value; break;
    case 'resolve': {
      const entry = parseResolveEntry(value);
      if (!entry) {
        return { ok: false, message: `curl: (3) Couldn't parse CURLOPT_RESOLVE entry '${value}'`, exitCode: 3 };
      }
      opts.resolve.push(entry);
      break;
    }
    case 'cacert': opts.caCert = value; break;
    case 'crlfile': opts.crlFile = value; break;
    case 'pinnedpubkey': opts.pinnedPublicKey = value; break;
    case 'tls-max': {
      const versions: Record<string, TlsProtocolVersion> = { '1.0': '1.0', '1.1': '1.1', '1.2': '1.2', '1.3': '1.3' };
      const version = versions[value];
      if (!version) return usageFailure(`curl: option ${spelling}: unsupported TLS version: ${value}`);
      opts.tlsMax = version;
      break;
    }
    case 'ciphers': opts.ciphers = value; break;
    case 'tls13-ciphers': opts.tls13Ciphers = value; break;
    case 'curves': opts.curves = value; break;
    case 'cert-type': opts.certType = value; break;
    case 'key': opts.key = value; break;
    case 'key-type': opts.keyType = value; break;
    case 'pass': opts.keyPassphrase = value; break;
    case 'url': opts.urls.push(value); break;
    case 'oauth2-bearer': opts.headers.unshift(`Authorization: Bearer ${value}`); break;
    case 'E': {
      const split = splitCertParameter(value);
      opts.cert = split.name;
      if (split.passphrase !== null) opts.keyPassphrase = split.passphrase;
      break;
    }
    case 'connect-timeout': {
      const seconds = Number(value);
      if (value.trim() === '' || !Number.isFinite(seconds) || seconds < 0) {
        return usageFailure(`curl: option ${spelling}: expected a proper numerical parameter`);
      }
      opts.connectTimeoutMs = seconds === 0 ? null : Math.round(seconds * 1000);
      break;
    }
    case 'local-port': {
      const range = parseLocalPortRange(value);
      if (!range) return usageFailure(`curl: option ${spelling}: is badly used here`);
      opts.localPorts = range;
      break;
    }
    case 'm': {
      const seconds = Number(value);
      if (value.trim() === '' || !Number.isFinite(seconds) || seconds < 0) {
        return usageFailure(`curl: option ${spelling}: expected a proper numerical parameter`);
      }
      opts.maxTimeMs = seconds === 0 ? null : Math.round(seconds * 1000);
      break;
    }
    case 'max-redirs': {
      const n = Number(value);
      if (!Number.isFinite(n)) return missingParam(spelling);
      opts.maxRedirs = n < 0 ? Number.POSITIVE_INFINITY : n;
      break;
    }
    default: return unknownLong(key);
  }
  return null;
}

function applyFlag(opts: CurlOptions, letter: string): void {
  switch (letter) {
    case 'I': opts.head = true; break;
    case 'l': opts.listOnly = true; break;
    case 'B': opts.useAscii = true; break;
    case '4': opts.ipFamily = 4; break;
    case '6': opts.ipFamily = 6; break;
    case 'compressed': opts.compressed = true; break;
    case 'disable-eprt': opts.disableEprt = true; break;
    case 'eprt': opts.disableEprt = false; break;
    case 'disable-epsv': opts.disableEpsv = true; break;
    case 'epsv': opts.disableEpsv = false; break;
    case 'ftp-pasv': opts.ftpPort = null; break;
    case 'i': opts.include = true; break;
    case 'V': opts.version = true; break;
    case 'retry-all-errors': opts.retryAllErrors = true; break;
    case 'k': opts.insecure = true; break;
    case 'cert-status': opts.certStatus = true; break;
    case 'http2': opts.http2 = true; break;
    case 'tlsv1.0': opts.tlsMin = '1.0'; break;
    case 'tlsv1.1': opts.tlsMin = '1.1'; break;
    case 'tlsv1.2': opts.tlsMin = '1.2'; break;
    case 'tlsv1.3': opts.tlsMin = '1.3'; break;
    case 's': opts.silent = true; break;
    case 'S': opts.showError = true; break;
    case 'v': opts.verbose = true; break;
    case 'f': opts.fail = true; break;
    case 'L': opts.location = true; break;
    case 'O': opts.remoteName = true; break;
    case 'G': opts.dataInQuery = true; break;
  }
}

function withdrawFlag(opts: CurlOptions, flag: string): void {
  const untouched = defaults();
  const raised = defaults();
  applyFlag(raised, flag);
  const changed = (Object.keys(untouched) as (keyof CurlOptions)[]).filter((key) => typeof untouched[key] !== 'object' && untouched[key] !== raised[key]);
  Object.assign(opts, Object.fromEntries(changed.map((key) => [key, untouched[key]])));
}

function dataMovedToQuery(opts: CurlOptions): CurlOptions {
  if (!opts.dataInQuery || opts.data.length === 0) return opts;
  const query = opts.data.join('&');
  return { ...opts, data: [], urls: opts.urls.map((url) => `${url}${url.includes('?') ? '&' : '?'}${query}`) };
}

export function parseCurlArgs(args: readonly string[], sources: CurlArgsSources = NO_SOURCES): CurlParseResult {
  const parsed = parseWith(args, sources);
  if (parsed.ok === true || !sources.manualBuiltIn) return parsed;
  return { ...parsed, message: parsed.message.replace(TRY_HELP, TRY_HELP_OR_MANUAL) };
}

function parseWith(args: readonly string[], sources: CurlArgsSources): CurlParseResult {
  const opts = defaults();
  let onlyOperands = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (onlyOperands || arg === '-' || !arg.startsWith('-')) {
      opts.urls.push(arg);
      continue;
    }
    if (arg === '--') { onlyOperands = true; continue; }

    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      const inline = eq === -1 ? null : arg.slice(eq + 1);

      if (NEEDS_ABSENT_LIBCURL_FEATURE.has(name)) {
        return usageFailure(`curl: option --${name}: the installed libcurl version doesn't support this`);
      }
      if (name === 'help') return { ok: true, options: { ...opts, help: curlHelp(args[i + 1] ?? null) } };
      if (LONG_NO_ARG[name] !== undefined) {
        applyFlag(opts, LONG_NO_ARG[name]);
        continue;
      }
      const withdrawn = name.startsWith('no-') ? LONG_NO_ARG[name.slice(3)] : undefined;
      if (withdrawn !== undefined) {
        withdrawFlag(opts, withdrawn);
        continue;
      }
      const valued = LONG_WITH_ARG[name];
      if (valued === undefined) return curlKnowsLong(name) ? unsupported(`--${name}`) : unknownLong(name);
      const value = inline !== null ? inline : args[++i];
      if (value === undefined) return missingParam(`--${name}`);
      const failure = applyValued(opts, valued, value, `--${name}`, sources);
      if (failure) return failure;
      continue;
    }

    const cluster = arg.slice(1);
    for (let c = 0; c < cluster.length; c++) {
      const letter = cluster[c];
      if (letter === 'h') return { ok: true, options: { ...opts, help: curlHelp(cluster.slice(c + 1) || (args[i + 1] ?? null)) } };
      if (SHORT_NO_ARG.includes(letter)) { applyFlag(opts, letter); continue; }
      if (SHORT_WITH_ARG.includes(letter)) {
        const rest = cluster.slice(c + 1);
        const value = rest.length > 0 ? rest : args[++i];
        if (value === undefined) return missingParam(`-${letter}`);
        const failure = applyValued(opts, letter, value, `-${letter}`, sources);
        if (failure) return failure;
        c = cluster.length;
        continue;
      }
      return curlKnowsShort(letter) ? unsupported(`-${letter}`) : unknownShort(letter);
    }
  }

  // `--version` n'effectue aucun transfert : elle n'exige donc pas
  // d'URL, et l'exiger ferait répondre le mode d'emploi à la commande la
  // plus tapée de toutes.
  if (opts.version) return { ok: true, options: opts };
  if (opts.urls.length === 0) return usageFailure(null);
  return { ok: true, options: dataMovedToQuery(opts) };
}

export function remoteNameFor(path: string): string | null {
  const withoutQuery = path.split(/[?#]/)[0];
  const last = withoutQuery.split('/').pop() ?? '';
  return last.length > 0 ? last : null;
}
