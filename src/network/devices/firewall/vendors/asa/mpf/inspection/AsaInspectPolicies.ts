import type { StreamInspector } from '../../../../session/StreamInspection';
import { WordCursor } from '../../acl/WordCursor';
import { AsaPatterns } from './AsaPatterns';
import { parseEsmtpCriterion } from './EsmtpCriteria';
import { EsmtpInspector } from './EsmtpInspector';
import { parseFtpCriterion } from './FtpCriteria';
import { FtpInspector } from './FtpInspector';
import { parseHttpCriterion } from './HttpCriteria';
import { HttpInspector } from './HttpInspector';
import { renderMatch, type AsaInspectClass, type CriterionParser, type InspectedApplication, type MatchLine } from './InspectCriteria';
import {
  actionLines, emptyInspectMap, renderAction, renderSubject, snapshotOf, InspectTally, type AsaInspectMap, type EntrySubject, type EsmtpInspectMap, type FtpInspectMap, type HttpInspectMap, type InspectAction, type InspectEntry,
} from './InspectPolicy';
import type { InspectorContext } from './InspectorContext';

export const INSPECTED_APPLICATIONS: readonly InspectedApplication[] = Object.freeze(['esmtp', 'ftp', 'http']);
export const DEFAULT_ESMTP_MAP = '_default_esmtp_map';

const FIRST_CLASS_ID = 23;

const PARSERS: Readonly<Record<InspectedApplication, CriterionParser>> = { http: parseHttpCriterion, ftp: parseFtpCriterion, esmtp: parseEsmtpCriterion };

const DEFAULT_ESMTP_ENTRIES: readonly (readonly [string, InspectAction])[] = Object.freeze([
  ['cmd line length gt 512', { closes: 'drop-connection', logs: true }],
  ['cmd RCPT count gt 100', { closes: 'drop-connection', logs: true }],
  ['body line length gt 998', { logs: true }],
  ['header line length gt 998', { closes: 'drop-connection', logs: true }],
  ['sender-address length gt 320', { closes: 'drop-connection', logs: true }],
  ['mime filename length gt 255', { closes: 'drop-connection', logs: true }],
  ['ehlo-reply-parameter others', { masks: true }],
]);

export const sameSubject = (left: EntrySubject, right: EntrySubject): boolean => renderSubject(left) === renderSubject(right);

export class AsaInspectPolicies {
  readonly patterns = new AsaPatterns();
  readonly classes = new Map<string, AsaInspectClass>();
  readonly maps = new Map<string, AsaInspectMap>();
  private nextId = FIRST_CLASS_ID;

  restoreDefaults(): void {
    this.clear();
    this.maps.set(DEFAULT_ESMTP_MAP, this.untouchedDefault());
  }

  clear(): void {
    this.patterns.clear();
    this.classes.clear();
    this.maps.clear();
    this.nextId = FIRST_CLASS_ID;
  }

  private untouchedDefault(): AsaInspectMap {
    const map = emptyInspectMap('esmtp', DEFAULT_ESMTP_MAP) as EsmtpInspectMap;
    map.description = 'Default ESMTP policy-map';
    map.parameters.masksBanner = true;
    map.entries = DEFAULT_ESMTP_ENTRIES.map(([words, action], id) => ({ id, subject: { kind: 'match', line: this.parseLine('esmtp', WordCursor.of(words)) }, action }));
    return map;
  }

  parseLine(application: InspectedApplication, words: WordCursor): MatchLine {
    const negated = words.accept('not');
    const criterion = PARSERS[application](words, this.patterns);
    words.finish();
    return { negated, criterion };
  }

  openClass(application: InspectedApplication, name: string, matchesAll: boolean): AsaInspectClass {
    const opened = { id: this.nextId++, name, application, matchesAll, lines: [] };
    this.classes.set(name, opened);
    return opened;
  }

  openPatternClass(name: string): void { this.patterns.classes.set(name, { id: this.nextId++, name, regexes: [] }); }

  openMap(application: InspectedApplication, name: string): AsaInspectMap {
    const map = this.maps.get(name) ?? emptyInspectMap(application, name);
    this.maps.set(name, map);
    return map;
  }

  entryOf(map: AsaInspectMap, subject: EntrySubject): InspectEntry {
    const known = map.entries.find((each) => sameSubject(each.subject, subject));
    if (known !== undefined) return known;
    const id = subject.kind === 'class' ? this.classes.get(subject.name)!.id : this.nextId++;
    const added = { id, subject };
    map.entries.push(added);
    return added;
  }

  act(map: AsaInspectMap, { id, subject }: InspectEntry, action: InspectAction | undefined): InspectEntry {
    const next: InspectEntry = { id, subject, ...(action === undefined ? {} : { action }) };
    map.entries = map.entries.map((each) => (sameSubject(each.subject, subject) ? next : each));
    return next;
  }

  classIsUsed(name: string): boolean { return [...this.maps.values()].some(({ entries }) => entries.some(({ subject }) => subject.kind === 'class' && subject.name === name)); }

  patternIsUsed(name: string, classed: boolean): boolean {
    const uses = ({ criterion }: MatchLine): boolean => criterion.patterns.some((each) => each.name === name && each.classed === classed);
    return (!classed && this.patterns.belongsToClass(name))
      || [...this.classes.values()].some(({ lines }) => lines.some(uses))
      || [...this.maps.values()].some(({ entries }) => entries.some(({ subject }) => subject.kind === 'match' && uses(subject.line)));
  }

