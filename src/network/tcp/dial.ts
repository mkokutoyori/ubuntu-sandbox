import { IPAddress, IPv6Address } from '../core/types';
import type { PortNumber } from '../core/ports/PortNumber';
import type { TcpSocket, TcpStack } from './TcpStack';
import { isDialFailure, type TcpDialFailure, type TcpStream } from './types';

export type DialAddress = IPAddress | IPv6Address;

export function parseDialAddress(literal: string): DialAddress | null {
  if (!literal.includes(':')) return IPAddress.tryParse(literal);
  try {
    return new IPv6Address(literal);
  } catch {
    return null;
  }
}

export async function dialTcp(
  stack: TcpStack, destination: DialAddress, port: PortNumber,
): Promise<TcpSocket | TcpDialFailure> {
  const held = stack.takeHeldConnection(destination.toString(), port.value);
  if (held !== null) return held;
  const socket = stack.connect(destination.toString(), port.value);
  if (!socket) return { dialFailed: stack.hasEgressTo(destination.toString()) ? 'timeout' : 'unreachable' };
  if (socket.state === 'established') return socket;
  if (socket.closed) return answeredBeforeClosing(socket) ? socket : dialFailureOf(socket);
  if (stack.awaitsUnresolvedNeighbour(destination.toString())) {
    socket.close();
    return { dialFailed: 'unreachable' };
  }

  return new Promise((resolve) => {
    let offOpen: () => void = () => {};
    let offClose: () => void = () => {};
    offOpen = socket.onOpen(() => { offOpen(); offClose(); resolve(socket); });
    offClose = socket.onClose(() => {
      offOpen(); offClose(); resolve(dialFailureOf(socket));
    });
  });
}

function answeredBeforeClosing(socket: { everEstablished: boolean; hasUnreadData: boolean }): boolean {
  return socket.everEstablished && socket.hasUnreadData;
}

function dialFailureOf(socket: { connectRefused?: boolean; everEstablished?: boolean }): TcpDialFailure {
  // Un client ordinaire garde ici les trois issues qu'il sait dire : un
  // interdit administratif est un REFUS explicite du reseau, donc il se
  // rend comme tel. Seul le scanner, qui interroge `connectOutcome`,
  // distingue « rien n'ecoute » de « quelque chose l'interdit ».
  return { dialFailed: socket.connectRefused || socket.everEstablished ? 'refused' : 'timeout' };
}

export function synchronousDialFailure(
  stack: TcpStack, destination: string, socket: TcpSocket | null,
): TcpDialFailure['dialFailed'] {
  if (socket === null) return stack.hasEgressTo(destination) ? 'timeout' : 'unreachable';
  return socket.closed ? dialFailureOf(socket).dialFailed : 'timeout';
}

export function socketStream(socket: TcpSocket): TcpStream {
  return {
    localIp: socket.localIp,
    localPort: socket.localPort,
    remoteIp: socket.remoteIp,
    remotePort: socket.remotePort,
    write: (data) => socket.write(data),
    close: () => socket.close(),
    onData: (handler) => socket.onData((data) => handler(String(data))),
    onClose: (handler) => socket.onClose((reason) => handler(reason)),
  };
}

export async function dialStream(
  stack: TcpStack, destination: DialAddress, port: PortNumber,
): Promise<TcpStream | TcpDialFailure> {
  const dialed = await dialTcp(stack, destination, port);
  return isDialFailure(dialed) ? dialed : socketStream(dialed);
}
