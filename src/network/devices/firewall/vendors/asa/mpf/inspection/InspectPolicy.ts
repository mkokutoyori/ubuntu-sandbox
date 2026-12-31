import { decideLine, renderMatch, type AsaInspectClass, type InspectedApplication, type MatchLine } from './InspectCriteria';

export interface InspectAction {
  readonly closes?: 'drop-connection' | 'reset';
  readonly masks?: boolean;
  readonly logs?: boolean;
  readonly rate?: number;
}

export type EntrySubject = { readonly kind: 'class'; readonly name: string } | { readonly kind: 'match'; readonly line: MatchLine };

export interface InspectEntry { readonly id: number; readonly subject: EntrySubject; readonly action?: InspectAction }

export interface HttpParameters { bodyMaximum?: number; violation?: InspectAction; spoof?: string }
export interface FtpParameters { masksBanner: boolean; masksSystem: boolean }
export interface EsmtpParameters {
  relay?: { readonly domain: string; readonly action: InspectAction };
  masksBanner: boolean;
  special?: InspectAction;
  allowsTls: boolean;
  logsTls: boolean;
}

interface MapOf<Application extends InspectedApplication, Parameters> {
  readonly application: Application;
  readonly name: string;
  description?: string;
  entries: InspectEntry[];
  parameters: Parameters;
}

export type HttpInspectMap = MapOf<'http', HttpParameters>;
export type FtpInspectMap = MapOf<'ftp', FtpParameters>;
export type EsmtpInspectMap = MapOf<'esmtp', EsmtpParameters>;
export type AsaInspectMap = HttpInspectMap | FtpInspectMap | EsmtpInspectMap;

export const DEFAULT_BODY_SEARCH = 200;

export function emptyInspectMap(application: InspectedApplication, name: string): AsaInspectMap {
  switch (application) {
    case 'http': return { application, name, entries: [], parameters: {} };
    case 'ftp': return { application, name, entries: [], parameters: { masksBanner: false, masksSystem: true } };
    default: return { application, name, entries: [], parameters: { masksBanner: false, allowsTls: true, logsTls: false } };
  }
}

export function snapshotOf<Map extends AsaInspectMap>(map: Map): Map {
  return { ...map, entries: [...map.entries], parameters: { ...map.parameters } };
}

export function renderAction({ closes, masks, logs, rate }: InspectAction): string {
  return [closes, masks === true ? 'mask' : undefined, rate === undefined ? undefined : `rate-limit ${rate}`, logs === true ? 'log' : undefined].filter(Boolean).join(' ');
}

export const actionLines = (action: InspectAction): string[] => [
  ...(renderAction({ ...action, rate: undefined }) === '' ? [] : [renderAction({ ...action, rate: undefined })]), ...(action.rate === undefined ? [] : [`rate-limit ${action.rate}`]),
];

export const renderSubject = (subject: EntrySubject): string => (subject.kind === 'class' ? `class ${subject.name}` : renderMatch(subject.line));

export class InspectTally {
  readonly entries = new Map<EntrySubject, number>();
  readonly lines = new Map<MatchLine, number>();
  violations = 0;
  banners = 0;

  met({ entry, line }: Hit): void {
    this.entries.set(entry.subject, (this.entries.get(entry.subject) ?? 0) + 1);
    this.lines.set(line, (this.lines.get(line) ?? 0) + 1);
  }

  clear(): void {
    this.entries.clear();
    this.lines.clear();
    this.violations = 0;
    this.banners = 0;
  }
}

export interface Hit<Facts = unknown> { readonly entry: InspectEntry; readonly line: MatchLine<Facts>; readonly matched: string }

interface Candidate<Facts> {
  readonly entry: InspectEntry;
  readonly lines: readonly MatchLine<Facts>[];
  readonly matchesAll: boolean;
  readonly rank: number;
  readonly named?: string;
}

function matchedString(entry: InspectEntry, line: MatchLine): string {
  const [pattern] = line.criterion.patterns.slice(-1);
  return pattern?.classed === true ? `Class ${entry.id}: ${pattern.name}` : renderMatch(line);
}

export class EntryWatch<Facts> {
  private readonly met = new Set<InspectEntry>();
  private readonly candidates: readonly Candidate<Facts>[];

  constructor(entries: readonly InspectEntry[], classes: ReadonlyMap<string, AsaInspectClass>) {
    this.candidates = entries.map((entry): Candidate<Facts> => {
      const known = entry.subject.kind === 'class' ? classes.get(entry.subject.name) : undefined;
      const lines: readonly MatchLine<Facts>[] = entry.subject.kind === 'match' ? [entry.subject.line] : [...known?.lines ?? []];
      return {
        entry, lines, matchesAll: known?.matchesAll ?? true, rank: Math.max(0, ...lines.map(({ criterion }) => criterion.rank)),
        ...(known === undefined ? {} : { named: `Class ${known.id}: ${known.name}` }),
      };
    }).sort((left, right) => left.rank - right.rank);
  }

  rewind(): void { this.met.clear(); }

  next(facts: Facts): Hit<Facts> | undefined {
    for (const { entry, lines, matchesAll, named } of this.candidates) {
      if (this.met.has(entry) || lines.length === 0) continue;
      const verdicts = lines.map((line) => decideLine(line, facts));
      if (matchesAll ? verdicts.some((verdict) => verdict !== true) : !verdicts.includes(true)) continue;
      this.met.add(entry);
      const line = matchesAll ? lines.reduce((last, each) => (each.criterion.rank >= last.criterion.rank ? each : last)) : lines[verdicts.indexOf(true)];
      return { entry, line, matched: named ?? matchedString(entry, line) };
    }
    return undefined;
  }
}

