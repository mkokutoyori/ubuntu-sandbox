import { IPAddress, IP_PROTO_AH, IP_PROTO_ESP, SubnetMask } from '../../../core/types';
import { parseUnsigned } from '../xfrm/XfrmArguments';

const PROTOCOL_NUMBERS: Readonly<Record<string, number>> = Object.freeze({ ah: IP_PROTO_AH, esp: IP_PROTO_ESP, ipcomp: 108 });
const DEFAULT_PROTOCOL_NAMES: ReadonlyMap<number, string> = new Map(Object.entries(PROTOCOL_NUMBERS).map(([name, number]) => [number, name]));
const ELEMENT_OPTIONS = ['--reqid', '--spi', '--proto', '--mode', '--tunnel-dst', '--tunnel-src'] as const;

export interface PolicyElement {
  readonly reqid: number;
  readonly spi: number;
  readonly mode: 'transport' | 'tunnel';
  readonly source: IPAddress;
  readonly destination: IPAddress;
}

export interface PolicyPath {
  readonly inbound: readonly PolicyElement[];
  readonly outbound: readonly PolicyElement[];
}

type Options = ReadonlyMap<string, string>;

const protocolNumber = (text: string): number | null => PROTOCOL_NUMBERS[text] ?? parseUnsigned(text);

function hostMask(text: string): { readonly address: IPAddress; readonly mask: SubnetMask } | null {
  const [host, bits] = text.split('/');
  const address = IPAddress.tryParse(host);
  if (address === null) return null;
  try {
    const mask = bits === undefined ? SubnetMask.fromCIDR(32) : /^\d+$/.test(bits) ? SubnetMask.fromCIDR(Number(bits)) : new SubnetMask(bits);
    return { address: address.networkAddress(mask), mask };
  } catch {
    return null;
  }
}

export function policyMatchProblem(options: Options, negated: ReadonlySet<string>): string | null {
  const direction = options.get('--dir');
  if (direction !== undefined && direction !== 'in' && direction !== 'out') return `policy_match: invalid dir "${direction}"`;
  const policy = options.get('--pol');
  if (policy !== undefined && policy !== 'none' && policy !== 'ipsec') return `policy match: invalid policy "${policy}"`;
  const mode = options.get('--mode');
  if (mode !== undefined && mode !== 'tunnel' && mode !== 'transport') return `policy match: invalid mode "${mode}"`;
  const protocol = options.get('--proto');
  if (protocol !== undefined && !DEFAULT_PROTOCOL_NAMES.has(protocolNumber(protocol) ?? -1)) return 'policy match: protocol must be ah/esp/ipcomp';
  for (const name of ['--reqid', '--spi']) {
    const value = options.get(name);
    if (value !== undefined && parseUnsigned(value) === null) return `policy: Bad value for "${name}" option: "${value}"`;
  }
  for (const name of ['--tunnel-src', '--tunnel-dst']) {
    const value = options.get(name);
    if (value !== undefined && hostMask(value) === null) return `host/network \`${value.split('/')[0]}' not found`;
  }
  if (direction === undefined) return 'policy match: neither --dir in nor --dir out specified';
  const described = ELEMENT_OPTIONS.some(name => options.has(name));
  if (policy === 'none') {
    return options.has('--strict') ? 'policy match: policy none but --strict given' : null;
  }
  if (options.has('--strict') && !described) {
    return 'policy match: empty policy element 0. --strict is in effect, but at least one of '
      + 'reqid, spi, tunnel-src, tunnel-dst, proto or mode is required.';
  }
  const tunnels = options.has('--tunnel-src') || options.has('--tunnel-dst');
  const excludesTunnel = mode !== undefined && (mode === 'tunnel') === negated.has('--mode');
  return tunnels && excludesTunnel ? 'policy match: --tunnel-src/--tunnel-dst is only valid in tunnel mode' : null;
}

function elementMatches(element: PolicyElement, options: Options, negated: ReadonlySet<string>): boolean {
  const holds = (name: string, test: (value: string) => boolean): boolean => {
    const value = options.get(name);
    return value === undefined || test(value) !== negated.has(name);
  };
  const within = (address: IPAddress) => (value: string): boolean => {
    const wanted = hostMask(value);
    return wanted !== null && address.networkAddress(wanted.mask).equals(wanted.address);
  };
  return holds('--tunnel-src', within(element.source)) && holds('--tunnel-dst', within(element.destination))
    && holds('--proto', value => protocolNumber(value) === IP_PROTO_ESP)
    && holds('--mode', value => value === element.mode)
    && holds('--spi', value => parseUnsigned(value) === element.spi)
    && holds('--reqid', value => parseUnsigned(value) === element.reqid);
}

export function policyMatches(path: PolicyPath | undefined, options: Options, negated: ReadonlySet<string>): boolean {
  const elements = (options.get('--dir') === 'in' ? path?.inbound : path?.outbound) ?? [];
  if (options.get('--pol') === 'none') return elements.length === 0;
  if (elements.length === 0) return false;
  if (options.has('--strict') && elements.length !== 1) return false;
  return elements.some(element => elementMatches(element, options, negated));
}

export function policyMatchText(options: Options, negated: ReadonlySet<string>, form: 'list' | 'save', numeric: boolean): string {
  const prefix = form === 'save' ? '--' : '';
  const parts = [`${prefix}dir ${options.get('--dir')}`, `${prefix}pol ${options.get('--pol') === 'none' ? 'none' : 'ipsec'}`];
  if (options.has('--strict')) parts.push(`${prefix}strict`);
  for (const name of ELEMENT_OPTIONS) {
    const value = options.get(name);
    if (value === undefined) continue;
    const shown = ((): string => {
      if (name === '--reqid') return String(parseUnsigned(value));
      if (name === '--spi') return `0x${(parseUnsigned(value) ?? 0).toString(16)}`;
      if (name === '--proto') {
        const number = protocolNumber(value) ?? 0;
        return numeric ? String(number) : DEFAULT_PROTOCOL_NAMES.get(number) ?? String(number);
      }
      if (name === '--mode') return value;
      const wanted = hostMask(value);
      return wanted === null ? value : `${wanted.address}${wanted.mask.toCIDR() === 32 ? '' : `/${wanted.mask.toCIDR()}`}`;
    })();
    parts.push(`${negated.has(name) ? '! ' : ''}${prefix}${name.slice(2)} ${shown}`);
  }
  return `${form === 'list' ? 'policy match ' : ''}${parts.join(' ')}`;
}
