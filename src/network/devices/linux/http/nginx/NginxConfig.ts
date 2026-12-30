import { errnoNumber, strerror, type Errno } from '@/network/core/Errno';
import {
  checkAccessDirective, DEFAULT_ACCESS_SETTINGS, NGINX_ACCESS_DIRECTIVES, resolveAccessSettings, type NginxAccessSettings,
} from './NginxAccess';
import { checkLocationBlock, locationRule, type NginxLocationModifier } from './NginxLocationMatch';
import { resolveAddHeaders, type NginxAddHeader } from './NginxHeaders';
import { NGINX_CONF_PATH } from './NginxFiles';
import {
  NGINX_SSL_DIRECTIVES, checkSslDirective, resolveSslSettings, sslMergeProblem, parseNginxSeconds,
  type NginxSslDirective, type NginxSslSettings,
} from './NginxSsl';
import {
  NGINX_MIME_DIRECTIVES, DEFAULT_CONTENT_TYPES, checkMimeDirective, checkTypesEntry, resolveContentTypes,
  type NginxContentTypes,
} from './NginxMime';
import { parseReturn, type NginxReturnRule } from './NginxReturn';
import { checkTryFilesDirective, resolveTryFiles, type NginxTryFiles } from './NginxTryFiles';
import { checkErrorPageDirective, resolveErrorPages, type NginxErrorPageRule } from './NginxErrorPage';
import {
  NGINX_REDIRECT_DIRECTIVES, DEFAULT_REDIRECT_SETTINGS, checkRedirectDirective, resolveRedirectSettings,
  type NginxRedirectSettings,
} from './NginxRedirect';
import {
  NGINX_GZIP_DIRECTIVES, DEFAULT_GZIP_SETTINGS, checkGzipDirective, resolveGzipSettings,
  type NginxGzipSettings,
} from './NginxGzip';
import {
  NGINX_CONDITIONAL_DIRECTIVES, DEFAULT_CONDITIONAL_SETTINGS, checkConditionalDirective, resolveConditionalSettings,
  type NginxConditionalSettings,
} from './NginxConditional';
import {
  NGINX_LIMIT_REQ_DIRECTIVES, DEFAULT_LIMIT_REQ_SETTINGS, checkLimitReqDirective, resolveLimitReqSettings,
  extractLimitZones, undefinedLimitZone, type NginxLimitReqSettings, type LimitReqZone,
} from './NginxLimitReq';
import {
  NGINX_AUTH_BASIC_DIRECTIVES, DEFAULT_AUTH_BASIC_SETTINGS, checkAuthBasicDirective, resolveAuthBasicSettings,
  type NginxAuthBasicSettings,
} from './NginxAuthBasic';
import {
  NGINX_COOKIE_DIRECTIVES, DEFAULT_COOKIE_SETTINGS, checkCookieDirective, resolveCookieSettings,
  type NginxCookieSettings,
} from './NginxCookie';
import {
  beginVariableCollection, currentUserVariables, declareUserVariables, endVariableCollection, noteUserVariable,
} from './NginxVariables';
import {
  NGINX_REWRITE_DIRECTIVES, buildRewriteOps, checkRewriteDirective, declaredUserVariables, type NginxRewriteOp,
} from './NginxRewrite';

export interface NginxToken {
  readonly value: string;
  readonly line: number;
  readonly file: string;
  readonly punct?: '{' | '}' | ';';
}

export interface NginxDirective {
  readonly name: string;
  readonly args: readonly string[];
  readonly line: number;
  readonly file: string;
  readonly block?: readonly NginxDirective[];
}

export interface NginxConfigError {
  readonly message: string;
}

export type NginxParseResult =
  | { ok: true; tree: readonly NginxDirective[] }
  | { ok: false; error: NginxConfigError };

export interface NginxFileSource {
  read(path: string): string | null;
  absenceErrno?(path: string): Errno;
  list(dir: string): string[] | null;
}

export function openFailure(files: Pick<NginxFileSource, 'absenceErrno'>, path: string): string {
  const errno = files.absenceErrno?.(path) ?? 'ENOENT';
  return `open() "${path}" failed (${errnoNumber(errno)}: ${strerror(errno)})`;
}

const SCRIPT_ONLY = new Set(['set', 'rewrite', 'break', 'return']);

const IF_ALLOWED = new Set(['set', 'rewrite', 'break', 'return', 'add_header', 'root', 'proxy_pass']);

const APPLIED_BLOCKS = new Set(['http', 'server', 'location', 'events', 'if', 'upstream', 'types']);

/**
 * Les méthodes d'équilibrage. `least_conn` est REFUSÉE plutôt
 * qu'acceptée : elle choisit le membre qui a le moins de connexions en
 * cours, et rien ici n'en tient — la livraison des trames est
 * synchrone, il n'y a jamais deux requêtes en vol. L'accepter
 * reviendrait à faire du tour de rôle en l'appelant autrement.
 */
const UPSTREAM_METHODES_ABSENTES = new Set(['least_conn', 'hash', 'random', 'least_time']);


const APPLIED_DIRECTIVES = new Set([
  ...NGINX_SSL_DIRECTIVES, ...NGINX_GZIP_DIRECTIVES, ...NGINX_REDIRECT_DIRECTIVES, ...NGINX_MIME_DIRECTIVES, ...NGINX_CONDITIONAL_DIRECTIVES, ...NGINX_COOKIE_DIRECTIVES, ...NGINX_AUTH_BASIC_DIRECTIVES, ...NGINX_LIMIT_REQ_DIRECTIVES,
  'listen', 'server_name', 'root', 'index', 'try_files', 'return', ...NGINX_REWRITE_DIRECTIVES,
  'error_page', 'autoindex', 'access_log', 'log_format', 'error_log', 'include',
  'add_header', 'alias', 'server_tokens', ...NGINX_ACCESS_DIRECTIVES,
  // §P5 — these two DECIDE which certificate a `listen … ssl` port
  // presents, so they belong here and not in `ACCEPTED_INERT`.
  // §P6 — `proxy_pass` DÉCIDE vers où la requête part, `proxy_set_header`
  // ce qu'elle emporte, et `server` (dans un bloc `upstream`) nomme la
  // cible. Les trois agissent ; elles ne peuvent pas être inertes.
  'proxy_pass', 'proxy_set_header', 'proxy_connect_timeout',
]);

