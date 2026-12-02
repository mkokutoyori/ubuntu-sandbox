import type { TcpStack } from '@/network/tcp/TcpStack';
import {
  type Http2Frame, type Http2Settings, encodeFrame, decodeFrames,
  FLAG_END_STREAM, FLAG_END_HEADERS, FLAG_ACK,
  encodeSettingsPayload, decodeSettingsPayload,
  encodeWindowUpdatePayload, decodeWindowUpdatePayload, encodeRstStreamPayload,
} from './Http2Frame';
import { HpackContext, encodeHeaderBlock, decodeHeaderBlock } from './Hpack';
import type { IEventBus } from '@/events/EventBus';
import { randomHttpConnectionId } from '../events';
import { binaryStringToBytes, bytesToBinaryString } from '@/crypto/encoding';

// RFC 9113 §3.4 — h2c "prior knowledge": the client sends this fixed
// 24-octet preface immediately, no HTTP/1.1 Upgrade dance.
const CONNECTION_PREFACE = 'PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n';
const DEFAULT_INITIAL_WINDOW = 65535;



function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
}

export type Http2Role = 'client' | 'server';

export const HTTP2_REFUSED_STREAM = 0x7;
export const HTTP2_DEFAULT_MAX_CONCURRENT_STREAMS = 100;

export interface Http2Transport {
  write(data: string): unknown;
  onData(handler: (data: unknown) => void): unknown;
  close(): unknown;
}

export interface Http2ConnectionOptions {
  readonly localSettings?: Http2Settings;
  readonly maxConcurrentStreams?: number;
}

export interface Http2RequestResult {
  headers: [string, string][];
  body: Uint8Array;
  trailers?: [string, string][];
}

export interface Http2RequestHandler {
  (headers: [string, string][], body: Uint8Array): Http2RequestResult | Promise<Http2RequestResult>;
}

interface StreamState {
  id: number;
  headerFragments: Uint8Array[];
  headers: [string, string][] | null;
  bodyChunks: Uint8Array[];
  trailers: [string, string][] | null;
  pendingTrailers: [string, string][] | null;
  endStream: boolean;
  sendWindow: number;
  recvWindow: number;
  pendingSend: Uint8Array | null;
  pendingEndStream: boolean;
}

/**
 * Multiplexes HTTP/2 streams (RFC 9113) over any byte transport: a TcpSocket
 * for h2c "prior knowledge", or a TLS channel once ALPN selected `h2`.
 * Priority is not modeled (single stream-to-stream dependency
 * tree is out of scope, cf. §2.2); SETTINGS-advertised initial window
 * changes are not retroactively applied to already-open streams (a
 * deliberate simplification — WINDOW_UPDATE itself is fully real).
 */
export class Http2Connection {
  private readonly encoderCtx = new HpackContext();
  private readonly decoderCtx = new HpackContext();
  private readonly streams = new Map<number, StreamState>();
  private nextStreamId: number;
  private connectionSendWindow = DEFAULT_INITIAL_WINDOW;
  private connectionRecvWindow = DEFAULT_INITIAL_WINDOW;
  private incomingBuffer = new Uint8Array(0);
  private prefaceConsumed: boolean;
  private readonly responseWaiters = new Map<number, (result: Http2RequestResult) => void>();
  private readonly connectionId = randomHttpConnectionId();
  private readonly localSettings: Http2Settings;
  private readonly maxConcurrentStreams: number | null;

  constructor(
    private readonly socket: Http2Transport,
    private readonly role: Http2Role,
    private readonly onRequest?: Http2RequestHandler,
    private readonly eventBus?: IEventBus,
    options: Http2ConnectionOptions = {},
  ) {
    this.localSettings = options.localSettings ?? { initialWindowSize: DEFAULT_INITIAL_WINDOW };
    this.maxConcurrentStreams = options.maxConcurrentStreams ?? this.localSettings.maxConcurrentStreams ?? null;
    this.nextStreamId = role === 'client' ? 1 : 2;
    this.prefaceConsumed = role === 'client';
    socket.onData((data) => this.handleIncoming(binaryStringToBytes(String(data))));
    if (role === 'client') {
      const settingsFrame = encodeFrame({ type: 'SETTINGS', flags: 0, streamId: 0, payload: encodeSettingsPayload(this.localSettings) });
      this.socket.write(CONNECTION_PREFACE + bytesToBinaryString(settingsFrame));
    }
  }

