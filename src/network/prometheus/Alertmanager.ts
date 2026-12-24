import type { Http1RequestHandler } from '@/network/http/http1/Http1ServerSession';
import { createResponse } from '@/network/http/semantics/types';
import { bytesToBinaryString, fileTextToBytes } from '@/crypto/encoding';

export const ALERTMANAGER_PORT = 9093;

interface PostedAlert {
  readonly labels: Record<string, string>;
  readonly annotations?: Record<string, string>;
  readonly startsAt?: string;
  readonly endsAt?: string;
}

export class Alertmanager {
  private alerts: PostedAlert[] = [];

  constructor(private readonly nowMs: () => number) {}

  reset(): void { this.alerts = []; }

  private active(): PostedAlert[] {
    const now = this.nowMs();
    return this.alerts.filter((alert) => alert.endsAt === undefined || Date.parse(alert.endsAt) > now);
  }

  handler(): Http1RequestHandler {
    return (request) => {
      const path = (request.target ?? '/').split('?')[0];
      const json = (status: number, reason: string, body: unknown) => {
        const response = createResponse(status, reason);
        response.headers.set('Content-Type', 'application/json');
        response.body = fileTextToBytes(JSON.stringify(body));
        return response;
      };
      if (path === '/-/healthy' || path === '/-/ready') {
        const response = createResponse(200, 'OK');
        response.headers.set('Content-Type', 'text/plain; charset=utf-8');
        response.body = fileTextToBytes('OK');
        return response;
      }
      if (path === '/api/v2/alerts' && request.method === 'GET') {
        return json(200, 'OK', this.active().map((alert) => ({
          annotations: alert.annotations ?? {}, labels: alert.labels,
          startsAt: alert.startsAt ?? new Date(this.nowMs()).toISOString(), endsAt: alert.endsAt ?? '',
          status: { state: 'active', silencedBy: [], inhibitedBy: [] },
        })));
      }
      if (path === '/api/v2/alerts' && request.method === 'POST') {
        let posted: unknown;
        try { posted = JSON.parse(request.body === null ? '' : bytesToBinaryString(request.body)); } catch { posted = null; }
        if (!Array.isArray(posted)) return json(400, 'Bad Request', { code: 400, message: 'body in body must be of type array' });
        for (const alert of posted as PostedAlert[]) {
          const key = JSON.stringify(Object.entries(alert.labels).sort());
          this.alerts = this.alerts.filter((held) => JSON.stringify(Object.entries(held.labels).sort()) !== key);
          this.alerts.push(alert);
        }
        return json(200, 'OK', {});
      }
      return json(404, 'Not Found', { code: 404, message: 'path not found' });
    };
  }
}
