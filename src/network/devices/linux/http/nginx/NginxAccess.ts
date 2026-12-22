import { IPAddress, IPv6Address, SubnetMask } from '@/network/core/types';

interface AccessDirective { readonly name: string; readonly args: readonly string[] }

type AccessTarget =
  | { readonly kind: 'all' }
  | { readonly kind: 'unix' }
  | { readonly kind: 'ipv4'; readonly network: IPAddress; readonly mask: SubnetMask }
  | { readonly kind: 'ipv6'; readonly network: IPv6Address; readonly prefix: number };

interface AccessRule { readonly allow: boolean; readonly target: AccessTarget }

export interface NginxAccessSettings {
  readonly rules: readonly AccessRule[];
  readonly satisfy: 'all' | 'any';
}

export const DEFAULT_ACCESS_SETTINGS: NginxAccessSettings = Object.freeze({ rules: Object.freeze([]), satisfy: 'all' });

export const NGINX_ACCESS_DIRECTIVES: ReadonlySet<string> = new Set(['allow', 'deny', 'satisfy']);

const ALLOWED_PARENTS: readonly string[] = ['http', 'server', 'location'];

function targetOf(text: string): AccessTarget | null {
  if (text === 'all') return { kind: 'all' };
  if (text === 'unix:') return { kind: 'unix' };
  const [address, length, extra] = text.split('/');
  if (extra !== undefined || (length !== undefined && !/^\d{1,3}$/.test(length))) return null;
  const v4 = IPAddress.tryParse(address);
  if (v4 !== null) {
    const bits = length === undefined ? 32 : Number(length);
    return bits > 32 ? null : { kind: 'ipv4', network: v4, mask: SubnetMask.fromCIDR(bits) };
  }
  const v6 = IPv6Address.tryParse(address);
  const prefix = length === undefined ? 128 : Number(length);
  return v6 === null || prefix > 128 ? null : { kind: 'ipv6', network: v6, prefix };
}

export function checkAccessDirective(name: string, args: readonly string[], repeated: boolean, parent: string | null): string | null {
  if (parent === null || !ALLOWED_PARENTS.includes(parent)) return `"${name}" directive is not allowed here`;
  if (args.length !== 1) return `invalid number of arguments in "${name}" directive`;
  if (name === 'satisfy') {
    if (repeated) return '"satisfy" directive is duplicate';
    return args[0] === 'all' || args[0] === 'any' ? null : `invalid value "${args[0]}"`;
  }
  return targetOf(args[0]) === null ? `invalid parameter "${args[0]}"` : null;
}

export function resolveAccessSettings(parent: NginxAccessSettings, block: readonly AccessDirective[]): NginxAccessSettings {
  const own = block.flatMap(({ name, args }) => {
    const target = name === 'satisfy' ? null : targetOf(args[0]);
    return target === null ? [] : [{ allow: name === 'allow', target }];
  });
  const satisfy = block.find(({ name }) => name === 'satisfy')?.args[0] as NginxAccessSettings['satisfy'] | undefined;
  if (own.length === 0 && satisfy === undefined) return parent;
  return { rules: own.length === 0 ? parent.rules : own, satisfy: satisfy ?? parent.satisfy };
}

function concerns(target: AccessTarget, client: string): boolean {
  if (target.kind === 'all') return true;
  if (target.kind === 'ipv4') return IPAddress.tryParse(client)?.isInSameSubnet(target.network, target.mask) ?? false;
  if (target.kind === 'ipv6') return IPv6Address.tryParse(client)?.isInSameSubnet(target.network, target.prefix) ?? false;
  return false;
}

export function accessDecision(settings: NginxAccessSettings, client: string): 'allowed' | 'denied' | 'undecided' {
  const rule = settings.rules.find(({ target }) => concerns(target, client));
  return rule === undefined ? 'undecided' : rule.allow ? 'allowed' : 'denied';
}
