import type { ProviderName } from './algorithmLists';
import { configString, readConfiguration } from './OpenSslConfig';
import { OPENSSL_DEFAULT_CONFIG } from './OpenSslConfigFile';
import type { OpenSslHost } from './OpenSslHost';
import { LOADABLE_PROVIDERS } from './OpenSslInstallation';

interface LibraryProviders { readonly active: ReadonlySet<ProviderName>; readonly requested: boolean }

const FALLBACK: LibraryProviders = { active: new Set(['default']), requested: false };

let current = FALLBACK;

export const providerIsActive = (name: ProviderName): boolean => current.active.has(name);
export const activeProviders = (): readonly ProviderName[] => [...current.active];
export const providersWereRequested = (): boolean => current.requested;

const isLoadable = (name: string): name is ProviderName => LOADABLE_PROVIDERS.has(name);

function configuredProviders(host: OpenSslHost): readonly ProviderName[] {
  const path = host.environmentVariable?.('OPENSSL_CONF') ?? OPENSSL_DEFAULT_CONFIG;
  if (host.readErrno(path) !== null) return [];
  const read = readConfiguration(host, 'openssl', path);
  if (read.ok === false) return [];
  const { value: config } = read;
  const initialization = configString(config, 'default', 'openssl_conf');
  const list = initialization === undefined ? undefined : configString(config, initialization, 'providers');
  const names: string[] = [];
  for (const [name, section] of (list === undefined ? undefined : config.sections.get(list)) ?? []) {
    const settings = config.sections.get(section);
    if (settings === undefined) break;
    const setting = (wanted: string): string | undefined => settings.find(([key]) => key.replace(/^.*\./, '') === wanted)?.[1];
    if (setting('activate') !== undefined) names.push(setting('identity') ?? name.replace(/^.*\./, ''));
  }
  return names.filter(isLoadable);
}

export function withProviders<T>(host: OpenSslHost, requested: readonly string[], run: () => T): T {
  const outer = current;
  const names = [...configuredProviders(host), ...requested.filter(isLoadable)];
  current = names.length === 0 ? FALLBACK : { active: new Set(names), requested: requested.length > 0 };
  try { return run(); } finally { current = outer; }
}

export function withLegacyProvider<T>(run: () => T): T {
  const outer = current;
  current = { ...outer, active: new Set([...outer.active, 'default', 'legacy']) };
  try { return run(); } finally { current = outer; }
}