/**
 * Directives sans effet observable ici, acceptées quand même.
 *
 * C'est l'exception assumée au principe P1 (docs/PRD-Nginx.md §5) : elles
 * décrivent un ordonnancement, un réglage de tampon ou une compression que
 * ce simulateur ne modélise pas. Les refuser rendrait invalide tout
 * `nginx.conf` réel, à commencer par celui que Debian livre — le refus
 * coûterait plus de vérité qu'il n'en apporterait.
 */
const ACCEPTED_INERT = new Set([
  'user', 'pid', 'worker_processes', 'worker_connections', 'worker_rlimit_nofile',
  'multi_accept', 'sendfile', 'tcp_nopush', 'tcp_nodelay', 'keepalive_timeout',
  'keepalive_requests', 'types_hash_max_size', 'server_names_hash_bucket_size',
  'client_max_body_size', 'client_body_timeout', 'client_header_timeout', 'send_timeout',
  'gzip_buffers',
  'charset', 'etag', 'expires', 'error_page_recursive',
  'reset_timedout_connection', 'open_file_cache', 'aio', 'directio',
  // §P6 — réglages du mandataire sans effet observable ici : le temps
  // n'existe pas (la livraison des trames est synchrone), donc aucun
  // délai ne peut expirer, et il n'y a pas de tampon à dimensionner.
  'proxy_buffering', 'proxy_buffers', 'proxy_buffer_size',
  'proxy_read_timeout', 'proxy_send_timeout',
  'proxy_http_version', 'proxy_next_upstream', 'keepalive',
]);

/**
 * Connues de nginx, avec un effet réel que cette version ne sait pas
 * produire. Refusées en le disant — jamais avalées, jamais confondues avec
 * une faute de frappe.
 */
const KNOWN_UNSUPPORTED = new Set([
  // `proxy_pass`, `proxy_set_header` et le bloc `upstream` ont quitté
  // cette liste : docs/PRD-Nginx.md §P6 les IMPLÉMENTE.
  'fastcgi_pass', 'fastcgi_param', 'fastcgi_index', 'include_fastcgi',
  'limit_conn', 'limit_conn_zone',
  'stub_status', 'sub_filter',
  'geo', 'map', 'split_clients', 'perl', 'lua_package_path',
]);

function emerg(message: string, file: string, line: number): NginxConfigError {
  return { message: `nginx: [emerg] ${message} in ${file}:${line}` };
}

const CONFIGURATION_ESCAPES: Readonly<Record<string, string>> = { '"': '"', "'": "'", '\\': '\\', t: '\t', r: '\r', n: '\n' };

function unescaped(character: string): string {
  return CONFIGURATION_ESCAPES[character] ?? `\\${character}`;
}

function tokenize(text: string, file: string): NginxToken[] {
  const tokens: NginxToken[] = [];
  let line = 1;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') { line++; i++; continue; }
    if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
    if (ch === '#') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (ch === '{' || ch === '}' || ch === ';') {
      tokens.push({ value: ch, line, file, punct: ch });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let out = '';
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\n') line++;
        const escaped = text[i] === '\\' && i + 1 < text.length;
        out += escaped ? unescaped(text[i + 1]) : text[i];
        i += escaped ? 2 : 1;
      }
      i++;
      tokens.push({ value: out, line, file });
      continue;
    }
    let word = '';
    while (i < text.length && !' \t\r\n{};#'.includes(text[i])) {
      const escaped = text[i] === '\\' && i + 1 < text.length;
      word += escaped ? unescaped(text[i + 1]) : text[i];
      i += escaped ? 2 : 1;
    }
    tokens.push({ value: word, line, file });
  }
  return tokens;
}

