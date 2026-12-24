import { firstSshOption, sshOptionAssignment } from '../SshClientOptions';
import { resolveClientInvocation, type ClientInvocation } from './SshClientInvocation';
import type { SshClientSettings } from './SshClientSettings';

const DEFAULT_SSH_PORT = 22;
const DEEPEST_JUMP_CHAIN = 32;

export interface ProxyHop {
  readonly user: string | null;
  readonly host: string;
  readonly port?: number;
}

export type ProxyJumpRoute =
  | { readonly kind: 'through'; readonly hops: readonly SshClientSettings[] }
  | { readonly kind: 'loop'; readonly message: string };

const DIRECT: ProxyJumpRoute = { kind: 'through', hops: [] };

export function parseProxyJumpSpec(spec: string): readonly ProxyHop[] {
  return spec
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
    .map((entry) => {
      const authority = entry.replace(/^ssh:\/\//i, '').replace(/\/$/, '');
      const at = authority.lastIndexOf('@');
      const user = at >= 0 ? authority.slice(0, at) : null;
      const endpoint = at >= 0 ? authority.slice(at + 1) : authority;
      const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(endpoint);
      const hostPort = bracketed ? null : /^([^:]+):(\d+)$/.exec(endpoint);
      const host = bracketed?.[1] ?? hostPort?.[1] ?? endpoint;
      const port = bracketed?.[2] ?? hostPort?.[2];
      return port === undefined ? { user, host } : { user, host, port: Number(port) };
    });
}

function requestedJump(settings: SshClientSettings): readonly ProxyHop[] {
  const deciding = settings.optionValues.find((line) => {
    const name = sshOptionAssignment(line)?.name;
    return name === 'proxyjump' || name === 'proxycommand';
  });
  if (deciding === undefined || sshOptionAssignment(deciding)?.name !== 'proxyjump') return [];
  const spec = (firstSshOption(settings.optionValues, 'proxyjump') ?? '').replace(/#.*$/, '').trim();
  return spec.toLowerCase() === 'none' ? [] : parseProxyJumpSpec(spec);
}

function hopText(hop: ProxyHop): string {
  const host = hop.host.includes(':') ? `[${hop.host}]` : hop.host;
  return `${hop.user === null ? '' : `${hop.user}@`}${host}${hop.port === undefined ? '' : `:${hop.port}`}`;
}

function configFileFlags(flags: readonly string[]): string[] {
  const at = flags.indexOf('-F');
  return at < 0 || flags[at + 1] === undefined ? [] : ['-F', flags[at + 1]];
}

function loopsOnItself(settings: SshClientSettings, last: ProxyHop): boolean {
  return last.host === settings.hostName
    && (last.port ?? DEFAULT_SSH_PORT) === settings.port
    && (last.user ?? settings.user) === settings.user;
}

export function proxyJumpRoute(
  invocation: ClientInvocation, settings: SshClientSettings = resolveClientInvocation(invocation), depth = 0,
): ProxyJumpRoute {
  const chain = requestedJump(settings);
  const last = chain[chain.length - 1];
  if (last === undefined) return DIRECT;
  if (depth >= DEEPEST_JUMP_CHAIN || loopsOnItself(settings, last)) {
    return { kind: 'loop', message: `jumphost loop via ${last.host}` };
  }
  const hop: ClientInvocation = {
    ...invocation,
    target: last.host,
    flags: [
      ...(last.user === null ? [] : ['-l', last.user]),
      ...(last.port === undefined ? [] : ['-p', String(last.port)]),
      ...(chain.length === 1 ? [] : ['-J', chain.slice(0, -1).map(hopText).join(',')]),
      ...configFileFlags(invocation.flags),
    ],
  };
  const hopSettings = resolveClientInvocation(hop);
  const before = proxyJumpRoute(hop, hopSettings, depth + 1);
  return before.kind === 'loop' ? before : { kind: 'through', hops: [...before.hops, hopSettings] };
}
