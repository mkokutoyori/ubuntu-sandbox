import type { AsaInspectPolicyHost, AsaParameterSwitch } from '@/cli/vendors/asa/asaInspectPolicyFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { WordCursor } from '../acl/WordCursor';
import { ASA_INVALID_INPUT, asaClassMapInUse } from '../AsaMessages';
import { DEFAULT_ESMTP_MAP, sameSubject, type AsaInspectPolicies } from '../mpf/inspection/AsaInspectPolicies';
import type { AsaRegexClass } from '../mpf/inspection/AsaPatterns';
import { compileAsaRegex, REGEX_LIMIT } from '../mpf/inspection/AsaRegex';
import { keywordOf, LONGEST_COUNT, renderMatch, wholeNumber, type AsaInspectClass, type InspectedApplication, type MatchLine } from '../mpf/inspection/InspectCriteria';
import { renderAction, type AsaInspectMap, type EntrySubject, type EsmtpInspectMap, type HttpInspectMap, type InspectAction, type InspectEntry } from '../mpf/inspection/InspectPolicy';
import type { AsaModeControl } from './AsaAccessCommands';
import { DESCRIPTION_LIMIT, MAXIMUM_CLASS_MAPS, NAME_LIMIT, RESERVED_NAME } from './AsaServicePolicyCommands';

const LONGEST_SPOOF = 82;
const REGEX_MATCHED = 'INFO: Regular expression match succeeded.';
const REGEX_MISSED = 'INFO: Regular expression match failed.';
const MASKABLE = ['ehlo-reply-parameter', 'cmd verb'];

const CLOSINGS: Readonly<Record<InspectedApplication, readonly NonNullable<InspectAction['closes']>[]>> = {
  http: ['drop-connection', 'reset'], esmtp: ['drop-connection', 'reset'], ftp: ['reset'],
};

