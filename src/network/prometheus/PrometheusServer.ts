import type { TcpStack } from '@/network/tcp/TcpStack';
import { Http1ClientSession } from '@/network/http/http1/Http1ClientSession';
import type { Http1RequestHandler } from '@/network/http/http1/Http1ServerSession';
import { createRequest, createResponse } from '@/network/http/semantics/types';
import { bytesToBinaryString, fileTextToBytes } from '@/crypto/encoding';
import { entryOf, loadYaml, type YamlMapping, type YamlNode } from '@/network/yaml/YamlTree';
import { parseExposition, type Sample } from './Exposition';
import { EXPOSITION_CONTENT_TYPE } from './NodeExporter';

export const PROMETHEUS_PORT = 9090;
export const PROMETHEUS_CONFIG_PATH = '/etc/prometheus/prometheus.yml';
export const PROMETHEUS_DEFAULT_CONFIG = [
  'global:',
  '  scrape_interval: 15s',
  '',
  'scrape_configs:',
  '  - job_name: prometheus',
  '    static_configs:',
  '      - targets: ["localhost:9090"]',
  '',
].join('\n');

export interface ScrapeJob {
  readonly job: string;
  readonly interval: number;
  readonly metricsPath: string;
  readonly targets: readonly string[];
}

export interface PrometheusHost {
  readFile(path: string): string | null;
  tcpStack(): TcpStack;
  resolve(name: string): string | null;
  nowMs(): number;
}

export function parseDuration(text: string): number | null {
  const match = /^(\d+)(ms|s|m|h)$/.exec(text.trim());
  if (match === null) return null;
  const unit = { ms: 0.001, s: 1, m: 60, h: 3600 }[match[2] as 'ms' | 's' | 'm' | 'h'];
  return Number(match[1]) * unit;
}

function scalarOf(mapping: YamlMapping, key: string): string | undefined {
  const node = entryOf(mapping, key)?.value;
  return node?.kind === 'scalar' ? node.value : undefined;
}

export function parsePrometheusConfig(text: string): ScrapeJob[] | string {
  const document = loadYaml(text, PROMETHEUS_CONFIG_PATH);
  if (document.error !== null) return `parsing YAML file ${PROMETHEUS_CONFIG_PATH}: ${document.error.problem}`;
  if (document.root === null || document.root.kind !== 'mapping') return `parsing YAML file ${PROMETHEUS_CONFIG_PATH}: empty configuration`;
  const global = entryOf(document.root, 'global')?.value;
  const globalInterval = global?.kind === 'mapping' ? parseDuration(scalarOf(global, 'scrape_interval') ?? '1m') : 60;
  if (globalInterval === null) return `parsing YAML file ${PROMETHEUS_CONFIG_PATH}: not a valid duration string`;
  const configs = entryOf(document.root, 'scrape_configs')?.value;
  const jobs: ScrapeJob[] = [];
  for (const item of configs?.kind === 'sequence' ? configs.items : []) {
    if (item.kind !== 'mapping') return `parsing YAML file ${PROMETHEUS_CONFIG_PATH}: scrape_configs entries must be mappings`;
    const job = scalarOf(item, 'job_name');
    if (job === undefined) return `parsing YAML file ${PROMETHEUS_CONFIG_PATH}: job_name is empty`;
    const interval = parseDuration(scalarOf(item, 'scrape_interval') ?? `${globalInterval}s`);
    if (interval === null) return `parsing YAML file ${PROMETHEUS_CONFIG_PATH}: not a valid duration string`;
    const targets: string[] = [];
    const statics = entryOf(item, 'static_configs')?.value;
    for (const block of statics?.kind === 'sequence' ? statics.items : []) {
      const list: YamlNode | undefined = block.kind === 'mapping' ? entryOf(block, 'targets')?.value : undefined;
      for (const target of list?.kind === 'sequence' ? list.items : []) if (target.kind === 'scalar') targets.push(target.value);
    }
    jobs.push({ job, interval, metricsPath: scalarOf(item, 'metrics_path') ?? '/metrics', targets });
  }
  return jobs;
}

interface Series {
  readonly labels: Record<string, string>;
  value: number;
  at: number;
}

interface Matcher {
  readonly name: string;
  readonly operator: '=' | '!=';
  readonly value: string;
}

export function parseSelector(expression: string): { name: string; matchers: Matcher[] } | string {
  const match = /^\s*([a-zA-Z_:][a-zA-Z0-9_:]*)\s*(?:\{(.*)\})?\s*$/.exec(expression);
  if (match === null) return `1:1: parse error: unsupported expression "${expression.trim()}"`;
  const matchers: Matcher[] = [];
  for (const part of (match[2] ?? '').split(',').map((piece) => piece.trim()).filter((piece) => piece !== '')) {
    const pair = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*(=|!=)\s*"([^"]*)"$/.exec(part);
    if (pair === null) return `1:1: parse error: unsupported matcher "${part}"`;
    matchers.push({ name: pair[1], operator: pair[2] as '=' | '!=', value: pair[3] });
  }
  return { name: match[1], matchers };
}

export class PrometheusServer {
  private readonly series = new Map<string, Series>();
  private readonly lastScrape = new Map<string, number>();

  constructor(private readonly host: PrometheusHost) {}

  loadJobs(): ScrapeJob[] | string {
    const text = this.host.readFile(PROMETHEUS_CONFIG_PATH);
    if (text === null) return `Error loading config (--config.file=${PROMETHEUS_CONFIG_PATH}): open ${PROMETHEUS_CONFIG_PATH}: no such file or directory`;
    return parsePrometheusConfig(text);
  }

