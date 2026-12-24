/*
 * Probe: the OpenTelemetry Collector (unit `otelcol`, the name of the upstream package) receives OTLP on 4317 (gRPC) and 4318 (HTTP). Rules
 * come from opentelemetry-proto v1.3.2 docs/specification.md: OTLP/HTTP POSTs to /v1/traces, /v1/metrics and /v1/logs with a binary
 * protobuf or JSON body (optionally gzip), the response echoes the request Content-Type and is `200` with an Export<signal>ServiceResponse
 * whose partial_success is unset, bad data is `400`; OTLP/gRPC is a unary Export call on the three signal services over HTTP/2 whose reply is a
 * length-prefixed ExportServiceResponse followed by the grpc-status trailer. Reject paths (405, 404, 415 wording) are the Go collector's,
 * recalled and recorded in TODO.md. The HTTP/2 connection learned to send and receive trailers for this.
 *
 * Measured before the change: 8 of 9 cases fall (no `otelcol` unit, nothing listened on 4317/4318, no trailer support); the witness (the
 * ports are closed while the unit is stopped) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { Http2Connection } from '@/network/http/http2/Http2Connection';
import { gzipCompress } from '@/network/rsyslog/Zlib';
import { utf8ToBytes } from '@/crypto/encoding';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function lab(started = true) {
  const collector = new LinuxServer('linux-server', 'OTEL', 0, 0);
  const app = new LinuxPC('linux-pc', 'APP', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'SW', 4, 0, 0);
  new Cable('a').connect(collector.getPorts()[0], sw.getPorts()[0]);
  new Cable('b').connect(app.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  collector.getPorts()[0].configureIP(new IPAddress('10.0.0.50'), mask);
  app.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), mask);
  if (started) await collector.executeCommand('systemctl start otelcol');
  return { collector, app };
}

const post = (app: LinuxPC, path: string, type: string, body: string, extra = '') =>
  app.executeCommand(`curl -s -o /dev/null -w "%{http_code}" -H "Content-Type: ${type}" ${extra} --data-raw '${body}' http://10.0.0.50:4318${path}`);

const SPANS = '{"resourceSpans":[{"scopeSpans":[{"spans":[{"name":"a"},{"name":"b"}]}]}]}';

function grpcFrame(message: Uint8Array): Uint8Array {
  const framed = new Uint8Array(5 + message.length);
  framed[1] = (message.length >>> 24) & 255; framed[2] = (message.length >>> 16) & 255; framed[3] = (message.length >>> 8) & 255; framed[4] = message.length & 255;
  framed.set(message, 5);
  return framed;
}

const varint = (n: number) => { const out: number[] = []; let v = n; while (v > 127) { out.push((v & 127) | 128); v = Math.floor(v / 128); } out.push(v); return out; };
const field = (number: number, payload: Uint8Array) => new Uint8Array([...varint(number * 8 + 2), ...varint(payload.length), ...payload]);
const twoSpansProtobuf = (): Uint8Array => {
  const span = field(2, new Uint8Array([10, 1, 97]));
  const scopeSpans = field(2, new Uint8Array([...span, ...span]));
  return field(1, scopeSpans);
};

describe('otelcol OTLP receiver', () => {
  it('witness: the OTLP ports are closed while the unit is stopped', async () => {
    const { app } = await lab(false);
    expect(await app.executeCommand('nc -zv -w 2 10.0.0.50 4318 2>&1')).not.toMatch(/succeeded|open|Connected/i);
  });

  it('starting the unit opens 4317 and 4318 under the otelcol process', async () => {
    const { collector, app } = await lab();
    expect(await app.executeCommand('nc -zv -w 2 10.0.0.50 4317 2>&1')).toMatch(/succeeded|open|Connected/i);
    expect(await collector.executeCommand('ss -ltnp')).toMatch(/:4318\s.*otelcol/);
  });

  it('OTLP/HTTP JSON export is accepted with 200', async () => {
    const { app } = await lab();
    expect((await post(app, '/v1/traces', 'application/json', SPANS)).trim()).toBe('200');
  });

  it('the success body is the empty ExportServiceResponse in the request encoding', async () => {
    const { app } = await lab();
    const body = await app.executeCommand(`curl -s -H "Content-Type: application/json" --data-raw '${SPANS}' http://10.0.0.50:4318/v1/traces`);
    expect(body.trim()).toBe('{}');
  });

  it('undecodable data is 400, an unknown path 404, a GET 405, a foreign content type 415', async () => {
    const { app } = await lab();
    expect((await post(app, '/v1/traces', 'application/json', '{not json')).trim()).toBe('400');
    expect((await post(app, '/v1/nothing', 'application/json', SPANS)).trim()).toBe('404');
    expect((await app.executeCommand('curl -s -o /dev/null -w "%{http_code}" http://10.0.0.50:4318/v1/traces')).trim()).toBe('405');
    expect((await post(app, '/v1/traces', 'text/plain', SPANS)).trim()).toBe('415');
  });

  it('the collector counts what it accepted, per signal', async () => {
    const { collector, app } = await lab();
    await post(app, '/v1/traces', 'application/json', SPANS);
    await post(app, '/v1/logs', 'application/json', '{"resourceLogs":[{"scopeLogs":[{"logRecords":[{}]}]}]}');
    expect(collector.otelCollector.sink.snapshot('traces')).toEqual({ requests: 1, items: 2, rejected: 0 });
    expect(collector.otelCollector.sink.snapshot('logs').items).toBe(1);
  });

  it('a gzip-encoded JSON body is decoded', async () => {
    const { collector } = await lab();
    const { otlpHttpHandler, OtlpSink } = await import('@/network/otel/OtlpReceiver');
    const { createRequest } = await import('@/network/http/semantics/types');
    const sink = new OtlpSink();
    const request = createRequest('POST', '/v1/traces');
    request.headers.set('Content-Type', 'application/json');
    request.headers.set('Content-Encoding', 'gzip');
    request.body = gzipCompress(utf8ToBytes(SPANS), 6);
    const response = await otlpHttpHandler(sink)(request, { ip: '10.0.0.10', port: 1 });
    expect(response.statusCode).toBe(200);
    expect(sink.snapshot('traces').items).toBe(2);
    expect(collector).toBeDefined();
  });

  it('a binary protobuf body is counted on the wire format', async () => {
    const { collector, app } = await lab();
    const { otlpHttpHandler } = await import('@/network/otel/OtlpReceiver');
    const { createRequest } = await import('@/network/http/semantics/types');
    const request = createRequest('POST', '/v1/traces');
    request.headers.set('Content-Type', 'application/x-protobuf');
    request.body = twoSpansProtobuf();
    const response = await otlpHttpHandler(collector.otelCollector.sink)(request, { ip: '10.0.0.10', port: 1 });
    expect(response.statusCode).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/x-protobuf');
    expect(collector.otelCollector.sink.snapshot('traces').items).toBe(2);
    expect(app).toBeDefined();
  });

  it('OTLP/gRPC Export answers with a framed response and the grpc-status trailer', async () => {
    const { collector, app } = await lab();
    const connection = Http2Connection.connect(app.getTcpStack(), '10.0.0.50', 4317)!;
    const reply = connection.request([
      [':method', 'POST'], [':scheme', 'http'], [':authority', '10.0.0.50:4317'],
      [':path', '/opentelemetry.proto.collector.trace.v1.TraceService/Export'],
      ['content-type', 'application/grpc'], ['te', 'trailers'],
    ], grpcFrame(twoSpansProtobuf()));
    expect(reply).not.toBeNull();
    expect(reply!.headers.find(([name]) => name === ':status')?.[1]).toBe('200');
    expect(Array.from(reply!.body)).toEqual([0, 0, 0, 0, 0]);
    expect(reply!.trailers).toEqual([['grpc-status', '0']]);
    expect(collector.otelCollector.sink.snapshot('traces').items).toBe(2);
  });
});
