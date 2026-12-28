import { splitPathSeparator } from '@/network/devices/windows/PathCompletion';
import { powerShellPathText, powerShellQuoteOf, unquotedPath, type PowerShellQuote } from '@/network/devices/windows/PowerShellPathCompletion';

export interface ProviderPathSources {
  registrySubkeys(path: string): readonly string[];
  environmentNames(): readonly string[];
}

const REGISTRY_DRIVE = /^(?:HKLM|HKCU):/i;
const REGISTRY_ROOT = /^(?:HKLM|HKCU):$/i;
const ENVIRONMENT_DRIVE = /^Env:/i;

function byName(left: string, right: string): number {
  return left.toLowerCase().localeCompare(right.toLowerCase());
}

function completeRegistryKey(sources: ProviderPathSources, bare: string, quote: PowerShellQuote): string[] {
  if (REGISTRY_ROOT.test(bare)) return [powerShellPathText(bare, '\\', quote)];
  const { directory, name } = splitPathSeparator(bare);
  const typedDirectory = directory.replace(/\//g, '\\');
  const lowered = name.toLowerCase();
  return sources.registrySubkeys(typedDirectory.slice(0, -1))
    .filter(key => key.toLowerCase().startsWith(lowered))
    .sort(byName)
    .map(key => powerShellPathText(typedDirectory, `${key}\\`, quote));
}

function completeEnvironmentName(sources: ProviderPathSources, bare: string, quote: PowerShellQuote): string[] {
  const drive = /^Env:[\\/]?/i.exec(bare)?.[0] ?? 'Env:';
  const lowered = bare.slice(drive.length).toLowerCase();
  return sources.environmentNames()
    .filter(variable => variable.toLowerCase().startsWith(lowered))
    .sort(byName)
    .map(variable => powerShellPathText(drive.replace(/\//g, '\\'), variable, quote));
}

export function completeProviderPath(sources: ProviderPathSources, token: string): string[] | null {
  const quote = powerShellQuoteOf(token);
  const bare = unquotedPath(token);
  if (REGISTRY_DRIVE.test(bare)) return completeRegistryKey(sources, bare, quote);
  if (ENVIRONMENT_DRIVE.test(bare)) return completeEnvironmentName(sources, bare, quote);
  return null;
}
