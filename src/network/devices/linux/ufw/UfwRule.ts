import { UfwError } from './UfwErrors';
import { isAddressText, isInNetwork, normalizeAddress } from './UfwAddresses';
import { IPV4_ONLY_PROTOCOLS, PORTLESS_PROTOCOLS, UFW_PROTOCOLS, type ServicePortLookup } from './UfwServices';

export type UfwDirection = 'in' | 'out';
export type RuleSide = 'dst' | 'src';

const ANYWHERE = '0.0.0.0/0';
const ANYWHERE6 = '::/0';
const MAX_MULTIPORT_SEPARATORS = 14;
const MAX_PORT = 65535;
const MAX_INTERFACE_NAME = 15;

const count = (text: string, letter: string): number => text.split(letter).length - 1;
export const isAnywhere = (address: string): boolean => address === ANYWHERE || address === ANYWHERE6;

type SortKey = ReadonlyArray<number | string>;
const sortKeyOf = (text: string): SortKey => text.split(/([0-9]+)/).map((part) => (/^\d+$/.test(part) ? Number(part) : part.toLowerCase()));

function compareKeys(a: SortKey, b: SortKey): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

const sortedPorts = (ports: string): string => ports.split(',')
  .map((port) => ({ port, key: sortKeyOf(port) }))
  .sort((a, b) => compareKeys(a.key, b.key))
  .map(({ port }) => port)
  .join(',');

export interface UfwRuleOptions {
  readonly port?: string;
  readonly destination?: string;
  readonly sourcePort?: string;
  readonly source?: string;
  readonly direction?: string;
  readonly forward?: boolean;
  readonly comment?: string;
}

export const RULE_MATCH = { exact: 0, none: 1, otherAction: -1, otherComment: -2 } as const;
export type RuleMatch = (typeof RULE_MATCH)[keyof typeof RULE_MATCH];

export class UfwRule {
  remove = false;
  updated = false;
  v6 = false;
  dst = '';
  src = '';
  dport = '';
  sport = '';
  protocol = '';
  multi = false;
  dapp = '';
  sapp = '';
  action = '';
  position = 0;
  logtype = '';
  interfaceIn = '';
  interfaceOut = '';
  direction: UfwDirection = 'in';
  forward = false;
  comment = '';

  constructor(action: string, protocol: string, private readonly services: ServicePortLookup, options: UfwRuleOptions = {}) {
    this.forward = options.forward ?? false;
    this.setAction(action);
    this.setProtocol(protocol);
    this.setPort(options.port ?? 'any');
    this.setPort(options.sourcePort ?? 'any', 'src');
    this.setSource(options.source ?? ANYWHERE);
    this.setDestination(options.destination ?? ANYWHERE);
    this.setDirection(options.direction ?? 'in');
    this.comment = options.comment ?? '';
  }

  copy(): UfwRule {
    return Object.assign(new UfwRule(this.action, this.protocol, this.services), this);
  }

  get isApplicationRule(): boolean { return this.dapp !== '' || this.sapp !== ''; }

  setAction(action: string): void {
    const [name, logtype = ''] = action.toLowerCase().split('_');
    this.action = ['allow', 'reject', 'limit'].includes(name) ? name : 'deny';
    this.setLogtype(logtype);
  }

  setLogtype(logtype: string): void {
    if (logtype !== '' && !['log', 'log-all'].includes(logtype.toLowerCase())) throw new UfwError(`Invalid log type '${logtype}'`);
    this.logtype = logtype.toLowerCase();
  }

  setProtocol(protocol: string): void {
    if (protocol !== 'any' && !UFW_PROTOCOLS.includes(protocol)) throw new UfwError(`Unsupported protocol '${protocol}'`);
    this.protocol = protocol;
  }

  setPort(port: string, side: RuleSide = 'dst'): void {
    const isProfile = side === 'dst' ? this.dapp !== '' : this.sapp !== '';
    const chosen = port === 'any' || isProfile ? port : this.portsOf(port);
    if (side === 'src') this.sport = chosen;
    else this.dport = chosen;
  }