  inspector(application: InspectedApplication, name: string | undefined, strict: boolean): (context: Omit<InspectorContext, 'patterns' | 'classes'>) => StreamInspector {
    const known = this.maps.get(name ?? (application === 'esmtp' ? DEFAULT_ESMTP_MAP : ''));
    const map = known === undefined ? undefined : snapshotOf(known);
    const classes = new Map([...this.classes].map(([key, each]) => [key, { ...each, lines: [...each.lines] }]));
    return (journal) => {
      const context = { ...journal, patterns: this.patterns, classes };
      switch (application) {
        case 'http': return new HttpInspector(context, map as HttpInspectMap | undefined);
        case 'ftp': return new FtpInspector(context, strict, map as FtpInspectMap | undefined);
        default: return new EsmtpInspector(context, (map ?? emptyInspectMap('esmtp', '')) as EsmtpInspectMap);
      }
    };
  }

  classLines(name: string): string[] {
    const patterns = this.patterns.classes.get(name);
    if (patterns !== undefined) return [`class-map type regex match-any ${name}`, ...this.described(patterns.description), ...patterns.regexes.map((each) => ` match regex ${each}`)];
    const { application, matchesAll, description, lines } = this.classes.get(name)!;
    return [`class-map type inspect ${application} match-${matchesAll ? 'all' : 'any'} ${name}`, ...this.described(description), ...lines.map((line) => ` ${renderMatch(line)}`)];
  }

  mapLines(everything: boolean): string[] {
    return [...this.maps.values()].flatMap((map) => {
      const lines = this.linesOf(map, everything);
      return map.name === DEFAULT_ESMTP_MAP && !everything && lines.join('\n') === this.linesOf(this.untouchedDefault(), false).join('\n') ? [] : lines;
    });
  }

  private described(text: string | undefined): string[] { return text === undefined ? [] : [` description ${text}`]; }

  private linesOf(map: AsaInspectMap, everything: boolean): string[] {
    return [
      `policy-map type inspect ${map.application} ${map.name}`, ...this.described(map.description), ' parameters', ...this.parameterLines(map, everything).map((line) => `  ${line}`),
      ...map.entries.flatMap(({ subject, action }) => [` ${renderSubject(subject)}`, ...(action === undefined ? [] : actionLines(action).map((line) => `  ${line}`))]),
    ];
  }

  private parameterLines(map: AsaInspectMap, everything: boolean): string[] {
    const stated = (set: boolean, line: string, usual = false): string[] => (set !== usual || everything ? [`${set ? '' : 'no '}${line}`] : []);
    switch (map.application) {
      case 'http': {
        const { bodyMaximum, violation, spoof } = map.parameters;
        return [
          ...(bodyMaximum === undefined ? [] : [`body-match-maximum ${bodyMaximum}`]),
          ...(violation === undefined ? [] : [`protocol-violation action ${renderAction(violation)}`]),
          ...(spoof === undefined ? [] : [`spoof-server ${spoof}`]),
        ];
      }
      case 'ftp': return [...stated(map.parameters.masksBanner, 'mask-banner'), ...stated(map.parameters.masksSystem, 'mask-syst-reply', true)];
      default: {
        const { relay, masksBanner, special, allowsTls, logsTls } = map.parameters;
        return [
          ...stated(masksBanner, 'mask-banner'),
          ...(relay === undefined ? stated(false, 'mail-relay') : [`mail-relay ${relay.domain} action ${renderAction(relay.action)}`]),
          ...(special === undefined ? stated(false, 'special-character') : [`special-character action ${renderAction(special)}`]),
          ...(logsTls && allowsTls ? ['allow-tls action log'] : stated(allowsTls, 'allow-tls', true)),
        ];
      }
    }
  }

  statisticLines(application: InspectedApplication, name: string | undefined, tally: InspectTally): string[] {
    const map = this.maps.get(name ?? (application === 'esmtp' ? DEFAULT_ESMTP_MAP : ''));
    return [
      ...(application === 'http' ? ['        protocol violations', `          ${[map?.application === 'http' && map.parameters.violation !== undefined ? renderAction(map.parameters.violation) : '', `packet ${tally.violations}`].filter(Boolean).join(', ')}`] : []),
      ...(map?.application === 'esmtp' && map.parameters.masksBanner ? [`        mask-banner, count ${tally.banners}`] : []),
      ...(map?.entries ?? []).flatMap(({ subject, action }) => {
        const met = `          ${[action === undefined ? '' : renderAction(action), `packet ${tally.entries.get(subject) ?? 0}`].filter(Boolean).join(', ')}`;
        const known = subject.kind === 'class' ? this.classes.get(subject.name) : undefined;
        if (known === undefined) return [`        ${renderSubject(subject)}`, met];
        return [
          `        class ${known.name}${known.matchesAll ? '' : ' (match-any)'}`,
          ...(known.matchesAll ? [] : known.lines.map((line) => `          Match: ${renderMatch(line).replace(/^match /, '')}, ${tally.lines.get(line) ?? 0} packets`)), met,
        ];
      }),
    ];
  }
}
