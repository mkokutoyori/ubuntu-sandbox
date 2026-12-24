import { IPAddress, IPv6Address } from '../../core/types';
import type { Errno } from '../../core/Errno';
import { connectErrno, type TcpWireOutcome } from '../../tcp/types';
import { retransmitSilentSyn } from '../../tcp/SynRetransmission';
import type { TcpOpenAttempt, TcpSocket } from '../../tcp/TcpStack';
import { bytesToFileText, fileTextOfWireString, fileTextToBytes, wireStringOfFileText } from '@/crypto/encoding';
import type {
  ConnectionAttempt, InputWait, NetworkPath, ShellConnection, ShellNetwork, WaitOutcome, WhenInterrupted,
} from '@/bash/runtime/ShellConnection';
import { strerror } from '../../core/Errno';
import { payloadBytes } from '../../layers/transport/L4Checksum';
import type { LinuxCommandExecutor } from './LinuxCommandExecutor';
import type { LinuxNetKernel } from './LinuxNetKernel';
import { getAddrInfo, isHostLookupFailure } from './nss/HostLookup';
import { wireStringOfChunk } from './commands/net/netcat/NetcatSession';

type Address = IPAddress | IPv6Address;
type FailedOpen = Exclude<TcpWireOutcome, 'open'>;

const NO_SUCH_NAME = 'Name or service not known';
const NO_SUCH_SERVICE = 'Servname not supported for ai_socktype';
const NO_FREE_PORT: ConnectionAttempt = { kind: 'refused', errno: 'EADDRNOTAVAIL' };

const literalAddress = (host: string): Address | null => IPAddress.tryParse(host) ?? IPv6Address.tryParse(host);

class ReceivingEnd {
  private readonly pieces: string[] = [];
  private readonly watchers = new Set<() => void>();

  arrived(text: string): void {
    this.pieces.push(text);
    this.changed();
  }

  changed(): void {
    for (const watcher of [...this.watchers]) watcher();
  }

  take(): readonly string[] {
    return this.pieces.splice(0);
  }

  watch(handler: () => void): () => void {
    this.watchers.add(handler);
    return () => { this.watchers.delete(handler); };
  }
}

function overTcp(socket: TcpSocket, name: string, whenClosed: () => void): ShellConnection {
  const incoming = new ReceivingEnd();
  let finished = false;
  const finish = (): void => {
    finished = true;
    incoming.changed();
  };
  socket.onData((chunk) => incoming.arrived(fileTextOfWireString(wireStringOfChunk(chunk))));
  socket.onEnd(finish);
  socket.onClose(finish);
  return {
    protocol: 'tcp',
    name,
    get finished() { return finished; },
    failure: undefined,
    send: (text) => (socket.write(wireStringOfFileText(text)) === 'ok' ? null : 'EPIPE'),
    receive: () => incoming.take(),
    whenChanged: (handler) => incoming.watch(handler),
    close: () => {
      socket.close();
      whenClosed();
    },
  };
}

export class ShellNetworkPort implements ShellNetwork {
  constructor(private readonly executor: LinuxCommandExecutor, private readonly net: LinuxNetKernel) {}

  connect(path: NetworkPath): ConnectionAttempt {
    const port = this.portOf(path);
    if (port === null) return { kind: 'unresolved', name: path.service, reason: NO_SUCH_SERVICE };
    const address = literalAddress(path.host)
      ?? (path.host === '' ? null : this.net.resolveHostnameSync(path.host) ?? this.net.resolveHostname6Sync(path.host));
    if (address === null) return { kind: 'unresolved', name: path.host, reason: NO_SUCH_NAME };
    if (path.protocol === 'udp') return this.connectUdp(address, port);
    if (!this.executor.hasFreeEphemeralPort()) return NO_FREE_PORT;
    return this.answerOf(this.openTcp(address, port, null, true));
  }

  async connectPatiently(path: NetworkPath, whenInterrupted: WhenInterrupted): Promise<ConnectionAttempt | 'interrupted'> {
    const port = this.portOf(path);
    if (port === null) return { kind: 'unresolved', name: path.service, reason: NO_SUCH_SERVICE };
    const found = await this.addressesOf(path.host);
    if ('failure' in found) return { kind: 'unresolved', name: path.host, reason: found.failure };
    let attempt: ConnectionAttempt = { kind: 'unresolved', name: path.host, reason: NO_SUCH_NAME };
    for (const address of found.addresses) {
      if (path.protocol === 'udp') {
        attempt = this.connectUdp(address, port);
      } else if (!this.executor.hasFreeEphemeralPort()) {
        return NO_FREE_PORT;
      } else {
        let interrupted = false;
        const opened = await retransmitSilentSyn<TcpOpenAttempt>(
          (previous, last) => (interrupted ? { outcome: 'timeout', socket: null } : this.openTcp(address, port, previous, last)),
          (candidate) => candidate.outcome === 'timeout',
          async (ms) => { interrupted = (await this.pause(ms, whenInterrupted)) === 'interrupted'; });
        if (interrupted) return 'interrupted';
        attempt = this.answerOf(opened);
      }
      if (attempt.kind === 'open') return attempt;
    }
    return attempt;
  }