  private portsOf(given: string): string {
    const refuse = (): never => { throw new UfwError(`Bad port '${given}'`); };
    if (/^[,:]/.test(given) || count(given, ',') + count(given, ':') > MAX_MULTIPORT_SEPARATORS) refuse();
    const ports = given.split(',');
    if (ports.length > 1) this.multi = true;
    return ports.map((port) => {
      const range = /^(\d+):(\d+)$/.exec(port);
      if (range !== null) {
        this.multi = true;
        const [low, high] = [Number(range[1]), Number(range[2])];
        if (low < 1 || high < 1 || low > MAX_PORT || high > MAX_PORT || low >= high) refuse();
        return port;
      }
      if (/^\d+$/.test(port)) {
        if (Number(port) < 1 || Number(port) > MAX_PORT) refuse();
        return port;
      }
      const named = /^\w[\w-]+/.test(port) ? this.services(port) : null;
      return named === null ? refuse() : String(named);
    }).join(',');
  }

  setV6(v6: boolean): void {
    this.v6 = v6;
    this.fixAnywhere();
  }

  private fixAnywhere(): void {
    const [anywhere, other] = this.v6 ? [ANYWHERE6, ANYWHERE] : [ANYWHERE, ANYWHERE6];
    if (this.dst === 'any' || this.dst === other) this.dst = anywhere;
    if (this.src === 'any' || this.src === other) this.src = anywhere;
  }

  setSource(address: string): void {
    const lowered = address.toLowerCase();
    if (lowered !== 'any' && !isAddressText(lowered)) throw new UfwError('Bad source address');
    this.src = lowered;
    this.fixAnywhere();
  }

  setDestination(address: string): void {
    const lowered = address.toLowerCase();
    if (lowered !== 'any' && !isAddressText(lowered)) throw new UfwError('Bad destination address');
    this.dst = lowered;
    this.fixAnywhere();
  }

  setInterface(direction: UfwDirection, name: string): void {
    const refuse = (reason: string): never => { throw new UfwError(`Bad interface name${reason}`); };
    if (name.includes('!')) refuse(": reserved character: '!'");
    if (name.includes(':')) refuse(": can't use interface aliases");
    if (name === '.' || name === '..') refuse(": can't use '.' or '..'");
    if (name === '') refuse(': interface name is empty');
    if (name.length > MAX_INTERFACE_NAME) refuse(': interface name too long');
    if (!/^[a-zA-Z0-9_\-.+,=%@]+$/.test(name)) refuse('');
    if (direction === 'in') this.interfaceIn = name;
    else this.interfaceOut = name;
  }

  setPosition(position: string | number): void {
    const text = String(position);
    if (text !== '-1' && !/^[0-9]+/.test(text)) throw new UfwError(`Insert position '${text}' is not a valid position`);
    this.position = Number(text);
  }

  setDirection(direction: string): void {
    if (direction !== 'in' && direction !== 'out') throw new UfwError(`Unsupported direction '${direction}'`);
    this.direction = direction;
  }

  decodedComment(): string {
    const bytes = Uint8Array.from(this.comment.match(/../g) ?? [], (pair) => parseInt(pair, 16));
    return new TextDecoder().decode(bytes);
  }

  normalize(): void {
    const side = (address: string, label: string): string => {
      try {
        const normalized = normalizeAddress(address, this.v6);
        if (normalized.changed) this.updated = true;
        return normalized.address;
      } catch {
        throw new UfwError(`Could not normalize ${label} address`);
      }
    };
    if (this.src !== '') this.src = side(this.src, 'source');
    if (this.dst !== '') this.dst = side(this.dst, 'destination');
    if (this.dport !== '') this.dport = sortedPorts(this.dport);
    if (this.sport !== '') this.sport = sortedPorts(this.sport);
  }

  match(other: UfwRule): RuleMatch {
    const compared: ReadonlyArray<keyof UfwRule> = [
      'dport', 'sport', 'protocol', 'src', 'dst', 'v6', 'dapp', 'sapp', 'interfaceIn', 'interfaceOut', 'direction', 'forward',
    ];
    if (compared.some((field) => this[field] !== other[field])) return RULE_MATCH.none;
    if (this.action !== other.action || this.logtype !== other.logtype) return RULE_MATCH.otherAction;
    return this.comment === other.comment ? RULE_MATCH.exact : RULE_MATCH.otherComment;
  }

