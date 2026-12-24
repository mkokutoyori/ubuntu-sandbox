import type { Http1RequestHandler } from '@/network/http/http1/Http1ServerSession';
import { createResponse } from '@/network/http/semantics/types';
import { fileTextToBytes } from '@/crypto/encoding';

export const ENVOY_ADMIN_PORT = 15000;
export const ENVOY_VERSION = '1.28.0';

export interface EnvoyAdminSource {
  uptimeSeconds(): number;
  hostname(): string;
}

export function envoyAdminHandler(source: EnvoyAdminSource): Http1RequestHandler {
  return (request) => {
    const path = (request.target ?? '/').split('?')[0];
    const reply = (status: number, reason: string, type: string, body: string) => {
      const response = createResponse(status, reason);
      response.headers.set('Content-Type', type);
      response.headers.set('Server', 'envoy');
      response.body = fileTextToBytes(body);
      return response;
    };
    if (path === '/server_info') {
      const uptime = `${Math.floor(source.uptimeSeconds())}s`;
      return reply(200, 'OK', 'application/json', JSON.stringify({
        version: `${ENVOY_VERSION}/Clean/RELEASE/BoringSSL`, state: 'LIVE',
        uptime_current_epoch: uptime, uptime_all_epochs: uptime,
        node: { id: source.hostname(), cluster: 'mesh' },
      }, null, 2));
    }
    if (path === '/ready') return reply(200, 'OK', 'text/plain; charset=UTF-8', 'LIVE\n');
    return reply(404, 'Not Found', 'text/plain; charset=UTF-8', '');
  };
}
