import type { HostEntry, HostsFile } from '../../HostsFile';
import { isLocalhostName } from './ResolvedSynthesis';

const SYNTHESIZED_ADDRESSES: readonly string[] = ['127.0.0.1', '::1'];

const isLoopbackAddress = (address: string): boolean => address.startsWith('127.') || address === '::1';

function withoutLocalhost(entries: readonly HostEntry[]): readonly HostEntry[] {
  return SYNTHESIZED_ADDRESSES.reduce<readonly HostEntry[]>((kept, address) => {
    const names = kept.filter((entry) => entry.ip === address).flatMap((entry) => entry.hostnames);
    const mapsLocalhostOnly = names.length > 0 && names.every((name) =>
      isLocalhostName(name) && kept.filter((entry) => entry.hasName(name)).every((entry) => isLoopbackAddress(entry.ip)));
    if (!mapsLocalhostOnly) return kept;
    return kept.filter((entry) => entry.ip !== address && !names.some((name) => entry.hasName(name)));
  }, entries);
}

export function resolvedHostsLookup(file: HostsFile, name: string, inet6: boolean): { known: boolean; addresses: string[] } {
  const matching = withoutLocalhost(file.entries).filter((entry) => entry.hasName(name));
  return { known: matching.length > 0, addresses: matching.filter((entry) => entry.isIPv6 === inet6).map((entry) => entry.ip) };
}