  static connect(tcpStack: TcpStack, targetIp: string, port: number, eventBus?: IEventBus): Http2Connection | null {
    const socket = tcpStack.connect(targetIp, port);
    if (!socket || socket.state !== 'established') return null;
    return new Http2Connection(socket, 'client', undefined, eventBus);
  }

  static listen(tcpStack: TcpStack, port: number, onRequest: Http2RequestHandler, eventBus?: IEventBus): void {
    tcpStack.listen(port, { onAccept: (socket) => new Http2Connection(socket, 'server', onRequest, eventBus) });
  }

  /** Client-only: opens a new stream, sends the request, and returns the response captured synchronously (this simulator's TCP delivery is inline end to end). */
  request(headers: [string, string][], body: Uint8Array = new Uint8Array(0)): Http2RequestResult | null {
    if (this.role !== 'client') throw new Error('request() is only valid for a client-role connection');
    const streamId = this.nextStreamId;
    this.nextStreamId += 2;
    const stream = this.createStream(streamId);

    let result: Http2RequestResult | null = null;
    this.responseWaiters.set(streamId, (r) => { result = r; });
    this.sendHeadersAndData(stream, headers, body);
    return result;
  }

  async requestAsync(
    headers: [string, string][], body: Uint8Array, microtaskBudget: number,
  ): Promise<Http2RequestResult | null> {
    if (this.role !== 'client') throw new Error('requestAsync() is only valid for a client-role connection');
    const streamId = this.nextStreamId;
    this.nextStreamId += 2;
    const stream = this.createStream(streamId);
    let result: Http2RequestResult | null = null;
    this.responseWaiters.set(streamId, (r) => { result = r; });
    this.sendHeadersAndData(stream, headers, body);
    for (let tour = 0; result === null && tour < microtaskBudget; tour++) await Promise.resolve();
    return result;
  }

  private createStream(id: number): StreamState {
    const stream: StreamState = {
      id, headerFragments: [], headers: null, bodyChunks: [], trailers: null, pendingTrailers: null, endStream: false,
      sendWindow: DEFAULT_INITIAL_WINDOW, recvWindow: DEFAULT_INITIAL_WINDOW,
      pendingSend: null, pendingEndStream: false,
    };
    this.streams.set(id, stream);
    this.eventBus?.publish({ topic: 'http2.stream.opened', payload: { connectionId: this.connectionId, streamId: id } });
    return stream;
  }

  private closeStream(id: number): void {
    this.streams.delete(id);
    this.eventBus?.publish({ topic: 'http2.stream.closed', payload: { connectionId: this.connectionId, streamId: id } });
  }

  private sendHeadersAndData(
    stream: StreamState, headers: [string, string][], body: Uint8Array, trailers?: [string, string][],
  ): void {
    const headerBytes = encodeHeaderBlock(this.encoderCtx, headers);
    const hasBody = body.length > 0;
    const hasTrailers = trailers !== undefined && trailers.length > 0;
    const headersFrame = encodeFrame({
      type: 'HEADERS', streamId: stream.id, payload: headerBytes,
      flags: FLAG_END_HEADERS | (hasBody || hasTrailers ? 0 : FLAG_END_STREAM),
    });
    this.socket.write(bytesToBinaryString(headersFrame));
    if (hasBody) {
      stream.pendingTrailers = hasTrailers ? trailers : null;
      this.sendDataRespectingWindow(stream, body, !hasTrailers);
    } else if (hasTrailers) {
      this.sendTrailers(stream, trailers);
    }
  }

  private sendTrailers(stream: StreamState, trailers: [string, string][]): void {
    stream.pendingTrailers = null;
    const block = encodeHeaderBlock(this.encoderCtx, trailers);
    this.socket.write(bytesToBinaryString(encodeFrame({
      type: 'HEADERS', streamId: stream.id, payload: block, flags: FLAG_END_HEADERS | FLAG_END_STREAM,
    })));
  }