  waitForInput(connection: ShellConnection, wait: InputWait): Promise<WaitOutcome> {
    if (wait.satisfied()) return Promise.resolve('satisfied');
    return this.until(wait.limitMs, wait.whenInterrupted, (settle) => connection.whenChanged(() => {
      if (wait.satisfied()) settle('satisfied');
    }));
  }

  private pause(ms: number, whenInterrupted: WhenInterrupted): Promise<WaitOutcome> {
    return this.until(ms, whenInterrupted, () => () => undefined);
  }

  private until(
    limitMs: number | null, whenInterrupted: WhenInterrupted, watch: (settle: (outcome: WaitOutcome) => void) => () => void,
  ): Promise<WaitOutcome> {
    return new Promise((resolve) => {
      const releases: Array<() => void> = [];
      const settle = (outcome: WaitOutcome): void => {
        for (const release of releases.splice(0)) release();
        resolve(outcome);
      };
      releases.push(
        watch(settle),
        whenInterrupted(() => settle('interrupted')),
        this.executor.processMgr.whenKilled(this.executor.currentPid(), () => settle('interrupted')));
      if (limitMs !== null) releases.push(this.executor.scheduleAfter(limitMs, () => settle('expired')));
    });
  }

  private portOf({ service, protocol }: NetworkPath): number | null {
    if (service === '') return 0;
    if (/^\s*[+-]?\d+$/.test(service)) return Number(BigInt.asUintN(16, BigInt(service.trim().replace(/^\+/, ''))));
    return this.executor.resolveServicePort(service, protocol);
  }

  private async addressesOf(host: string): Promise<{ readonly addresses: readonly Address[] } | { readonly failure: string }> {
    const literal = literalAddress(host);
    if (literal !== null) return { addresses: [literal] };
    if (host === '') return { failure: NO_SUCH_NAME };
    const found = await getAddrInfo(this.executor.nss, host, { port: this.net.destinationSelectionPort(), policy: this.net.destinationPolicy() });
    if (isHostLookupFailure(found)) return found;
    return { addresses: found.addresses.flatMap((address) => literalAddress(address) ?? []) };
  }

  private openTcp(address: Address, port: number, previous: TcpOpenAttempt | null, last: boolean): TcpOpenAttempt {
    return this.net.tcpOpen(address, port, {
      owner: { pid: this.executor.currentPid() }, halfOpen: previous?.halfOpen, keepHalfOpen: !last, allowHalfOpen: true,
    });
  }

  private answerOf({ outcome, socket }: TcpOpenAttempt): ConnectionAttempt {
    if (socket !== null) return { kind: 'open', connection: overTcp(socket, this.executor.socketNameOf('tcp', socket.localPort), this.descriptorsChanged()) };
    return { kind: 'refused', errno: connectErrno(outcome as FailedOpen) };
  }

  private descriptorsChanged(): () => void {
    const pid = this.executor.currentPid();
    return () => this.executor.refreshProcDescriptors(pid);
  }

  private connectUdp(address: Address, port: number): ConnectionAttempt {
    const incoming = new ReceivingEnd();
    const descriptorsChanged = this.descriptorsChanged();
    const socket = this.net.udpConnect(address, port, {
      processName: 'bash', pid: this.executor.currentPid(), uid: this.executor.userMgr.currentUid,
      onDatagram: ({ udp }) => incoming.arrived(bytesToFileText(Uint8Array.from(payloadBytes(udp.payload)))),
    });
    if (typeof socket === 'string') return { kind: 'refused', errno: socket };
    const connection: ShellConnection = {
      protocol: 'udp',
      name: this.executor.socketNameOf('udp', socket.localPort),
      get finished() { return socket.peekError() !== null; },
      get failure() {
        const error: Errno | null = socket.peekError();
        return error === null ? undefined : strerror(error);
      },
      send: (text) => socket.send(fileTextToBytes(text)),
      receive: () => incoming.take(),
      whenChanged: (handler) => incoming.watch(handler),
      close: () => {
        socket.close();
        descriptorsChanged();
      },
    };
    return { kind: 'open', connection };
  }
}
