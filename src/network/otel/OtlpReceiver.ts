import { createResponse, type HttpMessage } from '@/network/http/semantics/types';
import { reasonPhraseFor } from '@/network/http/semantics/statusCodes';
import type { Http1RequestHandler } from '@/network/http/http1/Http1ServerSession';
import type { Http2RequestHandler } from '@/network/http/http2/Http2Connection';
import { http2ToRequest } from '@/network/http/http2/Http2Messages';
import { bytesToUtf8, utf8ToBytes } from '@/crypto/encoding';
import { gzipDecompress } from '@/network/rsyslog/Zlib';

const MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024;

function decodeRequestBody(body: Uint8Array, encoding: string | undefined): Uint8Array | null {
  const coding = (encoding ?? 'identity').trim().toLowerCase();
  if (coding === 'identity' || coding === '') return body;
  if (coding !== 'gzip' || body.length === 0) return coding === 'gzip' ? body : null;
  try { return gzipDecompress(body, MAX_DECOMPRESSED_BYTES); } catch { return null; }
}

export type OtlpSignal = 'traces' | 'metrics' | 'logs';

export interface OtlpCounters { requests: number; items: number; rejected: number }

export class OtlpSink {
  private readonly counters: Record<OtlpSignal, OtlpCounters> = {
    traces: { requests: 0, items: 0, rejected: 0 },
    metrics: { requests: 0, items: 0, rejected: 0 },
    logs: { requests: 0, items: 0, rejected: 0 },
  };

  accept(signal: OtlpSignal, items: number): void {
    this.counters[signal].requests++;
    this.counters[signal].items += items;
  }

  reject(signal: OtlpSignal): void {
    this.counters[signal].requests++;
    this.counters[signal].rejected++;
  }

  snapshot(signal: OtlpSignal): OtlpCounters { return { ...this.counters[signal] }; }
}

const PATHS: Readonly<Record<string, OtlpSignal>> = {
  '/v1/traces': 'traces', '/v1/metrics': 'metrics', '/v1/logs': 'logs',
};

export const GRPC_METHODS: Readonly<Record<string, OtlpSignal>> = {
  '/opentelemetry.proto.collector.trace.v1.TraceService/Export': 'traces',
  '/opentelemetry.proto.collector.metrics.v1.MetricsService/Export': 'metrics',
  '/opentelemetry.proto.collector.logs.v1.LogsService/Export': 'logs',
};

const JSON_CHAIN: Readonly<Record<OtlpSignal, readonly string[]>> = {
  traces: ['resourceSpans', 'scopeSpans', 'spans'],
  metrics: ['resourceMetrics', 'scopeMetrics', 'metrics'],
  logs: ['resourceLogs', 'scopeLogs', 'logRecords'],
};

const PROTO_CHAIN: Readonly<Record<OtlpSignal, readonly number[]>> = {
  traces: [1, 2, 2],
  metrics: [1, 2, 2],
  logs: [1, 2, 2],
};

function countJson(signal: OtlpSignal, text: string): number | null {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return null; }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  let level: unknown[] = [value];
  for (const key of JSON_CHAIN[signal]) {
    const next: unknown[] = [];
    for (const entry of level) {
      if (entry === null || typeof entry !== 'object') return null;
      const children = (entry as Record<string, unknown>)[key];
      if (children === undefined) continue;
      if (!Array.isArray(children)) return null;
      next.push(...children);
    }
    level = next;
  }
  return level.length;
}

function readVarint(bytes: Uint8Array, at: number): { value: number; next: number } | null {
  let result = 0;
  let shift = 0;
  for (let index = at; index < bytes.length; index++) {
    result += (bytes[index] & 0x7f) * 2 ** shift;
    if ((bytes[index] & 0x80) === 0) return { value: result, next: index + 1 };
    shift += 7;
    if (shift > 63) return null;
  }
  return null;
}

function lengthDelimited(bytes: Uint8Array, field: number): Uint8Array[] | null {
  const found: Uint8Array[] = [];
  let at = 0;
  while (at < bytes.length) {
    const tag = readVarint(bytes, at);
    if (tag === null) return null;
    at = tag.next;
    const wireType = tag.value % 8;
    const number = Math.floor(tag.value / 8);
    if (wireType === 0) {
      const skipped = readVarint(bytes, at);
      if (skipped === null) return null;
      at = skipped.next;
    } else if (wireType === 1) at += 8;
    else if (wireType === 5) at += 4;
    else if (wireType === 2) {
      const length = readVarint(bytes, at);
      if (length === null || length.next + length.value > bytes.length) return null;
      if (number === field) found.push(bytes.subarray(length.next, length.next + length.value));
      at = length.next + length.value;
    } else return null;
    if (at > bytes.length) return null;
  }
  return found;
}

