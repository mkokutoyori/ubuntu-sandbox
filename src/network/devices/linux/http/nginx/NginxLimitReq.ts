import { unknownNginxVariable } from './NginxVariables';

export interface NginxLimitDirective {
  readonly name: string;
  readonly args: readonly string[];
  readonly block?: readonly NginxLimitDirective[];
}

export interface LimitReqZone {
  readonly name: string;
  readonly key: string;
  readonly rate: number;
}

export interface LimitReqLimit {
  readonly zone: string;
  readonly burst: number;
  readonly delay: number;
}

export type LimitReqLogLevel = 'info' | 'notice' | 'warn' | 'error';

export interface NginxLimitReqSettings {
  readonly limits: readonly LimitReqLimit[] | null;
  readonly logLevel: LimitReqLogLevel | null;
  readonly status: number | null;
  readonly dryRun: boolean | null;
}

export const NGINX_LIMIT_REQ_DIRECTIVES: ReadonlySet<string> = new Set([
  'limit_req_zone', 'limit_req', 'limit_req_status', 'limit_req_log_level', 'limit_req_dry_run',
]);

export const DEFAULT_LIMIT_REQ_SETTINGS: NginxLimitReqSettings = Object.freeze({ limits: null, logLevel: null, status: null, dryRun: null });

const PAGE_SIZE = 4096;
const MAX_INT = 9223372036854775807n;
const LOG_LEVELS: readonly LimitReqLogLevel[] = ['info', 'notice', 'warn', 'error'];

function parseSize(text: string): number | null {
  const match = /^(\d+)([kKmM]?)$/.exec(text);
  if (match === null) return null;
  const unit = match[2].toLowerCase();
  return Number(match[1]) * (unit === 'k' ? 1024 : unit === 'm' ? 1024 * 1024 : 1);
}

function atoi(text: string): number {
  return /^\d+$/.test(text) ? Number(text) : -1;
}

export function parseLimitReqZone(args: readonly string[]): LimitReqZone | string {
  const [key, ...parameters] = args;
  let name = '';
  let rate = 1;
  let scale = 1;
  for (const parameter of parameters) {
    if (parameter.startsWith('zone=')) {
      const colon = parameter.indexOf(':', 5);
      if (colon < 0) return `invalid zone size "${parameter}"`;
      const size = parseSize(parameter.slice(colon + 1));
      if (size === null) return `invalid zone size "${parameter}"`;
      if (size < 8 * PAGE_SIZE) return `zone "${parameter}" is too small`;
      name = parameter.slice(5, colon);
    } else if (parameter.startsWith('rate=')) {
      let body = parameter.slice(5);
      if (body.endsWith('r/s')) body = body.slice(0, -3);
      else if (body.endsWith('r/m')) {
        body = body.slice(0, -3);
        scale = 60;
      }
      rate = atoi(body);
      if (rate <= 0) return `invalid rate "${parameter}"`;
    } else return `invalid parameter "${parameter}"`;
  }
  if (name === '') return '"limit_req_zone" must have "zone" parameter';
  return { name, key, rate: Math.floor((rate * 1000) / scale) };
}

export function parseLimitReq(args: readonly string[]): LimitReqLimit | string {
  let zone = '';
  let burst = 0;
  let delay = 0;
  for (const parameter of args) {
    if (parameter.startsWith('zone=')) {
      zone = parameter.slice(5);
      if (zone === '') return `invalid zone name "${zone}"`;
    } else if (parameter.startsWith('burst=')) {
      burst = atoi(parameter.slice(6));
      if (burst <= 0) return `invalid burst value "${parameter}"`;
    } else if (parameter.startsWith('delay=')) {
      delay = atoi(parameter.slice(6));
      if (delay <= 0) return `invalid delay value "${parameter}"`;
    } else if (parameter === 'nodelay') delay = Number(MAX_INT / 1000n / 1000n);
    else return `invalid parameter "${parameter}"`;
  }
  if (zone === '') return '"limit_req" must have "zone" parameter';
  return { zone, burst: burst * 1000, delay: delay * 1000 };
}

export function checkLimitReqDirective(
  name: string, args: readonly string[], siblings: readonly NginxLimitDirective[], parent: string | null,
): string | null {
  if (name === 'limit_req_zone') {
    if (parent !== 'http') return `"${name}" directive is not allowed here`;
    if (args.length !== 3) return `invalid number of arguments in "${name}" directive`;
    const unknown = unknownNginxVariable(args[0]);
    if (unknown !== null) return `unknown "${unknown}" variable`;
    const parsed = parseLimitReqZone(args);
    return typeof parsed === 'string' ? parsed : null;
  }
  if (parent === null || !['http', 'server', 'location'].includes(parent)) return `"${name}" directive is not allowed here`;
  if (name === 'limit_req') {
    if (args.length < 1 || args.length > 3) return `invalid number of arguments in "${name}" directive`;
    const parsed = parseLimitReq(args);
    return typeof parsed === 'string' ? parsed : null;
  }
  if (args.length !== 1) return `invalid number of arguments in "${name}" directive`;
  if (siblings.some((d) => d.name === name)) return `"${name}" directive is duplicate`;
  if (name === 'limit_req_status') {
    if (!/^\d+$/.test(args[0])) return `invalid value "${args[0]}"`;
    const code = Number(args[0]);
    return code < 400 || code > 599 ? 'value must be between 400 and 599' : null;
  }
  if (name === 'limit_req_log_level') return LOG_LEVELS.includes(args[0] as LimitReqLogLevel) ? null : `invalid value "${args[0]}"`;
  return args[0] === 'on' || args[0] === 'off' ? null : `invalid value "${args[0]}", it must be "on" or "off"`;
}

