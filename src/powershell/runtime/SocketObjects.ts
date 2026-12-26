import type { INetworkProvider, SocketConnection } from '../providers/PSProviders';
import { withMethods } from './objectMethods';
import type { PSValue } from './PSEnvironment';
import { psValueToString } from './PSExpansion';
import { PSRuntimeError } from './PSRuntimeError';

const METHOD_INVOCATION = 'System.Management.Automation.MethodInvocationException';
const NOT_CONNECTED = 'The operation is not allowed on non-connected sockets.';
const BROKEN_PIPE = 'Unable to write data to the transport connection: An established connection was aborted by the software in your host machine.';
const WINDOWS_NEW_LINE = '\r\n';

type SocketObject = Record<string, PSValue>;

const connections = new WeakMap<SocketObject, { current: SocketConnection | null }>();

export function calling(method: string, argumentCount: number, reason: string): PSRuntimeError {
  const failure = new PSRuntimeError(`Exception calling "${method}" with "${argumentCount}" argument(s): "${reason}"`, METHOD_INVOCATION);
  failure.thrownFromThrowStatement = true;
  return failure;
}

const bytesOf = (value: PSValue): number[] => (Array.isArray(value) ? value : [value]).map(byte => Number(byte) & 0xff);

function typed(typeName: string, properties: SocketObject, methods: Parameters<typeof withMethods>[1]): SocketObject {
  Object.defineProperty(properties, '__type__', { value: typeName, enumerable: false });
  return withMethods(properties, methods);
}

function dial(network: INetworkProvider | null | undefined, transport: 'tcp' | 'udp', host: PSValue, port: PSValue): SocketConnection {
  const server = psValueToString(host);
  const opened = network?.openSocketConnection?.(server, Number(port), transport) ?? { ok: false as const, error: NOT_CONNECTED };
  if (!opened.ok) throw calling('Connect', 2, (opened as { error: string }).error);
  return opened as SocketConnection;
}

function networkStream(held: { current: SocketConnection | null }): SocketObject {
  const stream = typed('System.Net.Sockets.NetworkStream', { CanWrite: true, CanRead: true }, {
    Write: (buffer: PSValue, offset: PSValue = 0, count?: PSValue) => {
      const bytes = bytesOf(buffer);
      const start = Number(offset);
      const chosen = bytes.slice(start, count === undefined ? undefined : start + Number(count));
      if (held.current === null || !held.current.send(Uint8Array.from(chosen))) throw calling('Write', count === undefined ? 1 : 3, BROKEN_PIPE);
      return null;
    },
    Flush: () => null,
    Close: () => { held.current?.close(); held.current = null; return null; },
    Dispose: () => { held.current?.close(); held.current = null; return null; },
  });
  connections.set(stream, held);
  return stream;
}

export function newTcpClient(network: INetworkProvider | null | undefined, args: readonly PSValue[]): PSValue {
  const held: { current: SocketConnection | null } = { current: null };
  const close = (): null => { held.current?.close(); held.current = null; return null; };
  const client = typed('System.Net.Sockets.TcpClient', {}, {
    Connect: (host: PSValue, port: PSValue) => { held.current = dial(network, 'tcp', host, port); return null; },
    GetStream: () => {
      if (held.current === null) throw calling('GetStream', 0, NOT_CONNECTED);
      return networkStream(held);
    },
    Close: close,
    Dispose: close,
  });
  Object.defineProperty(client, 'Connected', { get: () => held.current !== null, enumerable: true });
  if (args.length >= 2) held.current = dial(network, 'tcp', args[0], args[1]);
  return client;
}

export function newUdpClient(network: INetworkProvider | null | undefined, args: readonly PSValue[]): PSValue {
  const held: { current: SocketConnection | null } = { current: null };
  const close = (): null => { held.current?.close(); held.current = null; return null; };
  const client = typed('System.Net.Sockets.UdpClient', {}, {
    Connect: (host: PSValue, port: PSValue) => { held.current = dial(network, 'udp', host, port); return null; },
    Send: (datagram: PSValue, count: PSValue, host?: PSValue, port?: PSValue) => {
      const connection = host === undefined ? held.current : dial(network, 'udp', host, port ?? 0);
      if (connection === null) throw calling('Send', 2, NOT_CONNECTED);
      const bytes = bytesOf(datagram).slice(0, Number(count));
      connection.send(Uint8Array.from(bytes));
      return bytes.length;
    },
    Close: close,
    Dispose: close,
  });
  if (args.length >= 2) held.current = dial(network, 'udp', args[0], args[1]);
  return client;
}

export function newStreamWriter(args: readonly PSValue[]): PSValue | undefined {
  const target = args[0];
  const held = target !== null && typeof target === 'object' ? connections.get(target as SocketObject) : undefined;
  if (held === undefined) return undefined;
  let pending = '';
  const flush = (): null => {
    if (pending === '') return null;
    const bytes = new TextEncoder().encode(pending);
    pending = '';
    if (held.current === null || !held.current.send(bytes)) throw calling('Flush', 0, BROKEN_PIPE);
    return null;
  };
  const writer: SocketObject = { AutoFlush: false, NewLine: WINDOWS_NEW_LINE, BaseStream: target };
  const append = (text: string): null => {
    pending += text;
    return writer.AutoFlush === true ? flush() : null;
  };
  const close = (): null => { flush(); held.current?.close(); held.current = null; return null; };
  return typed('System.IO.StreamWriter', writer, {
    Write: (text: PSValue = '') => append(psValueToString(text)),
    WriteLine: (text: PSValue = '') => append(`${psValueToString(text)}${psValueToString(writer.NewLine)}`),
    Flush: flush,
    Close: close,
    Dispose: close,
  });
}

export function newSocketObject(typeName: string, network: INetworkProvider | null | undefined, args: readonly PSValue[]): PSValue | undefined {
  switch (typeName.replace(/^system\./, '')) {
    case 'net.sockets.tcpclient': return newTcpClient(network, args);
    case 'net.sockets.udpclient': return newUdpClient(network, args);
    case 'io.streamwriter': return newStreamWriter(args);
    default: return undefined;
  }
}
