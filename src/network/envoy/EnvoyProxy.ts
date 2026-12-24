import { createResponse, createRequest, type HttpMessage, type HttpMethod } from '@/network/http/semantics/types';
import { reasonPhraseFor } from '@/network/http/semantics/statusCodes';
import { Http1ClientSession } from '@/network/http/http1/Http1ClientSession';
import type { Http1RequestHandler } from '@/network/http/http1/Http1ServerSession';
import type { TcpStack } from '@/network/tcp/TcpStack';
import { fileTextToBytes } from '@/crypto/encoding';
import { JWT_STATUS_TEXT, parseJwks, parseJwt, verifySignature, verifyTimeConstraint, type JwtStatus } from '@/network/jwt/Jwt';
import type { EnvoyConfig, EnvoyListener, JwtProvider } from './EnvoyConfig';

export interface EnvoyProxyDeps {
  tcpStack(): TcpStack;
  nowSeconds(): number;
}

const UPSTREAM_FAILURE = 'upstream connect error or disconnect/reset before headers. reset reason: connection failure';

function tokenOf(request: HttpMessage): string | null {
  const header = request.headers.get('Authorization');
  if (header !== null && header !== undefined && header.startsWith('Bearer ')) return header.slice('Bearer '.length).trim();
  const query = (request.target ?? '').split('?')[1] ?? '';
  for (const pair of query.split('&')) {
    const [name, value] = pair.split('=');
    if (name === 'access_token' && value !== undefined) return decodeURIComponent(value);
  }
  return null;
}

export function verifyWithProvider(provider: JwtProvider, token: string | null, nowSeconds: number): JwtStatus {
  if (token === null) return 'JwtMissed';
  const parsed = parseJwt(token);
  if (typeof parsed === 'string') return parsed;
  if (provider.issuer !== null && parsed.issuer !== provider.issuer) return 'JwtUnknownIssuer';
  if (provider.audiences.length > 0 && !parsed.audiences.some((audience) => provider.audiences.includes(audience))) return 'JwtAudienceNotAllowed';
  const timing = verifyTimeConstraint(parsed, nowSeconds);
  if (timing !== 'Ok') return timing;
  const jwks = parseJwks(provider.jwks);
  if (jwks.ok === false) return jwks.status;
  return verifySignature(parsed, jwks.keys);
}

function envoyReply(status: number, body: string, headers: Record<string, string> = {}): HttpMessage {
  const response = createResponse(status, reasonPhraseFor(status));
  response.headers.set('Content-Length', String(body.length));
  if (body.length > 0) response.headers.set('Content-Type', 'text/plain');
  response.headers.set('Server', 'envoy');
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  response.body = body.length > 0 ? fileTextToBytes(body) : null;
  return response;
}

export function envoyListenerHandler(listener: EnvoyListener, config: EnvoyConfig, deps: EnvoyProxyDeps): Http1RequestHandler {
  return (request) => {
    const target = request.target ?? '/';
    const path = target.split('?')[0];
    if (listener.jwtEnabled) {
      const rule = listener.rules.find((candidate) => path.startsWith(candidate.prefix));
      const provider = rule?.provider === null || rule === undefined ? undefined : listener.providers.find((candidate) => candidate.name === rule.provider);
      if (provider !== undefined) {
        const status = verifyWithProvider(provider, tokenOf(request), deps.nowSeconds());
        if (status !== 'Ok') {
          const realm = `http://${request.headers.get('Host') ?? ''}${target}`;
          const challenge = `Bearer realm="${realm}"${status === 'JwtMissed' ? '' : ', error="invalid_token"'}`;
          return envoyReply(status === 'JwtAudienceNotAllowed' ? 403 : 401, JWT_STATUS_TEXT[status], { 'WWW-Authenticate': challenge });
        }
      }
    }
    const route = listener.routes.find((candidate) => path.startsWith(candidate.prefix));
    if (route === undefined) return envoyReply(404, '');
    if (route.directResponse !== null) return envoyReply(route.directResponse.status, route.directResponse.body);
    const endpoint = route.cluster === null ? undefined : config.clusters.get(route.cluster)?.[0];
    if (endpoint === undefined) return envoyReply(503, 'no healthy upstream');
    const forwarded = createRequest(request.method as HttpMethod, target);
    for (const [name, value] of request.headers.entries()) forwarded.headers.set(name, value);
    forwarded.body = request.body;
    const session = new Http1ClientSession(deps.tcpStack(), endpoint.address, endpoint.port);
    const result = session.send(forwarded);
    session.close();
    if (!result.ok || !result.response) return envoyReply(503, UPSTREAM_FAILURE);
    const reply = createResponse(result.response.statusCode ?? 200, result.response.reasonPhrase ?? '');
    for (const [name, value] of result.response.headers.entries()) reply.headers.set(name, value);
    reply.headers.set('Server', 'envoy');
    reply.headers.set('x-envoy-upstream-service-time', '0');
    reply.body = result.response.body;
    return reply;
  };
}
