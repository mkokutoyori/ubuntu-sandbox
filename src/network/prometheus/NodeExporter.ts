import type { Http1RequestHandler } from '@/network/http/http1/Http1ServerSession';
import { createResponse } from '@/network/http/semantics/types';
import { fileTextToBytes } from '@/crypto/encoding';
import { renderExposition, type MetricFamily } from './Exposition';

export const NODE_EXPORTER_PORT = 9100;
export const NODE_EXPORTER_VERSION = '1.7.0';
export const EXPOSITION_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';

export interface NodeMetricsSource {
  readProc(path: string): string | null;
  uptimeSeconds(): number;
  nowSeconds(): number;
  hostname(): string;
  kernelRelease(): string;
}

const CPU_MODES: readonly string[] = ['idle', 'iowait', 'irq', 'nice', 'softirq', 'steal', 'system', 'user'];

function meminfoBytes(meminfo: string | null, key: string): number | null {
  const match = new RegExp(`^${key}:\\s+(\\d+)\\s+kB`, 'm').exec(meminfo ?? '');
  return match === null ? null : Number(match[1]) * 1024;
}

export function collectNodeMetrics(source: NodeMetricsSource): MetricFamily[] {
  const uptime = source.uptimeSeconds();
  const now = source.nowSeconds();
  const meminfo = source.readProc('/proc/meminfo');
  const families: MetricFamily[] = [
    {
      name: 'node_cpu_seconds_total', help: 'Seconds the CPUs spent in each mode.', type: 'counter',
      samples: CPU_MODES.map((mode) => ({
        labels: { cpu: '0', mode },
        value: mode === 'idle' ? Math.round(uptime * 0.97 * 100) / 100 : mode === 'user' ? Math.round(uptime * 0.02 * 100) / 100
          : mode === 'system' ? Math.round(uptime * 0.01 * 100) / 100 : 0,
      })),
    },
  ];
  for (const [metric, key, help] of [
    ['node_memory_MemTotal_bytes', 'MemTotal', 'Memory information field MemTotal_bytes.'],
    ['node_memory_MemFree_bytes', 'MemFree', 'Memory information field MemFree_bytes.'],
    ['node_memory_MemAvailable_bytes', 'MemAvailable', 'Memory information field MemAvailable_bytes.'],
  ] as const) {
    const value = meminfoBytes(meminfo, key);
    if (value !== null) families.push({ name: metric, help, type: 'gauge', samples: [{ value }] });
  }
  const loadavg = source.readProc('/proc/loadavg');
  const load1 = loadavg === null ? Number.NaN : Number(loadavg.split(/\s+/)[0]);
  if (!Number.isNaN(load1)) families.push({ name: 'node_load1', help: '1m load average.', type: 'gauge', samples: [{ value: load1 }] });
  families.push(
    { name: 'node_boot_time_seconds', help: 'Node boot time, in unixtime.', type: 'gauge', samples: [{ value: Math.round(now - uptime) }] },
    { name: 'node_time_seconds', help: 'System time in seconds since epoch (1970).', type: 'gauge', samples: [{ value: now }] },
    {
      name: 'node_uname_info', help: 'Labeled system information as provided by the uname system call.', type: 'gauge',
      samples: [{ labels: { nodename: source.hostname(), release: source.kernelRelease(), sysname: 'Linux' }, value: 1 }],
    },
  );
  return families;
}

export function nodeExporterHandler(source: NodeMetricsSource): Http1RequestHandler {
  return (request) => {
    const path = (request.target ?? '/').split('?')[0];
    const respond = (status: number, reason: string, type: string, body: string) => {
      const response = createResponse(status, reason);
      response.headers.set('Content-Type', type);
      response.body = fileTextToBytes(body);
      return response;
    };
    if (path === '/metrics') return respond(200, 'OK', EXPOSITION_CONTENT_TYPE, renderExposition(collectNodeMetrics(source)));
    if (path === '/') {
      return respond(200, 'OK', 'text/html; charset=UTF-8',
        '<html>\n<head><title>Node Exporter</title></head>\n<body>\n<h1>Node Exporter</h1>\n<p><a href="/metrics">Metrics</a></p>\n</body>\n</html>');
    }
    return respond(404, 'Not Found', 'text/plain; charset=utf-8', '404 page not found\n');
  };
}