  isCoveredBy(other: UfwRule, addressOf: (interfaceName: string, v6: boolean) => string | null): boolean {
    if (this.match(other) === RULE_MATCH.exact) return true;
    if (other.direction !== 'in' || other.forward !== this.forward) return false;
    if (this.protocol !== other.protocol && other.protocol !== 'any') return false;
    if (other.dport !== 'any' && !isPortWithin(this.dport, other.dport)) return false;
    if (other.interfaceIn === '') {
      const anywhereOnBoth = this.interfaceIn === '' && isAnywhere(this.dst);
      if (!anywhereOnBoth && this.dst !== other.dst) {
        if (!other.dst.includes('/')) return false;
        if (this.v6 === other.v6 && !isInNetwork(this.dst, other.dst, this.v6)) return false;
      }
    } else {
      if (this.interfaceIn !== '' && this.interfaceIn !== other.interfaceIn) return false;
      const address = addressOf(other.interfaceIn, this.v6);
      if (address === null) return false;
      if (other.dst !== address) {
        if (!other.dst.includes('/')) return false;
        if (this.v6 === other.v6 && !isInNetwork(address, other.dst, this.v6)) return false;
      }
    }
    return this.v6 === other.v6;
  }

  applicationTuple(): string {
    if (!this.isApplicationRule) return '';
    const fields = this.dapp === '' ? [this.dport, this.dst, this.sapp, this.src]
      : [this.dapp, this.dst, this.sapp === '' ? this.sport : this.sapp, this.src];
    if (this.interfaceIn === '' && this.interfaceOut === '') fields.push(this.direction);
    if (this.interfaceIn !== '') fields.push(`in_${this.interfaceIn}`);
    if (this.interfaceOut !== '') fields.push(`out_${this.interfaceOut}`);
    return fields.join(' ');
  }

  verify(ipType: string): void {
    if (this.protocol !== 'any' && this.isApplicationRule) {
      throw new UfwError(`Improper rule syntax ('${this.protocol}' specified with app rule)`);
    }
    if (IPV4_ONLY_PROTOCOLS.includes(this.protocol) && ipType === 'v6') {
      throw new UfwError(`Invalid IPv6 address with protocol '${this.protocol}'`);
    }
    if (PORTLESS_PROTOCOLS.includes(this.protocol) && (this.dport !== 'any' || this.sport !== 'any')) {
      throw new UfwError(`Invalid port with protocol '${this.protocol}'`);
    }
  }

  format(): string {
    const words: string[] = [];
    if (this.interfaceIn !== '') words.push('-i', this.interfaceIn);
    if (this.interfaceOut !== '') words.push('-o', this.interfaceOut);
    words.push('-p', this.protocol === 'any' ? 'all' : this.protocol);
    if (this.protocol !== 'any' && this.multi) {
      words.push('-m multiport');
      if (this.dport !== 'any') words.push('--dports', this.dport);
      if (this.dport !== 'any' && this.sport !== 'any') words.push('-m multiport');
      if (this.sport !== 'any') words.push('--sports', this.sport);
    }
    if (!isAnywhere(this.dst)) words.push('-d', this.dst);
    if (!this.multi && this.dport !== 'any') words.push('--dport', this.dport);
    if (!isAnywhere(this.src)) words.push('-s', this.src);
    if (!this.multi && this.sport !== 'any') words.push('--sport', this.sport);
    const log = this.logtype === '' ? '' : `_${this.logtype}`;
    const target = { allow: 'ACCEPT', reject: 'REJECT', limit: 'LIMIT' }[this.action] ?? 'DROP';
    words.push('-j', `${target}${log}`);
    if (this.action === 'reject' && this.protocol === 'tcp') words.push('--reject-with tcp-reset');
    if (this.isApplicationRule) {
      const labels = [this.dapp === '' ? '' : `dapp_${escapedProfile(this.dapp)}`, this.sapp === '' ? '' : `sapp_${escapedProfile(this.sapp)}`];
      words.push(`-m comment --comment '${labels.filter((label) => label !== '').join(',')}'`);
    }
    return words.join(' ');
  }
}

export const escapedProfile = (name: string): string => name.replace(/ /g, '%20');

function isPortWithin(tested: string, ports: string): boolean {
  if (/[,:]/.test(tested)) return tested === ports;
  return ports.split(',').some((port) => {
    if (port === tested) return true;
    const [low, high] = port.split(':');
    return high !== undefined && Number(tested) >= Number(low) && Number(tested) <= Number(high);
  });
}
