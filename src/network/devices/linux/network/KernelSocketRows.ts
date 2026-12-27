import type { ProtocolSocketState, SocketEntry, SocketTable } from '@/network/core/SocketTable';
import { IPv6Address } from '@/network/core/types';
import type { TcpListener, TcpSocket, TcpStack } from '@/network/tcp/TcpStack';
import type { TcpInfo, TcpListenerQueues, TcpQueues, TcpSocketFacts, TcpTimer } from '@/network/tcp/TcpInfo';
import { kernelComm } from '../LinuxProcessManager';
import { socketStateOfTcp } from '@/network/tcp/TcpSocketStateProjection';

export interface SocketOwner {
  readonly pid: number;
  readonly uid: number;
  readonly name: string;
  readonly fd: number | null;
}

export interface ProcessDirectory {
  get(pid: number): { readonly pid: number; readonly uid: number; readonly comm: string } | undefined;
  firstWithName(comm: string): number | undefined;
  workersOf(pid: number): readonly number[];
  mainOf(pid: number): number | undefined;
  socketDescriptorsOf(pid: number): ReadonlyMap<number, number>;
}

export interface KernelSocketRow {
  readonly entry: SocketEntry;
  readonly state: ProtocolSocketState;
  readonly owner: SocketOwner | null;
  readonly holders: readonly SocketOwner[];
  readonly queues: TcpQueues;
  readonly listener: TcpListenerQueues | null;
  readonly timer: TcpTimer | null;
  readonly info: TcpInfo | null;
  readonly facts: TcpSocketFacts | null;
}

export interface KernelSocketSources {
  readonly table: SocketTable;
  readonly stack: Pick<TcpStack,
    'listSockets' | 'listListeners' | 'infoOf' | 'queuesOf' | 'timerOf' | 'listenerQueuesOf' | 'factsOf'> | null;
  readonly processes: ProcessDirectory;
}

const NO_QUEUES: TcpQueues = { receive: 0, send: 0, unread: 0 };

function connectionKey(localAddress: string, localPort: number, remoteAddress: string, remotePort: number): string {
  return `${localAddress}|${localPort}|${remoteAddress}|${remotePort}`;
}

function listenerKey(localAddress: string, localPort: number): string {
  return `${localAddress}|${localPort}`;
}

type OwnerDirectory = Pick<ProcessDirectory, 'firstWithName' | 'workersOf' | 'mainOf'>;

function servingPid(pid: number | undefined, processes: OwnerDirectory): number | undefined {
  return pid === undefined ? undefined : processes.workersOf(pid).at(-1) ?? pid;
}

export function ownerPidOf(entry: SocketEntry, processes: OwnerDirectory): number | undefined {
  const pid = entry.pid !== undefined && entry.pid !== 0 ? entry.pid
    : entry.processName === undefined ? undefined : processes.firstWithName(entry.processName);
  return entry.state === 'ESTABLISHED' ? servingPid(pid, processes) : pid;
}

export function socketIdsOwnedBy(
  table: SocketTable, stack: TcpStack | null, processes: OwnerDirectory, pid: number,
): number[] {
  const released = new Set((stack?.listSockets() ?? []).filter(isReleased).map(keyOfSocket));
  const main = processes.mainOf(pid);
  return table.getAll().filter((entry) => {
    if (entry.protocol === 'tcp' && released.has(keyOfEntry(entry))) return false;
    const owner = ownerPidOf(entry, processes);
    return owner === pid || (main !== undefined && owner === main && entry.state === 'LISTEN');
  }).map((entry) => entry.id);
}

const isReleased = (socket: TcpSocket): boolean => socket.appClosed || socket.state === 'time-wait';

const keyOfSocket = (socket: TcpSocket): string => connectionKey(socket.localIp, socket.localPort, socket.remoteIp, socket.remotePort);

const keyOfEntry = (entry: SocketEntry): string => connectionKey(entry.localAddress, entry.localPort, entry.remoteAddress, entry.remotePort);

