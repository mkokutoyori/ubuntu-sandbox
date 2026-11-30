import type { TcpStack, TcpSocket } from '../../../tcp/TcpStack';
import { TcpInterceptor } from './TcpInterceptor';
import type { UtmVerdict } from './ContentInspector';
import { replacementPageFor, renderReplacementPage } from './ReplacementMessages';

export interface ClearHttpProfile {
  readonly name: string;
  readonly ports: readonly number[];
  readonly inspect: (direction: 'request' | 'response', payload: string) => UtmVerdict | undefined;
}

export interface ClearHttpDeps {
  readonly tcp: () => TcpStack;
  readonly claimPort?: (port: number) => void;
  readonly releasePort?: (port: number) => void;
  readonly onUtmBlocked?: (verdict: UtmVerdict) => void;
}

export class ClearHttpProxy extends TcpInterceptor<ClearHttpProfile> {
  constructor(private readonly deps: ClearHttpDeps) {
    super(deps, 'wad');
  }

  protected accept(clientSocket: TcpSocket, profile: ClearHttpProfile): void {
    const upstream = this.deps.tcp().connect(clientSocket.localIp, clientSocket.localPort);
    if (!upstream || upstream.state !== 'established') { clientSocket.close(); return; }
    clientSocket.onClose(() => { upstream.close(); });

    clientSocket.onData((chunk) => {
      const request = String(chunk);
      const requestVerdict = profile.inspect('request', request);
      if (requestVerdict?.blocked) { this.refuse(clientSocket, upstream, requestVerdict); return; }

      let answer: string | null = null;
      const stop = upstream.onData((reply) => { answer = String(reply); });
      upstream.write(requestVerdict?.rewrittenRequest ?? request);
      stop();
      if (answer === null) return;

      const responseVerdict = profile.inspect('response', answer);
      if (responseVerdict?.blocked) { this.refuse(clientSocket, upstream, responseVerdict); return; }
      clientSocket.write(answer);
    });
  }

  private refuse(clientSocket: TcpSocket, upstream: TcpSocket, verdict: UtmVerdict): void {
    clientSocket.write(renderReplacementPage(replacementPageFor(verdict)));
    this.deps.onUtmBlocked?.(verdict);
    upstream.close();
    clientSocket.close();
  }
}