const quotedWords = (text: string): readonly string[] => (text.match(/"[^"]*"|\S+/g) ?? []).map((each) => each.replace(/^"(.*)"$/, '$1'));

export class AsaInspectPolicyCommands implements AsaInspectPolicyHost {
  private patternClass?: AsaRegexClass;
  private inspectClass?: AsaInspectClass;
  private map?: AsaInspectMap;
  private entry?: InspectEntry;

  constructor(private readonly fw: AsaFirewall, private readonly modes: AsaModeControl) {}

  private get store(): AsaInspectPolicies { return this.fw.servicePolicies().applications; }

  regex(name: string, text: string): string {
    const typed = text.replace(/^"(.*)"$/, '$1');
    if (name.length > NAME_LIMIT || typed.length > REGEX_LIMIT || (typed === text && /\s/.test(text))) return ASA_INVALID_INPUT;
    return this.store.patterns.define(name, text) ? '' : ASA_INVALID_INPUT;
  }

  forgetRegex(name: string): string {
    if (!this.store.patterns.has(name) || this.store.patternIsUsed(name, false)) return ASA_INVALID_INPUT;
    this.store.patterns.forget(name);
    return '';
  }

  testRegex(text: string): string {
    const [input, pattern, ...others] = quotedWords(text);
    const expression = pattern === undefined || others.length > 0 || pattern.length > REGEX_LIMIT ? undefined : compileAsaRegex(pattern);
    if (expression === undefined) return ASA_INVALID_INPUT;
    return expression.test(input) ? REGEX_MATCHED : REGEX_MISSED;
  }

  openPatternClass(name: string): string {
    const known = this.store.patterns.classes.get(name);
    if (known === undefined && !this.claimClass(name)) return ASA_INVALID_INPUT;
    if (known === undefined) this.store.openPatternClass(name);
    this.forgetSelection();
    this.patternClass = this.store.patterns.classes.get(name);
    this.modes.enter('config-cmap-regex');
    return '';
  }

  openInspectClass(application: InspectedApplication, text: string): string {
    const words = WordCursor.of(text);
    const typed = keywordOf(['match-all', 'match-any'] as const)(words.peek() ?? '');
    if (typed !== undefined) words.take();
    const name = words.take();
    words.finish();
    const matchesAll = typed !== 'match-any';
    const known = this.store.classes.get(name);
    if (known !== undefined && (known.application !== application || (typed !== undefined && known.matchesAll !== matchesAll))) return ASA_INVALID_INPUT;
    if (known === undefined && !this.claimClass(name)) return ASA_INVALID_INPUT;
    this.forgetSelection();
    this.inspectClass = known ?? this.store.openClass(application, name, matchesAll);
    this.modes.enter(`config-cmap-${application}`);
    return '';
  }

  private claimClass(name: string): boolean {
    const policies = this.fw.servicePolicies();
    if (name.length > NAME_LIMIT || RESERVED_NAME.test(name) || policies.nameIsTaken(name) || policies.classCount >= MAXIMUM_CLASS_MAPS) return false;
    policies.claimClassName(name);
    return true;
  }

  removePatternClass(name: string): string { return this.store.patterns.classes.has(name) ? this.removeClass(name) : ASA_INVALID_INPUT; }

  removeInspectClass(application: InspectedApplication, text: string): string {
    const name = text.split(/\s+/).slice(-1)[0];
    return this.store.classes.get(name)?.application === application ? this.removeClass(name) : ASA_INVALID_INPUT;
  }

  private removeClass(name: string): string {
    const policies = this.fw.servicePolicies();
    if (policies.classIsReferenced(name)) return asaClassMapInUse(name);
    policies.dropClass(name);
    return '';
  }

  matchPattern(name: string, present: boolean): string {
    const { regexes } = this.patternClass!;
    const at = regexes.indexOf(name);
    if (present ? !this.store.patterns.has(name) : at < 0) return ASA_INVALID_INPUT;
    if (!present) regexes.splice(at, 1);
    else if (at < 0) regexes.push(name);
    return '';
  }

  matchInClass(text: string, present: boolean): string {
    const { application, lines } = this.inspectClass!;
    const line = this.store.parseLine(application, WordCursor.of(text));
    const at = lines.findIndex((each) => renderMatch(each) === renderMatch(line));
    if (!present) {
      if (at < 0) return ASA_INVALID_INPUT;
      lines.splice(at, 1);
      return '';
    }
    if (at >= 0) return '';
    if (application === 'ftp' && lines.some(({ criterion }) => criterion.kind === line.criterion.kind)) return ASA_INVALID_INPUT;
    lines.push(line);
    return '';
  }

  describe(text: string | undefined): string {
    if (text !== undefined && text.length > DESCRIPTION_LIMIT) return ASA_INVALID_INPUT;
    const target = this.map ?? this.inspectClass ?? this.patternClass;
    if (target !== undefined) target.description = text;
    return '';
  }

  openMap(application: InspectedApplication, name: string): string {
    const known = this.store.maps.get(name);
    if (known === undefined ? name.length > NAME_LIMIT || RESERVED_NAME.test(name) || this.fw.servicePolicies().policyNameIsTaken(name) : known.application !== application) return ASA_INVALID_INPUT;
    this.forgetSelection();
    this.map = this.store.openMap(application, name);
    this.modes.enter(`config-pmap-${application}`);
    return '';
  }

  removeMap(application: InspectedApplication, name: string): string {
    if (this.store.maps.get(name)?.application !== application || name === DEFAULT_ESMTP_MAP || this.fw.servicePolicies().inspectMapIsUsed(name)) return ASA_INVALID_INPUT;
    this.store.maps.delete(name);
    return '';
  }

  openParameters(): string {
    this.modes.enter(`config-pmap-${this.map!.application}-p`);
    return '';
  }

  matchInMap(text: string, present: boolean): string {
    const line: MatchLine = this.store.parseLine(this.map!.application, WordCursor.of(text));
    return present ? this.select({ kind: 'match', line }) : this.withdraw({ kind: 'match', line });
  }

  classInMap(name: string, present: boolean): string {
    if (this.store.classes.get(name)?.application !== this.map!.application) return ASA_INVALID_INPUT;
    return present ? this.select({ kind: 'class', name }) : this.withdraw({ kind: 'class', name });
  }

  private select(subject: EntrySubject): string {
    this.entry = this.store.entryOf(this.map!, subject);
    this.modes.enter(`config-pmap-${this.map!.application}-c`);
    return '';
  }

  private withdraw(subject: EntrySubject): string {
    const map = this.map!;
    if (!map.entries.some((each) => sameSubject(each.subject, subject))) return ASA_INVALID_INPUT;
    map.entries = map.entries.filter((each) => !sameSubject(each.subject, subject));
    return '';
  }

  act(typed: InspectAction, present: boolean): string {
    const { subject, action } = this.entry!;
    if (!this.allows(subject, typed)) return ASA_INVALID_INPUT;
    if (!present && (action === undefined || (typed.rate === undefined ? renderAction({ ...action, rate: undefined }) !== renderAction(typed) : action.rate !== typed.rate))) return ASA_INVALID_INPUT;
    const kept = typed.rate === undefined ? { rate: action?.rate } : { masks: action?.masks, logs: action?.masks === true ? action.logs : undefined };
    const next: InspectAction = { ...(typed.closes === undefined && (typed.masks === true || typed.rate !== undefined || !present) ? kept : {}), ...(present ? typed : {}) };
    this.entry = this.store.act(this.map!, this.entry!, renderAction(next) === '' ? undefined : next);
    return '';
  }

  private allows(subject: EntrySubject, { closes, masks, rate }: InspectAction): boolean {
    const { application } = this.map!;
    if (closes !== undefined) return CLOSINGS[application].includes(closes);
    if (application === 'ftp') return false;
    if (masks !== true && rate === undefined) return true;
    if (application !== 'esmtp' || subject.kind !== 'match') return false;
    return rate === undefined ? MASKABLE.includes(subject.line.criterion.kind) : subject.line.criterion.kind === 'cmd verb' && rate >= 1 && rate <= LONGEST_COUNT;
  }

  bodyMaximum(text: string | undefined): string {
    const { parameters } = this.map as HttpInspectMap;
    const limit = text === undefined ? undefined : wholeNumber(text);
    if (text !== undefined && limit === undefined) return ASA_INVALID_INPUT;
    parameters.bodyMaximum = limit;
    return '';
  }

  spoofServer(text: string | undefined): string {
    if (text !== undefined && text.length > LONGEST_SPOOF) return ASA_INVALID_INPUT;
    (this.map as HttpInspectMap).parameters.spoof = text;
    return '';
  }

  protocolViolation(text: string | undefined): string {
    (this.map as HttpInspectMap).parameters.violation = text === undefined ? undefined : this.actionTyped(WordCursor.of(text), ['drop-connection', 'reset']);
    return '';
  }

  specialCharacter(text: string | undefined): string {
    (this.map as EsmtpInspectMap).parameters.special = text === undefined ? undefined : this.actionTyped(WordCursor.of(text), ['drop-connection']);
    return '';
  }

  mailRelay(text: string | undefined): string {
    const { parameters } = this.map as EsmtpInspectMap;
    if (text === undefined) { parameters.relay = undefined; return ''; }
    const words = WordCursor.of(text);
    const domain = words.take();
    parameters.relay = { domain, action: this.actionTyped(words, ['drop-connection']) };
    return '';
  }

  private actionTyped(words: WordCursor, closings: readonly NonNullable<InspectAction['closes']>[]): InspectAction {
    words.expect('action');
    const first = words.require(keywordOf([...closings, 'log'] as const));
    const logs = first === 'log' || words.accept('log');
    words.finish();
    return { ...(first === 'log' ? {} : { closes: first }), ...(logs ? { logs } : {}) };
  }

  allowTls(text: string | undefined, present: boolean): string {
    const { parameters } = this.map as EsmtpInspectMap;
    const words = WordCursor.of(text);
    const logs = !words.done();
    if (logs) { words.expect('action'); words.expect('log'); words.finish(); }
    parameters.allowsTls = present || logs;
    parameters.logsTls = present && logs;
    return '';
  }

  switchParameter(which: AsaParameterSwitch, on: boolean): string {
    const { map } = this;
    if (map?.application === 'esmtp') map.parameters.masksBanner = on;
    if (map?.application === 'ftp') map.parameters[which === 'mask-banner' ? 'masksBanner' : 'masksSystem'] = on;
    return '';
  }

  clearRegexes(): void {
    for (const name of this.store.patterns.names()) if (!this.store.patternIsUsed(name, false)) this.store.patterns.forget(name);
  }

  forgetSelection(): void {
    this.patternClass = undefined;
    this.inspectClass = undefined;
    this.map = undefined;
    this.entry = undefined;
  }
}