function countProtobuf(signal: OtlpSignal, payload: Uint8Array): number | null {
  let level: Uint8Array[] = [payload];
  for (const field of PROTO_CHAIN[signal]) {
    const next: Uint8Array[] = [];
    for (const entry of level) {
      const children = lengthDelimited(entry, field);
      if (children === null) return null;
      next.push(...children);
    }
    level = next;
  }
  return level.length;
}

function statusJson(code: number, message: string): Uint8Array {
  return utf8ToBytes(JSON.stringify({ code, message }));
}

export function otlpHttpHandler(sink: OtlpSink): Http1RequestHandler {
  return (request) => {
    const path = (request.target ?? '/').split('?')[0];
    const signal = PATHS[path];
    const reply = (status: number, type: string, body: Uint8Array): HttpMessage => {
      const response = createResponse(status, reasonPhraseFor(status));
      response.headers.set('Content-Type', type);
      response.body = body.length > 0 ? body : null;
      return response;
    };
    if (signal === undefined) return reply(404, 'text/plain; charset=utf-8', utf8ToBytes('404 page not found\n'));
    if (request.method !== 'POST') return reply(405, 'text/plain; charset=utf-8', utf8ToBytes('405 method not allowed, supported: [POST]'));
    const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    const decoded = decodeRequestBody(request.body ?? new Uint8Array(0), request.headers.get('Content-Encoding') ?? undefined);
    if (decoded === null && (type === 'application/json' || type === 'application/x-protobuf')) {
      sink.reject(signal);
      return reply(400, type, type === 'application/json' ? statusJson(3, 'cannot decode the request body') : new Uint8Array(0));
    }
    const body = decoded ?? new Uint8Array(0);
    if (type === 'application/json') {
      const items = countJson(signal, bytesToUtf8(body));
      if (items === null) {
        sink.reject(signal);
        return reply(400, 'application/json', statusJson(3, 'cannot unmarshal the request body as a JSON-encoded export request'));
      }
      sink.accept(signal, items);
      return reply(200, 'application/json', utf8ToBytes('{}'));
    }
    if (type === 'application/x-protobuf') {
      const items = countProtobuf(signal, body);
      if (items === null) {
        sink.reject(signal);
        return reply(400, 'application/x-protobuf', new Uint8Array(0));
      }
      sink.accept(signal, items);
      return reply(200, 'application/x-protobuf', new Uint8Array(0));
    }
    return reply(415, 'text/plain; charset=utf-8', utf8ToBytes('415 unsupported media type, supported: [application/json, application/x-protobuf]'));
  };
}

const GRPC_OK: [string, string][] = [['grpc-status', '0']];

export function otlpGrpcHandler(sink: OtlpSink): Http2RequestHandler {
  return (headers, body) => {
    const request = http2ToRequest(headers, body);
    const signal = GRPC_METHODS[request.target ?? ''];
    const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const failure = (code: number, message: string) => ({
      headers: [[':status', '200'], ['content-type', 'application/grpc'], ['grpc-status', String(code)], ['grpc-message', message]] as [string, string][],
      body: new Uint8Array(0),
    });
    if (request.method !== 'POST' || type !== 'application/grpc' && type !== 'application/grpc+proto') {
      return { headers: [[':status', '415'], ['content-type', 'text/plain']], body: new Uint8Array(0) };
    }
    if (signal === undefined) return failure(12, 'unknown service');
    const framed = request.body ?? new Uint8Array(0);
    if (framed.length < 5 || framed[0] !== 0) return failure(3, 'malformed gRPC message frame');
    const length = ((framed[1] * 256 + framed[2]) * 256 + framed[3]) * 256 + framed[4];
    if (framed.length !== 5 + length) return failure(3, 'malformed gRPC message frame');
    const items = countProtobuf(signal, framed.subarray(5));
    if (items === null) { sink.reject(signal); return failure(3, 'cannot unmarshal the request'); }
    sink.accept(signal, items);
    return {
      headers: [[':status', '200'], ['content-type', 'application/grpc']],
      body: new Uint8Array([0, 0, 0, 0, 0]),
      trailers: GRPC_OK,
    };
  };
}
