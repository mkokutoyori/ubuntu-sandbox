import { isStreamPayload } from '../tcp/StreamPayload';
import type { TcpSocket } from '../tcp/TcpStack';
import type { BgpTransport } from './BgpSession';
import { BgpStreamDecoder, BgpWireError, encodeBgpMessage } from './BgpWire';
import type { BgpMessage } from './messages';

export function bgpTransport(socket: TcpSocket): BgpTransport {
  const decoder = new BgpStreamDecoder();
  return {
    send: (message: BgpMessage) => socket.send(encodeBgpMessage(message)),
    close: () => socket.close(),
    onMessage: (handler) => {
      socket.onData((chunk) => {
        if (!isStreamPayload(chunk)) return;
        let messages: BgpMessage[];
        try {
          messages = decoder.push(chunk);
        } catch (error) {
          if (!(error instanceof BgpWireError)) throw error;
          socket.send(encodeBgpMessage({ type: 'bgp', message: 'notification', errorCode: error.code, errorSubcode: error.subcode }));
          socket.close();
          return;
        }
        for (const message of messages) handler(message);
      });
    },
    onClose: (handler) => { socket.onClose(() => handler()); },
  };
}
