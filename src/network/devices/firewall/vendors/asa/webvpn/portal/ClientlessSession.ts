import { CookieJar } from '@/network/http/cookies/CookieJar';
import type { RemoteClient } from '../../vpn/AsaRemoteAccess';

export class ClientlessSession {
  readonly cookies: CookieJar;
  readonly isConnected = false;
  lastActivityMs: number;
  bytesSent = 0;
  bytesReceived = 0;

  constructor(
    readonly index: number, readonly cookie: string, readonly client: RemoteClient, readonly publicAddress: string, readonly agent: string, readonly cipherSuite: string, readonly startedMs: number, now: () => number,
  ) {
    this.lastActivityMs = startedMs;
    this.cookies = new CookieJar(now);
  }

  abandon(): void { this.end(); }

  end(): void { this.cookies.clear(); }
}