  /**
   * RFC 9113 §6.9 — a DATA send is capped by min(stream window, connection
   * window); the remainder is queued until WINDOW_UPDATE arrives.
   *
   * All bookkeeping (window decrement, pendingSend) happens BEFORE
   * `socket.write()`: this simulator's TCP delivery is synchronous end to
   * end, so `write()` can re-enter this same method (peer replies with
   * WINDOW_UPDATE, which flushes this stream again) before returning —
   * touching `stream`/`connectionSendWindow` after the write would clobber
   * whatever that reentrant call already committed.
   */
  private sendDataRespectingWindow(stream: StreamState, body: Uint8Array, endStream: boolean): void {
    const available = Math.max(0, Math.min(stream.sendWindow, this.connectionSendWindow));
    if (available <= 0) {
      stream.pendingSend = body;
      stream.pendingEndStream = endStream;
      return;
    }
    const now = body.length <= available ? body : body.slice(0, available);
    const remaining = body.length <= available ? null : body.slice(available);

    stream.sendWindow -= now.length;
    this.connectionSendWindow -= now.length;
    if (remaining !== null) {
      stream.pendingSend = remaining;
      stream.pendingEndStream = endStream;
    } else {
      stream.pendingSend = null;
      stream.pendingEndStream = false;
    }

    const trailers = remaining === null ? stream.pendingTrailers : null;
    const frame = encodeFrame({ type: 'DATA', flags: remaining === null && endStream ? FLAG_END_STREAM : 0, streamId: stream.id, payload: now });
    this.socket.write(bytesToBinaryString(frame));
    if (trailers !== null && stream.pendingTrailers === trailers) this.sendTrailers(stream, trailers);
  }

  private flushPending(streamId: number): void {
    if (streamId === 0) {
      for (const stream of this.streams.values()) this.tryFlushStream(stream);
    } else {
      const stream = this.streams.get(streamId);
      if (stream) this.tryFlushStream(stream);
    }
  }

  private tryFlushStream(stream: StreamState): void {
    const pending = stream.pendingSend;
    if (!pending) return;
    stream.pendingSend = null;
    const endStream = stream.pendingEndStream;
    stream.pendingEndStream = false;
    this.sendDataRespectingWindow(stream, pending, endStream);
  }

  private handleIncoming(newBytes: Uint8Array): void {
    this.incomingBuffer = concatBytes([this.incomingBuffer, newBytes]);

    if (this.role === 'server' && !this.prefaceConsumed) {
      if (this.incomingBuffer.length < CONNECTION_PREFACE.length) return;
      const prefaceText = new TextDecoder().decode(this.incomingBuffer.slice(0, CONNECTION_PREFACE.length));
      if (prefaceText !== CONNECTION_PREFACE) {
        this.socket.close();
        return;
      }
      this.incomingBuffer = this.incomingBuffer.slice(CONNECTION_PREFACE.length);
      this.prefaceConsumed = true;
      const settingsFrame = encodeFrame({ type: 'SETTINGS', flags: 0, streamId: 0, payload: encodeSettingsPayload(this.localSettings) });
      this.socket.write(bytesToBinaryString(settingsFrame));
    }

    const { frames, rest } = decodeFrames(this.incomingBuffer);
    this.incomingBuffer = rest;
    for (const frame of frames) this.handleFrame(frame);
  }