  reset(): void {
    this.series.clear();
    this.lastScrape.clear();
  }

  private record(name: string, labels: Record<string, string>, value: number, at: number): void {
    const merged = { __name__: name, ...labels };
    const key = JSON.stringify(Object.entries(merged).sort());
    this.series.set(key, { labels: merged, value, at });
  }

  private scrapeTarget(job: ScrapeJob, target: string, nowMs: number): void {
    const [name, portText] = target.split(':');
    const address = this.host.resolve(name);
    const port = portText === undefined ? 80 : Number(portText);
    const base = { job: job.job, instance: target };
    const at = nowMs / 1000;
    let samples: Sample[] = [];
    let up = 0;
    if (address !== null) {
      const request = createRequest('GET', job.metricsPath);
      request.headers.set('Host', target);
      const session = new Http1ClientSession(this.host.tcpStack(), address, port);
      const result = session.send(request);
      session.close();
      if (result.ok && result.response?.statusCode === 200 && result.response.body !== null) {
        const parsed = parseExposition(bytesToBinaryString(result.response.body));
        if (typeof parsed !== 'string') { samples = parsed; up = 1; }
      }
    }
    for (const key of [...this.series.keys()]) {
      const held = this.series.get(key);
      if (held !== undefined && held.labels.job === job.job && held.labels.instance === target) this.series.delete(key);
    }
    for (const sample of samples) this.record(sample.name, { ...sample.labels, ...base }, sample.value, at);
    this.record('up', base, up, at);
    this.record('scrape_samples_scraped', base, samples.length, at);
  }

  scrapeDue(): void {
    const jobs = this.loadJobs();
    if (typeof jobs === 'string') return;
    const nowMs = this.host.nowMs();
    for (const job of jobs) {
      for (const target of job.targets) {
        const key = `${job.job}|${target}`;
        const last = this.lastScrape.get(key);
        if (last !== undefined && nowMs - last < job.interval * 1000) continue;
        this.lastScrape.set(key, nowMs);
        this.scrapeTarget(job, target, nowMs);
      }
    }
  }

  query(expression: string): { ok: true; result: unknown[] } | { ok: false; error: string } {
    const selector = parseSelector(expression);
    if (typeof selector === 'string') return { ok: false, error: selector };
    this.scrapeDue();
    const at = this.host.nowMs() / 1000;
    const result = [...this.series.values()]
      .filter((entry) => entry.labels.__name__ === selector.name)
      .filter((entry) => selector.matchers.every((matcher) => (entry.labels[matcher.name] ?? '') === matcher.value === (matcher.operator === '=')))
      .map((entry) => ({ metric: entry.labels, value: [at, String(entry.value)] }));
    return { ok: true, result };
  }

  targets(): unknown[] {
    this.scrapeDue();
    const jobs = this.loadJobs();
    if (typeof jobs === 'string') return [];
    return jobs.flatMap((job) => job.targets.map((target) => {
      const up = [...this.series.values()].find((entry) => entry.labels.__name__ === 'up' && entry.labels.job === job.job && entry.labels.instance === target);
      return {
        discoveredLabels: {}, labels: { instance: target, job: job.job }, scrapePool: job.job,
        scrapeUrl: `http://${target}${job.metricsPath}`, health: up?.value === 1 ? 'up' : 'down', lastError: '',
      };
    }));
  }

  handler(): Http1RequestHandler {
    return (request) => {
      const [path, queryString = ''] = (request.target ?? '/').split('?');
      const params = new URLSearchParams(queryString);
      const json = (status: number, reason: string, body: unknown) => {
        const response = createResponse(status, reason);
        response.headers.set('Content-Type', 'application/json');
        response.body = fileTextToBytes(JSON.stringify(body));
        return response;
      };
      if (path === '/-/healthy' || path === '/-/ready') {
        const response = createResponse(200, 'OK');
        response.headers.set('Content-Type', 'text/plain; charset=utf-8');
        response.body = fileTextToBytes(path === '/-/healthy' ? 'Prometheus Server is Healthy.\n' : 'Prometheus Server is Ready.\n');
        return response;
      }
      if (path === '/metrics') {
        const response = createResponse(200, 'OK');
        response.headers.set('Content-Type', EXPOSITION_CONTENT_TYPE);
        response.body = fileTextToBytes('# HELP prometheus_build_info A metric with a constant \'1\' value labeled by version.\n# TYPE prometheus_build_info gauge\nprometheus_build_info{version="2.45.0"} 1\n');
        return response;
      }
      if (path === '/api/v1/query') {
        const expression = params.get('query');
        if (expression === null) return json(400, 'Bad Request', { status: 'error', errorType: 'bad_data', error: 'invalid parameter "query": 1:1: parse error: no expression found in input' });
        const outcome = this.query(expression);
        return 'error' in outcome
          ? json(400, 'Bad Request', { status: 'error', errorType: 'bad_data', error: `invalid parameter "query": ${outcome.error}` })
          : json(200, 'OK', { status: 'success', data: { resultType: 'vector', result: outcome.result } });
      }
      if (path === '/api/v1/targets') return json(200, 'OK', { status: 'success', data: { activeTargets: this.targets(), droppedTargets: [] } });
      return json(404, 'Not Found', { status: 'error', errorType: 'not_found', error: 'not found' });
    };
  }
}