export function resolveLimitReqSettings(
  parent: NginxLimitReqSettings, block: readonly NginxLimitDirective[],
): NginxLimitReqSettings {
  const own = block.filter((d) => d.name === 'limit_req').map((d) => parseLimitReq(d.args)).filter((l): l is LimitReqLimit => typeof l !== 'string');
  const status = block.find((d) => d.name === 'limit_req_status');
  const level = block.find((d) => d.name === 'limit_req_log_level');
  const dry = block.find((d) => d.name === 'limit_req_dry_run');
  if (own.length === 0 && !status && !level && !dry) return parent;
  return {
    limits: own.length > 0 ? own : parent.limits,
    logLevel: level ? (level.args[0] as LimitReqLogLevel) : parent.logLevel,
    status: status ? Number(status.args[0]) : parent.status,
    dryRun: dry ? dry.args[0] === 'on' : parent.dryRun,
  };
}

export function extractLimitZones(tree: readonly NginxLimitDirective[]): Map<string, LimitReqZone> {
  const zones = new Map<string, LimitReqZone>();
  const walk = (nodes: readonly NginxLimitDirective[]): void => {
    for (const node of nodes) {
      if (node.name === 'limit_req_zone') {
        const zone = parseLimitReqZone(node.args);
        if (typeof zone !== 'string') zones.set(zone.name, zone);
      }
      if (node.block) walk(node.block);
    }
  };
  walk(tree);
  return zones;
}

export function undefinedLimitZone(tree: readonly NginxLimitDirective[], zones: ReadonlyMap<string, LimitReqZone>): string | null {
  for (const node of tree) {
    if (node.name === 'limit_req') {
      const limit = parseLimitReq(node.args);
      if (typeof limit !== 'string' && !zones.has(limit.zone)) return limit.zone;
    }
    if (node.block) {
      const inner = undefinedLimitZone(node.block, zones);
      if (inner !== null) return inner;
    }
  }
  return null;
}

interface LimitNode {
  excess: number;
  last: number;
}

export type LimitReqState = Map<string, Map<string, LimitNode>>;

export type LimitReqVerdict =
  | { readonly kind: 'pass' }
  | { readonly kind: 'rejected'; readonly excess: number; readonly zone: string }
  | { readonly kind: 'delayed'; readonly excess: number; readonly zone: string; readonly delayMs: number };

function elapsed(now: number, last: number): number {
  const ms = now - last;
  if (ms < -60000) return 1;
  return ms < 0 ? 0 : ms;
}

export function decideLimitReq(
  limits: readonly LimitReqLimit[], zones: ReadonlyMap<string, LimitReqZone>, state: LimitReqState,
  keyOf: (template: string) => string, now: number,
): LimitReqVerdict {
  const pending: Array<{ node: LimitNode; limit: LimitReqLimit; rate: number }> = [];
  let result: 'declined' | 'again' | 'ok' = 'declined';
  let excess = 0;
  let lastLimit: LimitReqLimit | null = null;
  for (let index = 0; index < limits.length; index++) {
    const limit = limits[index];
    const zone = zones.get(limit.zone);
    if (zone === undefined) continue;
    const key = keyOf(zone.key);
    if (key === '') continue;
    const account = index === limits.length - 1;
    let table = state.get(zone.name);
    if (table === undefined) {
      table = new Map();
      state.set(zone.name, table);
    }
    const node = table.get(key);
    lastLimit = limit;
    if (node === undefined) {
      excess = 0;
      const created: LimitNode = { excess: 0, last: account ? now : 0 };
      table.set(key, created);
      if (account) {
        result = 'ok';
        break;
      }
      pending.push({ node: created, limit, rate: zone.rate });
      result = 'again';
      continue;
    }
    const ms = elapsed(now, node.last);
    excess = Math.max(0, node.excess - Math.floor((zone.rate * ms) / 1000) + 1000);
    if (excess > limit.burst) return { kind: 'rejected', excess, zone: zone.name };
    if (account) {
      node.excess = excess;
      if (ms !== 0) node.last = now;
      result = 'ok';
      break;
    }
    pending.push({ node, limit, rate: zone.rate });
    result = 'again';
  }
  if (result === 'declined' || lastLimit === null) return { kind: 'pass' };
  if (result === 'again') excess = 0;
  const deciding = zones.get(lastLimit.zone);
  let maxDelay = excess <= lastLimit.delay || deciding === undefined ? 0 : Math.floor(((excess - lastLimit.delay) * 1000) / deciding.rate);
  let reportedExcess = excess;
  let reportedZone = lastLimit.zone;
  for (const entry of pending.slice().reverse()) {
    const ms = elapsed(now, entry.node.last);
    const next = Math.max(0, entry.node.excess - Math.floor((entry.rate * ms) / 1000) + 1000);
    if (ms !== 0) entry.node.last = now;
    entry.node.excess = next;
    if (next <= entry.limit.delay) continue;
    const delay = Math.floor(((next - entry.limit.delay) * 1000) / entry.rate);
    if (delay > maxDelay) {
      maxDelay = delay;
      reportedExcess = next;
      reportedZone = entry.limit.zone;
    }
  }
  return maxDelay === 0 ? { kind: 'pass' } : { kind: 'delayed', excess: reportedExcess, zone: reportedZone, delayMs: maxDelay };
}
