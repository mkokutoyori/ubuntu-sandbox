/*
 * Probe: Envoy as an API gateway with the jwt_authn HTTP filter, the open-source way to validate JWTs in front of an API (nginx has no
 * auth_jwt outside NGINX Plus; the batteries' `api-gateway` unit does not exist). The configuration is /etc/envoy/envoy.yaml (static_resources:
 * listeners, http_connection_manager routes, jwt_authn providers with local_jwks and rules, clusters). The verdicts and their wording are
 * ported from envoyproxy/envoy `source/common/jwt` (status.cc, jwt.cc, verify.cc, check_audience.cc) and `source/extensions/filters/http/jwt_authn/
 * filter.cc` on main (the simulator announces 1.28.0, whose jwt_verify_lib lived outside the tree; the texts were measured on main): 401 with the
 * status text as body and `WWW-Authenticate: Bearer realm="<uri>"` (+ `, error="invalid_token"` unless the token is missing), 403 for a
 * disallowed audience; time check with the 60 s clock skew; issuer, then audience, then time, then signature. The request is then routed to the
 * cluster (a real TCP connection to the upstream) or answered by direct_response; no route is 404, an unreachable upstream 503.
 * The 503 body is recalled from Envoy, not read in the files above.
 *
 * Measured before the change: all 9 cases fall on the base (the suite cannot even load: src/network/jwt and src/network/envoy do not exist,
 * and the envoy unit served the admin page only). The first case is a lab witness, it checks that the gateway lab itself is sound.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { generateRsaKeyPair, rsaSign } from '@/crypto/rsa';
import { bigToBe } from '@/crypto/rsa/rsa';
import { base64UrlEncode } from '@/network/jwt/Jwt';
import { utf8ToBytes } from '@/crypto/encoding';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

const KEYS = generateRsaKeyPair(1024);
const OTHER_KEYS = generateRsaKeyPair(1024);

function sign(keys: ReturnType<typeof generateRsaKeyPair>, claims: Record<string, unknown>, header: Record<string, unknown> = {}): string {
  const head = base64UrlEncode(utf8ToBytes(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'k1', ...header })));
  const body = base64UrlEncode(utf8ToBytes(JSON.stringify(claims)));
  const signature = rsaSign(keys.privateKey, utf8ToBytes(`${head}.${body}`), 'sha256');
  return `${head}.${body}.${base64UrlEncode(signature)}`;
}

const jwks = (keys: ReturnType<typeof generateRsaKeyPair>) => JSON.stringify({ keys: [{
  kty: 'RSA', kid: 'k1', alg: 'RS256',
  n: base64UrlEncode(bigToBe(keys.publicKey.n, Math.ceil(keys.publicKey.n.toString(2).length / 8))),
  e: base64UrlEncode(bigToBe(keys.publicKey.e, 3)),
}] });

const ENVOY_YAML = `static_resources:
  listeners:
  - name: api
    address:
      socket_address: { address: 0.0.0.0, port_value: 8080 }
    filter_chains:
    - filters:
      - name: envoy.filters.network.http_connection_manager
        typed_config:
          stat_prefix: ingress
          route_config:
            virtual_hosts:
            - name: gateway
              domains: ["*"]
              routes:
              - match: { prefix: "/health" }
                direct_response: { status: 200, body: { inline_string: "gateway-up" } }
              - match: { prefix: "/api/" }
                route: { cluster: orders }
              - match: { prefix: "/down/" }
                route: { cluster: dead }
          http_filters:
          - name: envoy.filters.http.jwt_authn
            typed_config:
              providers:
                corp:
                  issuer: https://idp.corp.local
                  audiences: [ orders-api ]
                  local_jwks:
                    inline_string: '${jwks(KEYS)}'
              rules:
              - match: { prefix: "/api/" }
                requires: { provider_name: corp }
              - match: { prefix: "/down/" }
                requires: { provider_name: corp }
          - name: envoy.filters.http.router
  clusters:
  - name: orders
    load_assignment:
      cluster_name: orders
      endpoints:
      - lb_endpoints:
        - endpoint: { address: { socket_address: { address: 10.0.0.30, port_value: 80 } } }
  - name: dead
    load_assignment:
      cluster_name: dead
      endpoints:
      - lb_endpoints:
        - endpoint: { address: { socket_address: { address: 10.0.0.30, port_value: 81 } } }
`;

async function lab() {
  const gateway = new LinuxServer('linux-server', 'GW', 0, 0);
  const backend = new LinuxServer('linux-server', 'ORDERS', 0, 0);
  const client = new LinuxPC('linux-pc', 'CLI', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'SW', 4, 0, 0);
  for (const [name, device, index] of [['g', gateway, 0], ['b', backend, 1], ['c', client, 2]] as const) {
    new Cable(name).connect(device.getPorts()[0], sw.getPorts()[index]);
  }
  const mask = new SubnetMask('255.255.255.0');
  gateway.getPorts()[0].configureIP(new IPAddress('10.0.0.20'), mask);
  backend.getPorts()[0].configureIP(new IPAddress('10.0.0.30'), mask);
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), mask);
  await backend.executeCommand(`printf 'server {\\n listen 80 default_server;\\n location / { return 200 "orders-ok"; }\\n}\\n' > /etc/nginx/sites-enabled/default`);
  await backend.executeCommand('systemctl start nginx');
  const vfs = (gateway as unknown as { executor: { vfs: { mkdirp(p: string, m: number, u: number, g: number): void; writeFile(p: string, c: string, u: number, g: number, m: number): void } } }).executor.vfs;
  vfs.mkdirp('/etc/envoy', 0o755, 0, 0);
  vfs.writeFile('/etc/envoy/envoy.yaml', ENVOY_YAML, 0, 0, 0o022);
  await gateway.executeCommand('systemctl start envoy');
  const now = Math.floor((gateway as unknown as { executor: { simulatedDate(): Date } }).executor.simulatedDate().getTime() / 1000);
  return { client, now };
}

const claims = (now: number, extra: Record<string, unknown> = {}) => ({ iss: 'https://idp.corp.local', aud: 'orders-api', sub: 'dev', exp: now + 3600, ...extra });

const call = (client: LinuxPC, path: string, token?: string) =>
  client.executeCommand(`curl -s -i ${token === undefined ? '' : `-H "Authorization: Bearer ${token}"`} http://10.0.0.20:8080${path}`);

describe('Envoy jwt_authn gateway', () => {
  it('lab witness: a route with no JWT rule is answered by direct_response without a token', async () => {
    const { client } = await lab();
    expect(await call(client, '/health')).toContain('gateway-up');
  });

  it('a protected route without a token is 401 "Jwt is missing" with a Bearer challenge', async () => {
    const { client } = await lab();
    const out = await call(client, '/api/v1/orders');
    expect(out).toContain('401');
    expect(out).toContain('Jwt is missing');
    expect(out.toLowerCase()).toContain('www-authenticate: bearer realm="http://10.0.0.20:8080/api/v1/orders"');
    expect(out).not.toContain('invalid_token');
  });

  it('a valid RS256 token is forwarded to the upstream', async () => {
    const { client, now } = await lab();
    const out = await call(client, '/api/v1/orders', sign(KEYS, claims(now)));
    expect(out).toContain('200');
    expect(out).toContain('orders-ok');
    expect(out.toLowerCase()).toContain('server: envoy');
  });

  it('an expired token is 401 "Jwt is expired" (beyond the 60 s skew)', async () => {
    const { client, now } = await lab();
    const out = await call(client, '/api/v1/orders', sign(KEYS, claims(now, { exp: now - 3600 })));
    expect(out).toContain('401');
    expect(out).toContain('Jwt is expired');
    expect(out).toContain('error="invalid_token"');
  });

  it('a token expired for less than the clock skew is still accepted', async () => {
    const { client, now } = await lab();
    expect(await call(client, '/api/v1/orders', sign(KEYS, claims(now, { exp: now - 30 })))).toContain('orders-ok');
  });

  it('a token signed by another key is 401 "Jwt verification fails"', async () => {
    const { client, now } = await lab();
    expect(await call(client, '/api/v1/orders', sign(OTHER_KEYS, claims(now)))).toContain('Jwt verification fails');
  });

  it('the dummy-signature token of the old battery is refused', async () => {
    const { client } = await lab();
    const token = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJkZXYifQ.DUMMY_SIG';
    const out = await call(client, '/api/v1/orders', token);
    expect(out).toContain('401');
    expect(out).not.toContain('orders-ok');
  });

  it('a wrong issuer is 401 and a wrong audience is 403', async () => {
    const { client, now } = await lab();
    expect(await call(client, '/api/v1/orders', sign(KEYS, claims(now, { iss: 'https://evil.example' })))).toContain('Jwt issuer is not configured');
    const forbidden = await call(client, '/api/v1/orders', sign(KEYS, claims(now, { aud: 'billing-api' })));
    expect(forbidden).toContain('403');
    expect(forbidden).toContain('Audiences in Jwt are not allowed');
  });

  it('a malformed token, an unknown key id, no route and a dead upstream each answer as Envoy does', async () => {
    const { client, now } = await lab();
    expect(await call(client, '/api/v1/orders', 'abc')).toContain('two dots and 3 sections');
    expect(await call(client, '/api/v1/orders', sign(KEYS, claims(now), { kid: 'other' }))).toContain("Jwks doesn't have key to match kid or alg from Jwt");
    expect(await call(client, '/nothing')).toContain('404');
    expect(await call(client, '/down/x', sign(KEYS, claims(now)))).toContain('503');
  });
});