function globMatch(pattern: string, name: string): boolean {
  const rx = new RegExp('^' + pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
  return rx.test(name);
}

function resolveInclude(source: NginxFileSource, pattern: string): string[] {
  if (!pattern.includes('*')) {
    return source.read(pattern) === null ? [] : [pattern];
  }
  const slash = pattern.lastIndexOf('/');
  const dir = pattern.slice(0, slash) || '/';
  const glob = pattern.slice(slash + 1);
  const entries = source.list(dir);
  if (!entries) return [];
  return entries
    .filter((e) => globMatch(glob, e))
    .sort()
    .map((e) => `${dir}/${e}`);
}

interface ParseState {
  tokens: NginxToken[];
  pos: number;
}

/**
 * §P6 — `server` a deux sens chez nginx selon l'endroit : un BLOC qui
 * décrit un site, et une DIRECTIVE qui nomme un membre d'`upstream`.
 * Les distinguer demande de savoir dans quel bloc on se trouve, d'où ce
 * paramètre : sans lui, accepter `server 10.0.0.2:8080;` partout
 * laisserait passer au niveau `http` une ligne que nginx refuse.
 */
function parseBlock(
  state: ParseState,
  source: NginxFileSource,
  depth: number,
  seen: Set<string>,
  parent: string | null = null,
  parentArgs: readonly string[] | null = null,
): NginxParseResult {
  const out: NginxDirective[] = [];

  for (;;) {
    const token = state.tokens[state.pos];
    if (token === undefined) {
      if (depth === 0) return { ok: true, tree: out };
      const last = state.tokens[state.tokens.length - 1];
      return {
        ok: false,
        error: emerg('unexpected end of file, expecting "}"', last?.file ?? NGINX_CONF_PATH, last?.line ?? 1),
      };
    }

    if (token.punct === '}') {
      if (depth === 0) {
        return { ok: false, error: emerg('unexpected "}"', token.file, token.line) };
      }
      state.pos++;
      return { ok: true, tree: out };
    }

    if (token.punct === ';' || token.punct === '{') {
      return { ok: false, error: emerg(`unexpected "${token.value}"`, token.file, token.line) };
    }

    const name = token.value;
    const line = token.line;
    const file = token.file;
    state.pos++;

    const args: string[] = [];
    for (;;) {
      const next = state.tokens[state.pos];
      if (next === undefined) {
        return { ok: false, error: emerg('unexpected end of file, expecting ";" or "}"', file, line) };
      }
      if (next.punct === ';' || next.punct === '{') break;
      if (next.punct === '}') {
        return { ok: false, error: emerg('unexpected "}"', next.file, next.line) };
      }
      args.push(next.value);
      state.pos++;
    }

    const terminator = state.tokens[state.pos];

    if (parent === 'types' && terminator.punct === ';') {
      state.pos++;
      const problem = checkTypesEntry(args, name);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
      out.push({ name, args, line, file });
      continue;
    }

    if (terminator.punct === '{') {
      if (name === 'types') {
        const problem = checkMimeDirective(name, args, false, parent);
        if (problem) return { ok: false, error: emerg(problem, file, line) };
      }
      if (!APPLIED_BLOCKS.has(name)) {
        return { ok: false, error: unknownOrUnsupported(name, file, line) };
      }
      if (name === 'if') {
        const problem = checkRewriteDirective('if', args, parent, currentUserVariables());
        if (problem) return { ok: false, error: emerg(problem, file, line) };
      }
      if (parent === 'if') {
        return { ok: false, error: emerg('"if" directive is not allowed here', file, line) };
      }
      if (name === 'location') {
        const problem = parent !== 'server' && parent !== 'location'
          ? '"location" directive is not allowed here'
          : checkLocationBlock(args, out.filter((d) => d.name === 'location').map((d) => d.args), parent === 'location' ? parentArgs : null);
        if (problem) return { ok: false, error: emerg(problem, file, line) };
      }
      state.pos++;
      const inner = parseBlock(state, source, depth + 1, seen, name, args);
      if (inner.ok === false) return inner;
      out.push({ name, args, line, file, block: inner.tree });
      continue;
    }

    state.pos++;

    if (name === 'include') {
      if (args.length !== 1) {
        return { ok: false, error: emerg('invalid number of arguments in "include" directive', file, line) };
      }
      for (const path of resolveInclude(source, args[0])) {
        if (seen.has(path)) continue;
        seen.add(path);
        const text = source.read(path);
        if (text === null) continue;
        const nested = parseBlock({ tokens: tokenize(text, path), pos: 0 }, source, 0, seen, parent, parentArgs);
        if (nested.ok === false) return nested;
        out.push(...nested.tree);
      }
      continue;
    }

    if (name === 'proxy_connect_timeout') {
      if (args.length !== 1) {
        return { ok: false, error: emerg('invalid number of arguments in "proxy_connect_timeout" directive', file, line) };
      }
      if (parseNginxSeconds(args[0]) === null) {
        return { ok: false, error: emerg('"proxy_connect_timeout" directive invalid value', file, line) };
      }
    }
    // `proxy_pass` n'a de sens que dans une `location` : c'est elle qui
    // dit QUELLES requêtes partent vers l'amont. Écrite dans un `server`,
    // nginx la refuse — et le refus doit être celui-là, pas
    // « not supported », maintenant que le simulateur la met en œuvre.
    if (name === 'proxy_pass' && parent !== 'location' && parent !== 'if') {
      return { ok: false, error: emerg('"proxy_pass" directive is not allowed here', file, line) };
    }
    if (parent === 'upstream' && UPSTREAM_METHODES_ABSENTES.has(name)) {
      return { ok: false, error: emerg(`directive "${name}" is not supported by this simulator`, file, line) };
    }
    if (parent === 'upstream' && name === 'ip_hash') {
      out.push({ name, args, line, file });
      continue;
    }
    if (parent === 'upstream' && name === 'server') {
      if (args.length === 0) {
        return { ok: false, error: emerg('invalid number of arguments in "server" directive', file, line) };
      }
      const mauvais = validateUpstreamServer(args);
      if (mauvais) return { ok: false, error: emerg(mauvais, file, line) };
      out.push({ name, args, line, file });
      continue;
    }
    if (name === 'server') {
      // Hors d'un `upstream`, `server` est un bloc. Le message est celui
      // de nginx pour une directive écrite là où elle n'a pas cours,
      // et non « unknown directive » : nginx la connaît très bien.
      return { ok: false, error: emerg('"server" directive is not allowed here', file, line) };
    }
    if (!APPLIED_DIRECTIVES.has(name) && !ACCEPTED_INERT.has(name)) {
      return { ok: false, error: unknownOrUnsupported(name, file, line) };
    }
    if (NGINX_SSL_DIRECTIVES.has(name)) {
      if (parent !== 'http' && parent !== 'server') {
        return { ok: false, error: emerg(`"${name}" directive is not allowed here`, file, line) };
      }
      const problem = checkSslDirective(name, args, out.some((d) => d.name === name));
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }

    if (NGINX_GZIP_DIRECTIVES.has(name)) {
      const problem = checkGzipDirective(name, args, out.some((d) => d.name === name), parent);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }

    if (NGINX_LIMIT_REQ_DIRECTIVES.has(name)) {
      const problem = checkLimitReqDirective(name, args, out, parent);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }

    if (NGINX_AUTH_BASIC_DIRECTIVES.has(name)) {
      const problem = checkAuthBasicDirective(name, args, out, parent);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }

    if (NGINX_COOKIE_DIRECTIVES.has(name)) {
      const problem = checkCookieDirective(name, args, out, parent);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }

    if (NGINX_CONDITIONAL_DIRECTIVES.has(name)) {
      const problem = checkConditionalDirective(name, args, out.some((d) => d.name === name), parent);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }

    if (NGINX_ACCESS_DIRECTIVES.has(name)) {
      const problem = checkAccessDirective(name, args, out.some((d) => d.name === name), parent);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }
    if (name === 'alias' || (name === 'root' && parent === 'location')) {
      const earlier = out.find((d) => d.name === 'alias' || d.name === 'root');
      const problem = parent !== 'location' ? '"alias" directive is not allowed here'
        : args.length !== 1 ? `invalid number of arguments in "${name}" directive`
          : earlier === undefined ? null
            : earlier.name === name ? `"${name}" directive is duplicate`
              : `"${name}" directive is duplicate, "${earlier.name}" directive was specified earlier`;
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }
    if (name === 'server_tokens') {
      const problem = parent === null || !['http', 'server', 'location'].includes(parent) ? '"server_tokens" directive is not allowed here'
        : args.length !== 1 ? 'invalid number of arguments in "server_tokens" directive'
          : out.some((d) => d.name === name) ? '"server_tokens" directive is duplicate'
            : ['on', 'off', 'build'].includes(args[0]) ? null : `invalid value "${args[0]}"`;
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }
    if (name === 'default_type') {
      const problem = checkMimeDirective(name, args, out.some((d) => d.name === name), parent);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }
    if (name === 'try_files') {
      const problem = checkTryFilesDirective(args, out.some((d) => d.name === name), parent);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }
    if (name === 'error_page') {
      const problem = checkErrorPageDirective(args, parent);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }
    if (name === 'set' && args[0]?.startsWith('$')) noteUserVariable(args[0].slice(1));
    if (NGINX_REWRITE_DIRECTIVES.has(name) || (name === 'return' && parent !== null)) {
      const problem = checkRewriteDirective(name, args, parent, currentUserVariables());
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }
    if (parent === 'if' && !IF_ALLOWED.has(name)) {
      return { ok: false, error: emerg(`directive "${name}" is not supported inside "if" by this simulator`, file, line) };
    }
    if (name === 'return') {
      const rule = parseReturn(args);
      if (typeof rule === 'string') return { ok: false, error: emerg(rule, file, line) };
    }
    if (NGINX_REDIRECT_DIRECTIVES.has(name)) {
      const problem = checkRedirectDirective(name, args, out, parent);
      if (problem) return { ok: false, error: emerg(problem, file, line) };
    }

    out.push({ name, args, line, file });
  }
}

/**
 * `weight=2` était lu par personne. Un paramètre qu'on ne connaît pas
 * doit être refusé, et non ignoré : c'est la même règle que pour les
 * paramètres de `listen` (§9.7), et pour la même raison — un réglage
 * accepté sans effet fait croire à un comportement qui n'existe pas.
 */
const UPSTREAM_PARAMS_DRAPEAUX = new Set(['down', 'backup', 'resolve']);
const UPSTREAM_PARAMS_VALEUR = new Set([
  'weight', 'max_fails', 'fail_timeout', 'max_conns', 'slow_start',
]);

function validateUpstreamServer(args: readonly string[]): string | null {
  for (const a of args.slice(1)) {
    const [cle, valeur] = a.split('=');
    const k = cle.toLowerCase();
    if (valeur === undefined) {
      if (UPSTREAM_PARAMS_DRAPEAUX.has(k)) continue;
      return `invalid parameter "${a}"`;
    }
    if (!UPSTREAM_PARAMS_VALEUR.has(k)) return `invalid parameter "${a}"`;
  }
  return parseUpstreamServer(args) ? null : `invalid parameter "${args.slice(1).join(' ')}"`;
}

function unknownOrUnsupported(name: string, file: string, line: number): NginxConfigError {
  if (KNOWN_UNSUPPORTED.has(name)) {
    return emerg(`directive "${name}" is not supported by this simulator`, file, line);
  }
  return emerg(`unknown directive "${name}"`, file, line);
}

export function unknownWorkerUser(tree: readonly NginxDirective[], hasAccount: (name: string) => boolean): NginxConfigError | null {
  const user = tree.find((directive) => directive.name === 'user');
  if (user === undefined || hasAccount(user.args[0])) return null;
  return emerg(`getpwnam("${user.args[0]}") failed`, user.file, user.line);
}

export function parseNginxConfig(source: NginxFileSource, path = NGINX_CONF_PATH): NginxParseResult {
  const text = source.read(path);
  if (text === null) {
    return {
      ok: false,
      error: { message: `nginx: [emerg] ${openFailure(source, path)}` },
    };
  }
  beginVariableCollection();
  parseBlock({ tokens: tokenize(text, path), pos: 0 }, source, 0, new Set([path]));
  declareUserVariables(endVariableCollection());
  return parseBlock({ tokens: tokenize(text, path), pos: 0 }, source, 0, new Set([path]));
}

/**
 * Ce que nginx exige au-delà de la syntaxe. Une configuration vide est
 * syntaxiquement correcte et pourtant refusée : sans section `events`, le
 * démon n'a pas de modèle de connexions et sort. C'est ce qui distingue un
 * `nginx.conf` VIDE d'un `nginx.conf` ABSENT (docs/PRD-Nginx.md §P3).
 */
export function validateNginxConfig(
  tree: readonly NginxDirective[],
  path = NGINX_CONF_PATH,
): NginxConfigError | null {
  if (!tree.some((d) => d.name === 'events')) {
    return { message: `nginx: [emerg] no "events" section in configuration in ${path}` };
  }
  const syntax = validateProxyPass(tree);
  if (syntax) return syntax;
  const unboundZone = undefinedLimitZone(tree, extractLimitZones(tree));
  if (unboundZone !== null) return { message: `nginx: [emerg] zero size shared memory zone "${unboundZone}"` };
  const scriptOnly = serverLevelIfProblem(tree, path);
  if (scriptOnly) return scriptOnly;
  for (const server of extractServers(tree)) {
    const problem = sslMergeProblem(server.ssl, server.listen.some((l) => l.ssl));
    if (problem) return { message: `nginx: [emerg] ${problem}` };
  }
  return null;
}

/**
 * §P6 — `nginx -t` refuse une URL de mandat qu'il ne sait pas lire, avec
 * le message du vrai. C'est le seul contrôle fait ICI : la RÉSOLUTION de
 * l'hôte n'en est pas un, parce qu'elle dépend de l'état du réseau au
 * moment de la requête et non du fichier. Un vrai nginx échoue au
 * démarrage sur un amont introuvable ; ici l'amont injoignable donne un
 * `502` et la raison dans `error.log`, ce qui est la panne que le TP
 * cherche à montrer.
 */
/**
 * Les paramètres de `listen`, rangés comme ce dépôt range les options
 * de `curl` et d'`openssl` : ceux qui AGISSENT, ceux que nginx connaît
 * et que cette version ne sait pas produire, et le reste — qui n'existe
 * pas et reçoit le message de nginx pour un paramètre invalide.
 */
const LISTEN_APPLIQUES = new Set(['default_server', 'ssl', 'http2']);

/**
 * Connus de nginx, réglages de socket sans effet observable ici : rien
 * ne modélise une file d'attente d'acceptation ni un tampon noyau. Ils
 * figurent dans des configurations réelles, donc les refuser coûterait
 * plus de vérité qu'il n'en apporterait — la règle déjà retenue pour
 * `worker_processes`.
 */
const LISTEN_INERTES = new Set([
  'bind', 'deferred', 'reuseport', 'so_keepalive',
]);
const LISTEN_INERTES_AVEC_VALEUR = new Set([
  'backlog', 'rcvbuf', 'sndbuf', 'accept_filter', 'setfib', 'fastopen', 'ipv6only',
]);

/**
 * Connus de nginx, avec un effet RÉEL que cette version ne produit pas.
 * Les accepter en silence est le pire des trois cas : un opérateur qui
 * a écrit `http2` croit tenir du HTTP/2, et la machine servait du
 * HTTP/1.1 sans le détromper. `proxy_protocol` est du même ordre — il
 * change le format sur le fil et la provenance de l'adresse du client.
 */
const LISTEN_NON_IMPLEMENTES = new Set(['http3', 'quic', 'spdy', 'proxy_protocol']);

function validateListenParams(node: NginxDirective): NginxConfigError | null {
  for (const arg of node.args.slice(1)) {
    const cle = arg.split('=')[0].toLowerCase();
    if (LISTEN_APPLIQUES.has(cle) || LISTEN_INERTES.has(cle)) continue;
    if (arg.includes('=') && LISTEN_INERTES_AVEC_VALEUR.has(cle)) continue;
    if (LISTEN_NON_IMPLEMENTES.has(cle)) {
      return emerg(
        `the "${cle}" parameter of the "listen" directive is not supported by this simulator`,
        node.file, node.line);
    }
    return emerg(`invalid parameter "${arg}"`, node.file, node.line);
  }
  return null;
}

function serverLevelIfProblem(nodes: readonly NginxDirective[], path: string): NginxConfigError | null {
  for (const node of nodes) {
    if (node.name === 'server') {
      for (const inner of node.block ?? []) {
        if (inner.name !== 'if') continue;
        const offender = (inner.block ?? []).find((d) => !SCRIPT_ONLY.has(d.name));
        if (offender !== undefined) {
          return emerg(`directive "${offender.name}" is not supported inside "if" at server level by this simulator`, offender.file || path, offender.line);
        }
      }
    } else if (node.block !== undefined) {
      const nested = serverLevelIfProblem(node.block, path);
      if (nested) return nested;
    }
  }
  return null;
}

function validateProxyPass(nodes: readonly NginxDirective[]): NginxConfigError | null {
  for (const node of nodes) {
    // §5 — `listen 443 ssl http2;` était accepté, et le serveur servait
    // du HTTP/1.1 : le paramètre était lu par personne. C'est le décor
    // que ce PRD supprime, et son cas le plus trompeur — un opérateur
    // qui a écrit `http2` croit tenir du HTTP/2, et rien dans la
    // machine ne le détrompe. Refusé tant que la couche ne le sert pas.
    if (node.name === 'listen') {
      const mauvais = validateListenParams(node);
      if (mauvais) return mauvais;
    }
    if (node.name === 'proxy_pass') {
      if (node.args.length !== 1) {
        return emerg('invalid number of arguments in "proxy_pass" directive', node.file, node.line);
      }
      if (!parseProxyPass(node.args[0])) {
        return emerg(`invalid URL prefix in "${node.args[0]}"`, node.file, node.line);
      }
    }
    if (node.name === 'upstream' && !node.args[0]) {
      return emerg('invalid number of arguments in "upstream" directive', node.file, node.line);
    }
    if (node.block) {
      const inner = validateProxyPass(node.block);
      if (inner) return inner;
    }
  }
  return null;
}

// ─── Modèle exploité par le serveur ────────────────────────────────────

/** §P6 — un membre d'`upstream`, tel que la ligne `server` l'écrit. */
export interface NginxUpstreamServer {
  readonly host: string;
  readonly port: number;
  readonly down: boolean;
  /** `weight=N` — combien de tours de rôle ce membre prend. */
  readonly weight: number;
  /** `max_fails=N` / `fail_timeout=Ns` — la détection passive de panne. */
  readonly maxFails: number;
  readonly failTimeoutMs: number;
  /** `backup` — servi seulement quand tous les autres sont hors service. */
  readonly backup: boolean;
}

/** La façon de choisir un membre. `least_conn` n'est pas ici : voir §9.10. */
export type NginxUpstreamMethod = 'round-robin' | 'ip_hash';

export interface NginxUpstream {
  readonly name: string;
  readonly servers: readonly NginxUpstreamServer[];
  readonly method: NginxUpstreamMethod;
}

/** §P6 — la cible d'un `proxy_pass`, telle qu'elle est écrite. */
export interface NginxProxyPass {
  /** `http` ou `https` — le second n'est pas servi, et le dit. */
  readonly scheme: string;
  /** Une adresse littérale, un nom d'hôte, ou le nom d'un `upstream`. */
  readonly host: string;
  readonly port: number;
  /**
   * Le chemin écrit après l'autorité, s'il y en a un.
   *
   * La règle de nginx tient à sa PRÉSENCE et non à sa valeur :
   * `proxy_pass http://amont;` transmet l'URI d'origine telle quelle,
   * `proxy_pass http://amont/;` remplace la partie du chemin qui a
   * servi à choisir la `location`. Une chaîne vide et `undefined` ne
   * veulent donc pas dire la même chose.
   */
  readonly path?: string;
  readonly url: string;
}

export const LOG_LEVELS = ['emerg', 'alert', 'crit', 'error', 'warn', 'notice', 'info', 'debug'] as const;
export type NginxLogLevel = (typeof LOG_LEVELS)[number];

function errorLogLevelOf(args: readonly string[]): NginxLogLevel {
  return LOG_LEVELS.find((level) => level === args[1]) ?? 'error';
}

export interface NginxLocation {
  readonly path: string;
  readonly modifier: NginxLocationModifier;
  readonly locations: readonly NginxLocation[];
  readonly alias?: string;
  readonly root?: string;
  readonly index?: readonly string[];
  readonly rewrites: readonly NginxRewriteOp[];
  readonly autoindex?: boolean;
  readonly addHeaders: readonly NginxAddHeader[];
  readonly access: NginxAccessSettings;
  readonly showsVersion: boolean;
  /** §P6 */
  readonly proxyPass?: NginxProxyPass;
  readonly proxySetHeaders: readonly (readonly [string, string])[];
  readonly gzip: NginxGzipSettings;
  readonly conditional: NginxConditionalSettings;
  readonly cookies: NginxCookieSettings;
  readonly auth: NginxAuthBasicSettings;
  readonly limit: NginxLimitReqSettings;
  readonly redirect: NginxRedirectSettings;
  readonly contentTypes: NginxContentTypes;
  readonly tryFiles?: NginxTryFiles;
  readonly errorPages: readonly NginxErrorPageRule[];
}

export interface NginxServerBlock {
  readonly listen: readonly NginxListen[];
  readonly serverNames: readonly string[];
  readonly root: string;
  readonly index: readonly string[];
  readonly locations: readonly NginxLocation[];
  readonly accessLog: string | null;
  readonly accessLogFormat: string | null;
  readonly errorLog: string | null;
  readonly errorLogLevel: NginxLogLevel;
  readonly addHeaders: readonly NginxAddHeader[];
  readonly access: NginxAccessSettings;
  readonly showsVersion: boolean;
  readonly ssl: NginxSslSettings;
  readonly sslFile: string;
  readonly sslLine: number;
  /** §P6 — hérités par les `location` qui n'en déclarent pas. */
  readonly proxySetHeaders: readonly (readonly [string, string])[];
  readonly gzip: NginxGzipSettings;
  readonly conditional: NginxConditionalSettings;
  readonly cookies: NginxCookieSettings;
  readonly auth: NginxAuthBasicSettings;
  readonly limit: NginxLimitReqSettings;
  readonly redirect: NginxRedirectSettings;
  readonly contentTypes: NginxContentTypes;
  readonly tryFiles?: NginxTryFiles;
  readonly errorPages: readonly NginxErrorPageRule[];
  readonly rewrites: readonly NginxRewriteOp[];
  readonly declaredVariables: ReadonlySet<string>;
}

export interface NginxListen {
  readonly address: string | null;
  readonly port: number;
  readonly defaultServer: boolean;
  readonly ssl: boolean;
  readonly http2: boolean;
}

const DEFAULT_LISTEN_PORT = 80;
const WILDCARD_ADDRESSES: ReadonlySet<string> = new Set(['0.0.0.0', '::']);

function listenAddress(written: string | undefined): string | null {
  return written === undefined || WILDCARD_ADDRESSES.has(written) ? null : written;
}

function parseListen(args: readonly string[]): NginxListen | null {
  if (args.length === 0) return null;
  const first = args[0];
  const bare = /^(\d+)$/.exec(first);
  const host = /^(?:\[(.*)\]|(\d+(?:\.\d+){3})|\*)(?::(\d+))?$/.exec(first);
  if (bare === null && host === null) return null;
  return {
    address: listenAddress(host?.[1] ?? host?.[2]),
    port: Number(bare?.[1] ?? host?.[3] ?? DEFAULT_LISTEN_PORT),
    defaultServer: args.includes('default_server'),
    ssl: args.includes('ssl'),
    http2: args.includes('http2'),
  };
}

/**
 * `proxy_pass http://hote[:port][/chemin]`.
 *
 * Le port par défaut suit le schéma (80 / 443) comme chez nginx, et le
 * chemin est conservé DISTINCT de son absence — voir `NginxProxyPass`.
 */
export function parseProxyPass(raw: string | undefined): NginxProxyPass | null {
  if (!raw) return null;
  const m = /^(https?):\/\/([^/:]+)(?::(\d+))?(\/.*)?$/.exec(raw);
  if (!m) return null;
  const scheme = m[1];
  const port = m[3] ? Number(m[3]) : (scheme === 'https' ? 443 : 80);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { scheme, host: m[2], port, path: m[4], url: raw };
}

/**
 * Un paramètre `clé=valeur` de la ligne `server`. Rendre `null` pour un
 * mot qu'on ne connaît pas est ce qui empêche `weight=2` d'être ignoré
 * en silence — c'était le cas, et un poids lu par personne est du
 * décor.
 */
function upstreamParam(args: readonly string[], nom: string): string | null {
  for (const a of args.slice(1)) {
    const [k, v] = a.split('=');
    if (k.toLowerCase() === nom && v !== undefined) return v;
  }
  return null;
}

function entierPositif(v: string | null, defaut: number): number | null {
  if (v === null) return defaut;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseUpstreamServer(args: readonly string[]): NginxUpstreamServer | null {
  const first = args[0];
  if (!first) return null;
  const m = /^([^:]+)(?::(\d+))?$/.exec(first);
  if (!m) return null;
  const port = m[2] ? Number(m[2]) : 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const weight = entierPositif(upstreamParam(args, 'weight'), 1);
  const maxFails = upstreamParam(args, 'max_fails') === null
    ? 1
    : Number(upstreamParam(args, 'max_fails'));
  const failTimeout = upstreamParam(args, 'fail_timeout');
  if (weight === null) return null;
  if (!Number.isInteger(maxFails) || maxFails < 0) return null;
  const secondes = failTimeout === null ? 10 : Number(failTimeout.replace(/s$/, ''));
  if (!Number.isFinite(secondes) || secondes < 0) return null;
  return {
    host: m[1], port,
    down: args.includes('down'),
    backup: args.includes('backup'),
    weight, maxFails, failTimeoutMs: secondes * 1000,
  };
}

export function extractUpstreams(tree: readonly NginxDirective[]): NginxUpstream[] {
  const out: NginxUpstream[] = [];
  const walk = (nodes: readonly NginxDirective[]): void => {
    for (const node of nodes) {
      if (node.name === 'upstream') {
        const servers: NginxUpstreamServer[] = [];
        let method: NginxUpstreamMethod = 'round-robin';
        for (const d of node.block ?? []) {
          if (d.name === 'ip_hash') { method = 'ip_hash'; continue; }
          if (d.name !== 'server') continue;
          const s = parseUpstreamServer(d.args);
          if (s) servers.push(s);
        }
        out.push({ name: node.args[0] ?? '', servers, method });
      } else if (node.block) walk(node.block);
    }
  };
  walk(tree);
  return out;
}

interface InheritedSettings {
  readonly gzip: NginxGzipSettings;
  readonly conditional: NginxConditionalSettings;
  readonly cookies: NginxCookieSettings;
  readonly auth: NginxAuthBasicSettings;
  readonly limit: NginxLimitReqSettings;
  readonly redirect: NginxRedirectSettings;
  readonly contentTypes: NginxContentTypes;
  readonly tryFiles: NginxTryFiles | undefined;
  readonly errorPages: readonly NginxErrorPageRule[];
  readonly addHeaders: readonly NginxAddHeader[];
  readonly access: NginxAccessSettings;
  readonly showsVersion: boolean;
}

const DEFAULT_INHERITED: InheritedSettings = Object.freeze({
  gzip: DEFAULT_GZIP_SETTINGS,
  conditional: DEFAULT_CONDITIONAL_SETTINGS,
  cookies: DEFAULT_COOKIE_SETTINGS,
  auth: DEFAULT_AUTH_BASIC_SETTINGS,
  limit: DEFAULT_LIMIT_REQ_SETTINGS,
  redirect: DEFAULT_REDIRECT_SETTINGS,
  contentTypes: DEFAULT_CONTENT_TYPES,
  tryFiles: undefined,
  errorPages: Object.freeze([]) as readonly NginxErrorPageRule[],
  addHeaders: Object.freeze([]) as readonly NginxAddHeader[],
  access: DEFAULT_ACCESS_SETTINGS,
  showsVersion: true,
});

function resolveInherited(parent: InheritedSettings, block: readonly NginxDirective[]): InheritedSettings {
  const gzip = resolveGzipSettings(parent.gzip, block.filter((d) => NGINX_GZIP_DIRECTIVES.has(d.name)));
  const conditional = resolveConditionalSettings(parent.conditional, block.filter((d) => NGINX_CONDITIONAL_DIRECTIVES.has(d.name)));
  const cookies = resolveCookieSettings(parent.cookies, block.filter((d) => NGINX_COOKIE_DIRECTIVES.has(d.name)));
  const auth = resolveAuthBasicSettings(parent.auth, block.filter((d) => NGINX_AUTH_BASIC_DIRECTIVES.has(d.name)));
  const limit = resolveLimitReqSettings(parent.limit, block.filter((d) => NGINX_LIMIT_REQ_DIRECTIVES.has(d.name)));
  const redirect = resolveRedirectSettings(parent.redirect, block.filter((d) => NGINX_REDIRECT_DIRECTIVES.has(d.name)));
  const contentTypes = resolveContentTypes(parent.contentTypes, block.filter((d) => NGINX_MIME_DIRECTIVES.has(d.name)));
  const tryFiles = resolveTryFiles(parent.tryFiles, block);
  const errorPages = resolveErrorPages(parent.errorPages, block);
  const addHeaders = resolveAddHeaders(parent.addHeaders, block);
  const access = resolveAccessSettings(parent.access, block.filter((d) => NGINX_ACCESS_DIRECTIVES.has(d.name)));
  const tokens = block.find((d) => d.name === 'server_tokens')?.args[0];
  const showsVersion = tokens === undefined ? parent.showsVersion : tokens !== 'off';
  return gzip === parent.gzip && conditional === parent.conditional && cookies === parent.cookies && auth === parent.auth && limit === parent.limit && redirect === parent.redirect && contentTypes === parent.contentTypes
    && tryFiles === parent.tryFiles && errorPages === parent.errorPages && addHeaders === parent.addHeaders
    && access === parent.access && showsVersion === parent.showsVersion
    ? parent
    : { gzip, conditional, cookies, auth, limit, redirect, contentTypes, tryFiles, errorPages, addHeaders, access, showsVersion };
}

function collectLocation(
  node: NginxDirective, inheritedRoot: string, inherited: InheritedSettings,
): NginxLocation {
  const loc: {
    path: string; root?: string; index?: string[];
    rewrites: readonly NginxRewriteOp[]; autoindex?: boolean;
    addHeaders: readonly NginxAddHeader[];
    access: NginxAccessSettings;
    showsVersion: boolean;
    modifier: NginxLocationModifier;
    alias?: string;
    locations: readonly NginxLocation[];
    proxyPass?: NginxProxyPass;
    proxySetHeaders: (readonly [string, string])[];
    gzip: NginxGzipSettings;
    conditional: NginxConditionalSettings;
    cookies: NginxCookieSettings;
    auth: NginxAuthBasicSettings;
    limit: NginxLimitReqSettings;
    redirect: NginxRedirectSettings;
    contentTypes: NginxContentTypes;
    tryFiles: NginxTryFiles | undefined;
    errorPages: readonly NginxErrorPageRule[];
  } = {
    ...locationRule(node.args), locations: [], proxySetHeaders: [], rewrites: [],
    ...inherited,
  };

  for (const d of node.block ?? []) {
    if (d.name === 'root') loc.root = d.args[0];
    else if (d.name === 'alias') loc.alias = d.args[0];
    else if (d.name === 'index') loc.index = [...d.args];
    else if (d.name === 'autoindex') loc.autoindex = d.args[0] === 'on';
    else if (d.name === 'proxy_pass') loc.proxyPass = parseProxyPass(d.args[0]) ?? undefined;
    else if (d.name === 'proxy_set_header' && d.args.length >= 2) {
      loc.proxySetHeaders.push([d.args[0], d.args.slice(1).join(' ')]);
    }
  }
  if (!loc.root) loc.root = inheritedRoot;
  loc.rewrites = buildRewriteOps(node.block ?? [], parseProxyPass);
  const own = resolveInherited(inherited, node.block ?? []);
  Object.assign(loc, own);
  loc.locations = (node.block ?? []).filter((d) => d.name === 'location').map((d) => collectLocation(d, loc.root!, own));
  return loc as NginxLocation;
}

function accessLogFormatOf(args: readonly string[], logFormats: ReadonlyMap<string, string>): string | null {
  const name = args[1];
  if (name === undefined || /^(buffer|gzip|flush|if)=?/.test(name)) return null;
  return logFormats.get(name) ?? null;
}

function collectServer(node: NginxDirective, httpDefaults: { accessLog: string | null; accessLogFormat: string | null; logFormats: ReadonlyMap<string, string>; errorLog: string | null; errorLogLevel: NginxLogLevel; sslDirectives: readonly NginxSslDirective[]; inherited: InheritedSettings; declaredVariables: ReadonlySet<string> }): NginxServerBlock {
  const listen: NginxListen[] = [];
  let serverNames: string[] = [];
  let root = '/var/www/html';
  let index: string[] = ['index.html'];
  let accessLog = httpDefaults.accessLog;
  let accessLogFormat = httpDefaults.accessLogFormat;
  let errorLog = httpDefaults.errorLog;
  let errorLogLevel = httpDefaults.errorLogLevel;
  const locations: NginxLocation[] = [];
  const serverSslDirectives: NginxSslDirective[] = [];
  const proxySetHeaders: (readonly [string, string])[] = [];

  for (const d of node.block ?? []) {
    if (NGINX_SSL_DIRECTIVES.has(d.name)) serverSslDirectives.push(d);
    else if (d.name === 'listen') {
      const spec = parseListen(d.args);
      if (spec && !listen.some((l) => l.port === spec.port && l.address === spec.address)) listen.push(spec);
    } else if (d.name === 'server_name') serverNames = [...d.args];
    else if (d.name === 'root') root = d.args[0] ?? root;
    else if (d.name === 'index') index = [...d.args];
    else if (d.name === 'access_log') {
      accessLog = d.args[0] === 'off' ? null : (d.args[0] ?? accessLog);
      accessLogFormat = accessLogFormatOf(d.args, httpDefaults.logFormats);
    }
    else if (d.name === 'error_log') { errorLog = d.args[0] ?? errorLog; errorLogLevel = errorLogLevelOf(d.args); }
    else if (d.name === 'proxy_set_header' && d.args.length >= 2) {
      proxySetHeaders.push([d.args[0], d.args.slice(1).join(' ')]);
    }
  }
  const inherited = resolveInherited(httpDefaults.inherited, node.block ?? []);
  for (const d of node.block ?? []) {
    if (d.name === 'location') locations.push(collectLocation(d, root, inherited));
  }

  return {
    listen, serverNames, root, index, locations, accessLog, accessLogFormat, errorLog, errorLogLevel,
    ssl: resolveSslSettings(httpDefaults.sslDirectives, serverSslDirectives),
    sslFile: node.file, sslLine: node.line, proxySetHeaders, ...inherited,
    rewrites: buildRewriteOps(node.block ?? [], parseProxyPass),
    declaredVariables: httpDefaults.declaredVariables,
  };
}

export function extractServers(tree: readonly NginxDirective[]): NginxServerBlock[] {
  const out: NginxServerBlock[] = [];
  const defaults = {
    accessLog: null as string | null, accessLogFormat: null as string | null, logFormats: new Map<string, string>(),
    errorLog: null as string | null,
    sslDirectives: [] as NginxSslDirective[],
    errorLogLevel: 'error' as NginxLogLevel,
    inherited: DEFAULT_INHERITED,
    declaredVariables: declaredUserVariables(tree),
  };

  const walk = (nodes: readonly NginxDirective[], inHttp: boolean): void => {
    for (const node of nodes) {
      if (node.name === 'access_log' && !inHttp) defaults.accessLog = node.args[0] === 'off' ? null : node.args[0];
      if (node.name === 'error_log' && !inHttp) { defaults.errorLog = node.args[0]; defaults.errorLogLevel = errorLogLevelOf(node.args); }
      if (node.name === 'http') {
        defaults.inherited = resolveInherited(DEFAULT_INHERITED, node.block ?? []);
        for (const d of node.block ?? []) {
          if (d.name === 'log_format' && d.args[0] !== undefined) {
            const text = d.args.slice(1).filter((word) => !word.startsWith('escape=')).join('');
            (defaults.logFormats as Map<string, string>).set(d.args[0], text);
          }
          if (d.name === 'access_log') {
            defaults.accessLog = d.args[0] === 'off' ? null : d.args[0];
            defaults.accessLogFormat = accessLogFormatOf(d.args, defaults.logFormats);
          }
          if (d.name === 'error_log') { defaults.errorLog = d.args[0]; defaults.errorLogLevel = errorLogLevelOf(d.args); }
          if (NGINX_SSL_DIRECTIVES.has(d.name)) defaults.sslDirectives.push(d);
        }
        walk(node.block ?? [], true);
      } else if (node.name === 'server') {
        out.push(collectServer(node, defaults));
      }
    }
  };

  walk(tree, false);
  return out;
}

export { extractLimitZones };
export type { LimitReqZone };