function ownerOf(
  entry: SocketEntry, pid: number | undefined, processes: ProcessDirectory,
  descriptors: (pid: number) => ReadonlyMap<number, number>,
): SocketOwner | null {
  if (pid === undefined) return null;
  const process = processes.get(pid);
  if (process === undefined) return null;
  return {
    pid, uid: entry.uid ?? process.uid, name: kernelComm(entry.processName ?? process.comm),
    fd: descriptors(pid).get(entry.id) ?? null,
  };
}

const mapped = (address: string): string => new IPv6Address(`::ffff:${address}`).toString();

const asTheProcessSeesIt = (row: KernelSocketRow): KernelSocketRow => (row.entry.viaIpv6 !== true ? row
  : { ...row, entry: { ...row.entry, localAddress: mapped(row.entry.localAddress), remoteAddress: mapped(row.entry.remoteAddress) } });

export const wireAddressOf = (address: string): string => IPv6Address.tryParse(address)?.ipv4Mapped()?.toString() ?? address;

export function kernelSocketRows(sources: KernelSocketSources): KernelSocketRow[] {
  const { table, stack, processes } = sources;
  const descriptorTables = new Map<number, ReadonlyMap<number, number>>();
  const descriptors = (pid: number): ReadonlyMap<number, number> => {
    let known = descriptorTables.get(pid);
    if (known === undefined) {
      known = processes.socketDescriptorsOf(pid);
      descriptorTables.set(pid, known);
    }
    return known;
  };
  const connections = new Map<string, TcpSocket>();
  const listeners = new Map<string, TcpListener>();
  if (stack !== null) {
    for (const socket of stack.listSockets()) {
      connections.set(keyOfSocket(socket), socket);
    }
    for (const listener of stack.listListeners()) listeners.set(listenerKey(listener.localIp, listener.localPort), listener);
  }

  const holdersOf = (entry: SocketEntry, pid: number | undefined): Pick<KernelSocketRow, 'owner' | 'holders'> => {
    const owner = ownerOf(entry, pid, processes, descriptors);
    const sharers = pid === undefined || entry.state !== 'LISTEN' ? [] : [...processes.workersOf(pid)].sort((a, b) => b - a)
      .map((worker) => ownerOf(entry, worker, processes, descriptors));
    return { owner, holders: [...sharers, owner].filter((holder) => holder !== null) };
  };
  const rows: KernelSocketRow[] = [];
  for (const entry of table.getAll()) {
    if (entry.state === 'BOUND') continue;
    const ownerPid = ownerPidOf(entry, processes);
    if (entry.protocol !== 'tcp' || stack === null) {
      rows.push({
        entry, state: entry.state, ...holdersOf(entry, ownerPid),
        queues: NO_QUEUES, listener: null, timer: null, info: null, facts: null,
      });
      continue;
    }
    if (entry.state === 'LISTEN') {
      const listener = listeners.get(listenerKey(entry.localAddress, entry.localPort));
      rows.push({
        entry, state: 'LISTEN', ...holdersOf(entry, ownerPid),
        queues: NO_QUEUES, listener: listener === undefined ? null : stack.listenerQueuesOf(listener),
        timer: null, info: null, facts: null,
      });
      continue;
    }
    const socket = connections.get(keyOfEntry(entry));
    if (socket === undefined) {
      rows.push({
        entry, state: entry.state, ...holdersOf(entry, ownerPid),
        queues: NO_QUEUES, listener: null, timer: null, info: null, facts: null,
      });
      continue;
    }
    const fullSocket = !socket.isRequestSock && socket.state !== 'time-wait';
    rows.push({
      entry,
      state: socketStateOfTcp(socket.state) ?? entry.state,
      ...(isReleased(socket) ? { owner: null, holders: [] } : holdersOf(entry, ownerPid ?? servingPid(socket.ownerPid ?? socket.pendingListener?.identity.pid, processes))),
      queues: stack.queuesOf(socket), listener: null, timer: stack.timerOf(socket),
      info: fullSocket ? stack.infoOf(socket) : null,
      facts: fullSocket ? stack.factsOf(socket) : null,
    });
  }
  return [
    ...rows.filter((row) => row.state === 'LISTEN'),
    ...rows.filter((row) => row.state !== 'LISTEN'),
  ].map(asTheProcessSeesIt);
}
