/**
 * FTP (RFC 959 §3-5) — TCP glue for the control channel server side.
 * Accepts connections on port 21 (or a caller-supplied port, for tests),
 * sends the unprompted `220` banner, then dispatches every subsequent
 * line to a per-connection `FtpServerSession`. Mirrors
 * `Http1ServerSession.ts`'s `TcpStack.listen()` pattern — extended here
 * with an unsolicited-reply channel so `STOR`/`STOU`/`APPE` can push
 * their final `226`/`550` once the data connection actually closes
 * (`FtpServerSession.ts`'s doc comment on `onUnsolicitedReply`).
 */
import type { TcpStack, TcpSocket, TcpListener } from '@/network/tcp/TcpStack';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import { TlsServerSession } from '@/network/tls/TlsServerSession';
import { FtpServerSession, type FtpServerConfig } from './FtpServerSession';
import type { FtpReply } from './types';
import { decodeCommand, encodeReply, reply } from './replies';
import { stepHandshake, encryptText, decryptText } from './ftps';

export const FTP_CONTROL_PORT = 21;

export interface FtpServerBinding {
  readonly address: string;
  readonly dualStack?: boolean;
}

type ControlWireState = 'plaintext' | 'tls-handshake' | 'tls-established';

export class FtpServer {
  private listener: TcpListener | null = null;

  constructor(
    private readonly tcpStack: TcpStack,
    private readonly localIp: string,
    private readonly config: FtpServerConfig,
    private readonly port: number = FTP_CONTROL_PORT,
    private readonly binding: FtpServerBinding = { address: '0.0.0.0' },
  ) {}

  start(identity?: ListenerIdentity, backlog?: number): void {
    this.listener = this.tcpStack.listen(this.port, {
      onAccept: (socket) => this.handleConnection(socket),
      identity,
      backlog,
      dualStack: this.binding.dualStack,
    }, this.binding.address);
  }

  stop(): void {
    if (!this.listener) return;
    this.tcpStack.closeListener(this.port, this.binding.address);
    this.listener = null;
  }

  private handleConnection(socket: TcpSocket): void {
    let wireState: ControlWireState = 'plaintext';
    let tls: TlsServerSession | null = null;
    let clientSeq = 0;
    let serverSeq = 0;
    let pendingText = '';

    const writeReply = (r: FtpReply): void => {
      session.recordReply(r);
      const text = encodeReply(r);
      if (wireState === 'tls-established' && tls) {
        const { wire, nextSeq } = encryptText(tls.serverTraffic(), serverSeq, text);
        serverSeq = nextSeq;
        socket.write(wire);
      } else {
        socket.write(text);
      }
    };

    const session = new FtpServerSession(this.config, this.tcpStack, socket.localIp || this.localIp, writeReply, socket.remoteIp, socket.peerName);
    this.config.eventBus?.publish({
      topic: 'ftp.control.connected', payload: { connectionId: session.connectionId },
    });
    session.recordConnection();
    writeReply(session.greeting());

    const unsubscribe = socket.onData((data) => {
      if (wireState === 'tls-handshake' && tls) {
        const flight = stepHandshake(tls, String(data));
        if (flight) socket.write(flight);
        if (tls.result === 'accept') {
          wireState = 'tls-established';
          session.markControlProtected();
          this.config.eventBus?.publish({
            topic: 'ftps.tls.established',
            payload: { connectionId: session.connectionId, negotiatedCipherSuite: tls.negotiatedCipherSuite },
          });
        } else if (tls.result === 'reject') {
          unsubscribe();
          socket.close();
        }
        return;
      }

      let text: string;
      if (wireState === 'tls-established' && tls) {
        const { text: decrypted, nextSeq } = decryptText(tls.clientTraffic(), clientSeq, String(data));
        clientSeq = nextSeq;
        text = decrypted;
      } else {
        text = String(data);
      }

      const buffered = pendingText + text;
      const lines = buffered.includes('\n') ? buffered.split(/\r?\n/) : [buffered];
      pendingText = buffered.includes('\n') ? lines.pop() ?? '' : '';
      for (const line of lines) {
        const cmd = decodeCommand(line);
        if (!cmd) {
          writeReply(reply(500, 'Syntax error, command unrecognized.'));
          continue;
        }
        for (const r of session.handle(cmd)) writeReply(r);

        if (session.consumeTlsUpgradeSignal() && this.config.ftps) {
          tls = new TlsServerSession(this.config.ftps);
          wireState = 'tls-handshake';
        }

        if (session.result === 'closed') {
          unsubscribe();
          socket.close();
          return;
        }
      }
    });
  }
}
