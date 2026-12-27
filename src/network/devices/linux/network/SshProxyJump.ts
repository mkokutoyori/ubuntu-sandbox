import type { SshSession } from '../../../protocols/ssh/session/SshSession';
import { isOk, type SshError } from '../../../protocols/ssh/Result';
import type { TcpConnector, TcpDialFailure } from '@/network/tcp/types';
import { connectWireSsh, type WireSshClient, type WireSshTarget } from './WireSshConnector';

export const PROXY_CLOSED = 'Connection closed by UNKNOWN port 65535';

const CONNECT_ERRORS: Readonly<Record<string, string>> = {
  CONNECTION_REFUSED: 'Connection refused',
  CONNECTION_TIMEOUT: 'Connection timed out',
  CONNECTION_UNREACHABLE: 'Network is unreachable',
};

export interface JumpHop extends WireSshTarget {
  readonly identityWarnings?: readonly string[];
}

export interface JumpChainRequest {
  readonly client: WireSshClient;
  readonly dial: TcpConnector;
  readonly hops: readonly JumpHop[];
  readonly nextPassword?: () => string;
}

export type JumpChain =
  | {
    readonly kind: 'open'; readonly connector: TcpConnector;
    readonly notices: readonly string[]; readonly refusals: readonly string[]; readonly release: () => void;
  }
  | { readonly kind: 'failed'; readonly output: string; readonly hostKeyAsked: boolean };

function describeFailure(hop: JumpHop, failure: SshError | null, warnings: readonly string[]): string {
  const connectError = failure ? CONNECT_ERRORS[failure.kind] : undefined;
  if (connectError) return `ssh: connect to host ${hop.host} port ${hop.port}: ${connectError}`;
  if (failure?.kind === 'KEX_FAILED') return failure.message;
  if (warnings.length > 0) return warnings.join('\n');
  return `ssh: connect to host ${hop.host} port ${hop.port}: ${failure?.kind ?? 'failed'}`;
}

export function tunnelThrough(session: SshSession, refusals: string[]): TcpConnector {
  return async (host, port) => {
    const opened = await session.openDirectTcpip(host, port);
    if (isOk(opened)) return opened.value;
    const reason = opened.error.kind === 'CHANNEL_ERROR' ? opened.error.message : opened.error.kind;
    refusals.push(`channel 0: open failed: ${reason}`);
    const refused: TcpDialFailure = { dialFailed: 'refused' };
    return refused;
  };
}

export async function openJumpChain(request: JumpChainRequest): Promise<JumpChain> {
  const sessions: SshSession[] = [];
  const refusals: string[] = [];
  const notices: string[] = [];
  const release = (): void => {
    for (const session of [...sessions].reverse()) session.disconnect();
  };
  let connector = request.dial;
  for (const hop of request.hops) {
    notices.push(...hop.identityWarnings ?? []);
    const reached = await connectWireSsh(
      request.client,
      request.nextPassword === undefined ? hop : { ...hop, passwordPrompt: request.nextPassword },
      connector);
    if (!reached.session) {
      release();
      const cause = refusals.length > 0
        ? [...refusals, 'stdio forwarding failed']
        : [describeFailure(hop, reached.failure, reached.warnings)];
      return { kind: 'failed', output: [...notices, ...cause, PROXY_CLOSED].join('\n'), hostKeyAsked: reached.hostKeyAsked };
    }
    notices.push(...reached.notices);
    sessions.push(reached.session);
    connector = tunnelThrough(reached.session, refusals);
  }
  return { kind: 'open', connector, notices, refusals, release };
}