  private handleFrame(frame: Http2Frame): void {
    switch (frame.type) {
      case 'SETTINGS':
        if (!(frame.flags & FLAG_ACK)) {
          decodeSettingsPayload(frame.payload);
          this.socket.write(bytesToBinaryString(encodeFrame({ type: 'SETTINGS', flags: FLAG_ACK, streamId: 0, payload: new Uint8Array(0) })));
        }
        return;

      case 'WINDOW_UPDATE': {
        const increment = decodeWindowUpdatePayload(frame.payload);
        if (frame.streamId === 0) this.connectionSendWindow += increment;
        else {
          const stream = this.streams.get(frame.streamId);
          if (stream) stream.sendWindow += increment;
        }
        this.flushPending(frame.streamId);
        return;
      }

      case 'HEADERS': {
        if (this.refusesNewStream(frame.streamId)) {
          this.socket.write(bytesToBinaryString(encodeFrame({
            type: 'RST_STREAM', flags: 0, streamId: frame.streamId, payload: encodeRstStreamPayload(HTTP2_REFUSED_STREAM),
          })));
          return;
        }
        const stream = this.streams.get(frame.streamId) ?? this.createStream(frame.streamId);
        stream.headerFragments.push(frame.payload);
        if (frame.flags & FLAG_END_HEADERS) {
          const decoded = decodeHeaderBlock(this.decoderCtx, concatBytes(stream.headerFragments));
          if (stream.headers === null) stream.headers = decoded;
          else stream.trailers = decoded;
          stream.headerFragments = [];
        }
        if (frame.flags & FLAG_END_STREAM) {
          stream.endStream = true;
          this.maybeCompleteStream(stream);
        }
        return;
      }

      case 'DATA': {
        const stream = this.streams.get(frame.streamId);
        if (!stream) return;
        stream.bodyChunks.push(frame.payload);
        stream.recvWindow -= frame.payload.length;
        this.connectionRecvWindow -= frame.payload.length;
        this.replenishWindowIfLow(stream);
        if (frame.flags & FLAG_END_STREAM) {
          stream.endStream = true;
          this.maybeCompleteStream(stream);
        }
        return;
      }

      case 'RST_STREAM':
        this.closeStream(frame.streamId);
        return;

      case 'PING':
        if (!(frame.flags & FLAG_ACK)) {
          this.socket.write(bytesToBinaryString(encodeFrame({ type: 'PING', flags: FLAG_ACK, streamId: 0, payload: frame.payload })));
        }
        return;

      case 'GOAWAY':
      case 'PRIORITY':
      case 'CONTINUATION':
      default:
        return;
    }
  }

  private refusesNewStream(streamId: number): boolean {
    if (this.role !== 'server' || this.maxConcurrentStreams === null || this.streams.has(streamId)) return false;
    return this.streams.size >= this.maxConcurrentStreams;
  }

  private replenishWindowIfLow(stream: StreamState): void {
    const half = DEFAULT_INITIAL_WINDOW / 2;
    if (stream.recvWindow < half) {
      const inc = DEFAULT_INITIAL_WINDOW - stream.recvWindow;
      stream.recvWindow += inc;
      this.socket.write(bytesToBinaryString(encodeFrame({ type: 'WINDOW_UPDATE', flags: 0, streamId: stream.id, payload: encodeWindowUpdatePayload(inc) })));
    }
    if (this.connectionRecvWindow < half) {
      const inc = DEFAULT_INITIAL_WINDOW - this.connectionRecvWindow;
      this.connectionRecvWindow += inc;
      this.socket.write(bytesToBinaryString(encodeFrame({ type: 'WINDOW_UPDATE', flags: 0, streamId: 0, payload: encodeWindowUpdatePayload(inc) })));
    }
  }

  private maybeCompleteStream(stream: StreamState): void {
    if (!stream.endStream || stream.headers === null) return;
    const body = concatBytes(stream.bodyChunks);

    if (this.role === 'server') {
      if (!this.onRequest) {
        this.closeStream(stream.id);
        return;
      }
      const produced = this.onRequest(stream.headers, body);
      const respond = (result: Http2RequestResult): void => {
        this.sendHeadersAndData(stream, result.headers, result.body, result.trailers);
        this.closeStream(stream.id);
      };
      if (produced instanceof Promise) void produced.then(respond, () => this.closeStream(stream.id));
      else respond(produced);
    } else {
      const waiter = this.responseWaiters.get(stream.id);
      this.closeStream(stream.id);
      if (waiter) {
        this.responseWaiters.delete(stream.id);
        waiter({ headers: stream.headers, body, ...(stream.trailers === null ? {} : { trailers: stream.trailers }) });
      }
    }
  }
}
