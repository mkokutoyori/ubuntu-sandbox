import { compareDebianVersions } from './DebianVersion';
import { JAMMY_ARCHIVE, type ArchiveComponent } from './JammyArchive';
import type { AptSource } from './AptSources';

export type ArchiveSuite = 'jammy' | 'jammy-updates' | 'jammy-security';

const SUITE_ORDER: readonly ArchiveSuite[] = ['jammy-updates', 'jammy-security', 'jammy'];

export interface ArchiveVersion {
  readonly version: string;
  readonly suites: readonly ArchiveSuite[];
  readonly component: ArchiveComponent;
  readonly origins: readonly string[];
}

function servedBy(sources: readonly AptSource[], suite: ArchiveSuite, component: ArchiveComponent): AptSource | undefined {
  return sources.find((source) => source.suite === suite && source.components.includes(component));
}

export function archiveVersions(name: string, sources: readonly AptSource[]): ArchiveVersion[] {
  const known = JAMMY_ARCHIVE[name];
  if (known === undefined) return [];
  const byVersion = new Map<string, ArchiveSuite[]>();
  for (const suite of SUITE_ORDER) {
    const version = known[suite];
    if (version === undefined || servedBy(sources, suite, known.component) === undefined) continue;
    byVersion.set(version, [...(byVersion.get(version) ?? []), suite]);
  }
  return [...byVersion.entries()]
    .map(([version, suites]) => ({
      version, suites, component: known.component,
      origins: suites.map((suite) => `${servedBy(sources, suite, known.component)!.uri} ${suite}/${known.component}`),
    }))
    .sort((a, b) => compareDebianVersions(b.version, a.version));
}

export function upgradeCandidate(name: string, installed: string, sources: readonly AptSource[]): ArchiveVersion | null {
  const best = archiveVersions(name, sources)[0];
  return best !== undefined && compareDebianVersions(best.version, installed) > 0 ? best : null;
}
