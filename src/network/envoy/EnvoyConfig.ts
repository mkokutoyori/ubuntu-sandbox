import { loadYaml, type YamlNode } from '@/network/yaml/YamlTree';

export type Plain = string | Plain[] | { [key: string]: Plain };

export function plainOf(node: YamlNode | null): Plain {
  if (node === null) return '';
  if (node.kind === 'scalar') return node.value;
  if (node.kind === 'sequence') return node.items.map((item) => plainOf(item));
  const out: { [key: string]: Plain } = {};
  for (const entry of node.entries) out[entry.key.value] = plainOf(entry.value);
  return out;
}

const asObject = (value: Plain | undefined): { [key: string]: Plain } =>
  value !== undefined && typeof value === 'object' && !Array.isArray(value) ? value : {};
const asList = (value: Plain | undefined): Plain[] => (Array.isArray(value) ? value : []);
const asText = (value: Plain | undefined): string => (typeof value === 'string' ? value : '');

export interface JwtProvider {
  readonly name: string;
  readonly issuer: string | null;
  readonly audiences: readonly string[];
  readonly jwks: string;
}

export interface JwtRule { readonly prefix: string; readonly provider: string | null }

export interface EnvoyRoute {
  readonly prefix: string;
  readonly cluster: string | null;
  readonly directResponse: { readonly status: number; readonly body: string } | null;
}

export interface EnvoyEndpoint { readonly address: string; readonly port: number }

export interface EnvoyListener {
  readonly port: number;
  readonly routes: readonly EnvoyRoute[];
  readonly providers: readonly JwtProvider[];
  readonly rules: readonly JwtRule[];
  readonly jwtEnabled: boolean;
}

export interface EnvoyConfig {
  readonly listeners: readonly EnvoyListener[];
  readonly clusters: ReadonlyMap<string, readonly EnvoyEndpoint[]>;
  readonly adminPort: number;
}

export type EnvoyConfigResult = { readonly ok: true; readonly config: EnvoyConfig } | { readonly ok: false; readonly error: string };

function parseListener(raw: { [key: string]: Plain }): EnvoyListener | string {
  const port = Number(asText(asObject(asObject(raw['address'])['socket_address'])['port_value']));
  if (!Number.isInteger(port) || port < 1 || port > 65535) return 'listener without a valid socket_address.port_value';
  const routes: EnvoyRoute[] = [];
  const providers: JwtProvider[] = [];
  const rules: JwtRule[] = [];
  let jwtEnabled = false;
  for (const chain of asList(raw['filter_chains'])) {
    for (const filter of asList(asObject(chain)['filters'])) {
      const manager = asObject(asObject(filter)['typed_config']);
      for (const host of asList(asObject(manager['route_config'])['virtual_hosts'])) {
        for (const route of asList(asObject(host)['routes'])) {
          const entry = asObject(route);
          const prefix = asText(asObject(entry['match'])['prefix']);
          const direct = asObject(entry['direct_response']);
          const cluster = asText(asObject(entry['route'])['cluster']);
          routes.push({
            prefix,
            cluster: cluster === '' ? null : cluster,
            directResponse: Object.keys(direct).length === 0 ? null
              : { status: Number(asText(direct['status'])) || 200, body: asText(asObject(direct['body'])['inline_string']) },
          });
        }
      }
      for (const httpFilter of asList(manager['http_filters'])) {
        const named = asObject(httpFilter);
        if (asText(named['name']) !== 'envoy.filters.http.jwt_authn') continue;
        jwtEnabled = true;
        const settings = asObject(named['typed_config']);
        for (const [name, provider] of Object.entries(asObject(settings['providers']))) {
          const body = asObject(provider);
          const audiences = asList(body['audiences']).map(asText);
          providers.push({
            name, issuer: asText(body['issuer']) || null, audiences,
            jwks: asText(asObject(body['local_jwks'])['inline_string']),
          });
        }
        for (const rule of asList(settings['rules'])) {
          const entry = asObject(rule);
          rules.push({
            prefix: asText(asObject(entry['match'])['prefix']),
            provider: asText(asObject(entry['requires'])['provider_name']) || null,
          });
        }
      }
    }
  }
  return { port, routes, providers, rules, jwtEnabled };
}

export function parseEnvoyConfig(text: string, file: string): EnvoyConfigResult {
  const document = loadYaml(text, file);
  if (document.error !== null) return { ok: false, error: `unable to parse file '${file}': ${document.error.problem}` };
  const root = asObject(plainOf(document.root));
  const resources = asObject(root['static_resources']);
  const listeners: EnvoyListener[] = [];
  for (const raw of asList(resources['listeners'])) {
    const parsed = parseListener(asObject(raw));
    if (typeof parsed === 'string') return { ok: false, error: parsed };
    listeners.push(parsed);
  }
  const clusters = new Map<string, EnvoyEndpoint[]>();
  for (const raw of asList(resources['clusters'])) {
    const cluster = asObject(raw);
    const endpoints: EnvoyEndpoint[] = [];
    for (const group of asList(asObject(cluster['load_assignment'])['endpoints'])) {
      for (const lb of asList(asObject(group)['lb_endpoints'])) {
        const socket = asObject(asObject(asObject(asObject(lb)['endpoint'])['address'])['socket_address']);
        endpoints.push({ address: asText(socket['address']), port: Number(asText(socket['port_value'])) });
      }
    }
    clusters.set(asText(cluster['name']), endpoints);
  }
  const adminPort = Number(asText(asObject(asObject(asObject(root['admin'])['address'])['socket_address'])['port_value'])) || 0;
  return { ok: true, config: { listeners, clusters, adminPort } };
}
