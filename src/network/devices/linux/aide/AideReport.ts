import { base64ToBytes, bytesToBase64, bytesToHex, bytesToUtf8 } from '@/crypto/encoding';
import { formatLocalTime } from '../system/SystemInfo';
import {
  ATTRIBUTES, attributeBit, attributeSet, describeAttributes, EVERY_HASH, formatOfMode, HASHES, includesAny, kindOfMode, without,
  type AideAttribute, type AttributeKey, type AttributeSet,
} from './AideAttributes';
import { REPORTED_INODE_FLAGS } from './AideConfigEvaluator';
import { AIDE_VERSION } from './AideDatabase';
import type { AideAcl, AideEntry, AideXattr } from './AideEntry';
import type { NodeStatus, RuleTree, RuleTreeNode } from './AideRuleTree';
import { reportRank, type AideSettings, type ReportLevel, type ReportTarget } from './AideSettings';

const DETAILS_WIDTH = 80;
const NAME_WIDTH = 10;
const COLUMN_WIDTH = Math.floor((DETAILS_WIDTH - (4 + NAME_WIDTH)) / 2);
const RULER = '-'.repeat(51);
const TIME_FORMAT = '%Y-%m-%d %H:%M:%S %z';

const SUMMARY_ORDER: readonly AttributeKey[] = [
  'ftype', 'linkname', 'size', 'bcount', 'perm', 'uid', 'gid', 'atime', 'mtime', 'ctime', 'inode', 'linkcount', 'allhashsums',
  'acl', 'xattrs', 'selinux', 'e2fsattrs', 'capabilities',
];

const FLAGS = attributeSet('e2fsattrs');
const ANY_SIZE = attributeSet('size', 'sizeg');

const FILE_TYPES: Readonly<Record<string, string>> = {
  f: 'File', d: 'Directory', p: 'FIFO', l: 'Link', b: 'Block device', c: 'Character device', s: 'Socket',
};

const DETAIL_ORDER: readonly AttributeKey[] = SUMMARY_ORDER.flatMap((key) =>
  (key === 'allhashsums' ? HASHES.map((hash) => hash.key) : key === 'size' ? ['size' as const, 'sizeg' as const] : [key]));

const attributeOf = (key: AttributeKey): AideAttribute => ATTRIBUTES.find((entry) => entry.key === key) as AideAttribute;

function coveredBy(key: AttributeKey): AttributeSet {
  if (key === 'allhashsums') return EVERY_HASH;
  return key === 'size' ? ANY_SIZE : attributeBit(key);
}

function describePermissions(mode: number): string {
  const kind = kindOfMode(mode);
  const characters = [kind === 'f' || kind === '?' ? '-' : kind];
  for (const shift of [6, 3, 0]) {
    const bits = (mode >> shift) & 7;
    characters.push(bits & 4 ? 'r' : '-', bits & 2 ? 'w' : '-', bits & 1 ? 'x' : '-');
  }
  if (mode & 0o4000) characters[3] = mode & 0o100 ? 's' : 'S';
  if (mode & 0o2000) characters[6] = mode & 0o010 ? 's' : 'l';
  if (mode & 0o1000) characters[9] = mode & 0o001 ? 't' : 'T';
  return characters.join('');
}

function describeInodeFlags(flags: number, ignored: number | null): string {
  return REPORTED_INODE_FLAGS.map(([flag, letter]) => {
    if (ignored !== null && (flag & ignored) !== 0) return ':';
    if ((flag & flags) !== 0) return letter;
    return ignored === null ? '' : '-';
  }).join('');
}

const aclLines = (acl: AideAcl | null): string[] => {
  const lines = (text: string | null | undefined, letter: string): string[] =>
    (text ?? '').split('\n').slice(0, -1).map((line) => `${letter}: ${line}`);
  return [...lines(acl?.access, 'A'), ...lines(acl?.defaults, 'D')];
};

const PRINTABLE_VALUE = /^[0-9a-zA-Z.\-_:;,[\]{}<>()!@#$%^&*|\\/?~]*\0?$/;

function xattrLines(xattrs: readonly AideXattr[] | null): string[] {
  const all = xattrs ?? [];
  const width = String(all.length).length - 1;
  return [`num=${all.length}`, ...all.map(({ name, value }, index) => {
    const number = `[${String(index + 1).padStart(width, '0')}]`;
    const text = bytesToUtf8(value);
    return PRINTABLE_VALUE.test(text) ? `${number} ${name} = ${text.replace(/\0$/, '')}` : `${number} ${name} <=> ${bytesToBase64(value)}`;
  })];
}

interface ReportState {
  readonly target: ReportTarget;
  text: string;
  total: number;
  added: number;
  removed: number;
  changed: number;
}

export interface DatabaseDigest {
  readonly name: string;
  readonly hashes: ReadonlyMap<AttributeKey, string>;
}

export interface ReportSubject {
  readonly initializes: boolean;
  readonly compares: boolean;
  readonly comparesDatabases: boolean;
  readonly startedAtMs: number;
  readonly endedAtMs: number;
  readonly timezone: string | undefined;
  readonly outputDatabase: string | null;
  readonly digests: readonly DatabaseDigest[];
}

export interface RenderedReport {
  readonly target: ReportTarget;
  readonly text: string;
}

export interface ReportResult {
  readonly reports: readonly RenderedReport[];
  readonly exitCode: number;
  readonly counts: { readonly added: number; readonly removed: number; readonly changed: number };
}

export class AideReport {
  private readonly states: ReportState[];

  constructor(private readonly settings: AideSettings, private readonly tree: RuleTree, private readonly subject: ReportSubject) {
    this.states = settings.reports.map((target) => ({ target, text: '', total: 0, added: 0, removed: 0, changed: 0 }));
  }

  generate(): ReportResult {
    for (const node of this.tree.root.walk()) this.count(node);
    this.printHeader();
    this.printListHeader(['added']);
    this.printList(true, ['added']);
    this.printListHeader(['removed']);
    this.printList(true, ['removed']);
    this.printListHeader(['added', 'removed', 'changed']);
    this.printList(true, ['changed']);
    this.printList(false, ['added', 'removed', 'changed']);
    this.printDetails();
    this.printDatabases();
    this.printFooter();
    const some = (key: 'added' | 'removed' | 'changed'): number => Math.max(0, ...this.states.map((state) => state[key]));
    const counts = { added: some('added'), removed: some('removed'), changed: some('changed') };
    const exitCode = this.compares ? (counts.added > 0 ? 1 : 0) + (counts.removed > 0 ? 2 : 0) + (counts.changed > 0 ? 4 : 0) : 0;
    const reports = this.states
      .filter((state) => !state.target.quiet || state.added + state.removed + state.changed > 0)
      .map(({ target, text }) => ({ target, text }));
    return { reports, exitCode, counts };
  }

  private get compares(): boolean {
    return this.subject.compares || this.subject.comparesDatabases;
  }

  private atLeast(level: ReportLevel): ReportState[] {
    return this.states.filter((state) => reportRank(state.target.level) >= reportRank(level));
  }

  private print(level: ReportLevel, text: string): void {
    for (const state of this.atLeast(level)) state.text += text;
  }

  private heading(title: string): string {
    return `\n\n${RULER}\n${title}:\n${RULER}\n`;
  }

  private time(ms: number): string {
    return formatLocalTime(TIME_FORMAT, ms, this.subject.timezone);
  }

  private significant(changed: AttributeSet, before: AideEntry | null, after: AideEntry | null, target: ReportTarget): AttributeSet {
    const onlyIgnoredFlags = includesAny(changed, FLAGS) && before !== null && after !== null
      && ((before.inodeFlags ^ after.inodeFlags) & ~target.ignoredFlags) === 0;
    return onlyIgnoredFlags ? without(changed, FLAGS) : changed;
  }

  private count(node: RuleTreeNode): void {
    if (!node.inOld && !node.inNew) return;
    for (const state of this.states) {
      const { target } = state;
      if (node.inNew) state.total++;
      if (!node.inOld) {
        if ((this.subject.initializes && target.detailedInit) || (this.compares && !node.newAllowed && !node.movedIn)) this.mark(state, node, 'added');
      } else if (!node.inNew) {
        if (!node.removalAllowed && !node.movedOut) this.mark(state, node, 'removed');
      } else if (node.oldEntry !== null && node.newEntry !== null) {
        this.countChanged(state, node, node.oldEntry, node.newEntry);
      }
    }
  }

  private countChanged(state: ReportState, node: RuleTreeNode, before: AideEntry, after: AideEntry): void {
    const { target } = state;
    if (!node.movedIn && !node.movedOut) {
      const kept = without(before.attributes, target.ignoredRemoved);
      const gained = without(after.attributes, target.ignoredAdded);
      if (reportRank(target.level) >= reportRank('list_entries') && kept !== gained) {
        state.text += `Entry ${before.path} in databases has different attributes: ${describeAttributes(gained, kept)}\n`;
      }
      if (this.significant(without(node.changed, target.ignoredChanged), before, after, target) !== 0n) this.mark(state, node, 'changed');
    } else if (!node.newAllowed && !node.movedIn) {
      this.mark(state, node, 'added');
    } else if (!node.removalAllowed && !node.movedOut) {
      this.mark(state, node, 'removed');
    }
  }

  private mark(state: ReportState, node: RuleTreeNode, status: NodeStatus): void {
    state[status]++;
    node.status.add(status);
  }

  private printHeader(): void {
    const { settings, subject } = this;
    this.print('summary', `Start timestamp: ${this.time(subject.startedAtMs)} (AIDE ${AIDE_VERSION})\n`);
    this.print('minimal', 'AIDE');
    if (this.compares) {
      for (const state of this.states) {
        const differs = state.added + state.removed + state.changed > 0;
        state.text += ` found ${differs ? '' : 'NO '}differences between ${subject.compares ? 'database and filesystem' : 'the two databases'}${differs ? '' : '. Looks okay'}!!\n`;
      }
      if (subject.initializes) this.print('summary', `New AIDE database written to ${subject.outputDatabase}\n`);
    } else {
      this.print('minimal', ` initialized database at ${subject.outputDatabase}\n`);
    }
    if (settings.version !== null) this.print('summary', `Config version used: ${settings.version}\n`);
    for (const state of this.states) state.text += this.targetHeader(state);
  }

  private targetHeader(state: ReportState): string {
    const { target } = state;
    const rank = reportRank(target.level);
    const facts: string[] = [];
    if (rank >= reportRank('summary')) {
      if (this.settings.limit !== null) facts.push(`Limit: ${this.settings.limit.source}`);
      if ((this.subject.initializes || this.subject.compares) && this.settings.prefix !== '') facts.push(`Root prefix: ${this.settings.prefix}`);
      if (target.level !== 'changed_attributes') facts.push(`Report level: ${target.level}`);
    }
    let text = facts.length > 0 ? `${facts.join(' | ')}\n` : '';
    if (rank >= reportRank('list_entries')) {
      if (target.ignoredAdded !== 0n) text += `Ignored added attributes: ${describeAttributes(target.ignoredAdded)}\n`;
      if (target.ignoredRemoved !== 0n) text += `Ignored removed attributes: ${describeAttributes(target.ignoredRemoved)}\n`;
      if (target.ignoredChanged !== 0n) text += `Ignored changed attributes: ${describeAttributes(target.ignoredChanged)}\n`;
    }
    if (target.forced !== 0n && rank >= reportRank('changed_attributes')) text += `Forced attributes: ${describeAttributes(target.forced)}\n`;
    if (rank >= reportRank('list_entries') && target.ignoredFlags !== 0) {
      text += `Ignored e2fs attributes: ${describeInodeFlags(target.ignoredFlags, null)}\n`;
    }
    if (rank < reportRank('summary')) return text;
    if (!this.compares || state.added + state.removed + state.changed === 0) return `${text}\nNumber of entries:\t${state.total}`;
    return `${text}\nSummary:\n  Total number of entries:\t${state.total}\n  Added entries:\t\t${state.added}\n`
      + `  Removed entries:\t\t${state.removed}\n  Changed entries:\t\t${state.changed}`;
  }

  private printListHeader(statuses: readonly NodeStatus[]): void {
    const everything = statuses.length === 3;
    for (const state of this.atLeast('list_entries')) {
      const { grouped } = state.target;
      const present = (['added', 'removed', 'changed'] as const).filter((status) => state[status] > 0);
      const title = (names: readonly string[]): string => {
        const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
        return `${list[0].toUpperCase()}${list.slice(1)} entries`;
      };
      if (!grouped && everything && present.length > 0) state.text += this.heading(title(present));
      else if (grouped && !everything && state[statuses[0]] > 0) state.text += this.heading(title(statuses));
      else if (grouped && everything && state.changed > 0) state.text += this.heading(title(['changed']));
    }
  }

  private printList(grouped: boolean, statuses: readonly NodeStatus[]): void {
    for (const state of this.atLeast('list_entries')) {
      const { target } = state;
      if (target.grouped !== grouped || !(this.compares || (this.subject.initializes && target.detailedInit))) continue;
      for (const node of this.tree.root.walk()) {
        if (!statuses.some((status) => node.status.has(status))) continue;
        const changed = without(this.significant(node.changed, node.oldEntry, node.newEntry, target), target.ignoredChanged);
        if (node.changed !== 0n && changed === 0n) continue;
        state.text += target.summarizeChanges ? `\n${this.summary(node, target)}: ` : `\n${this.statusOf(node)}: `;
        state.text += (node.status.has('removed') ? node.oldEntry : node.newEntry)?.path ?? node.path;
      }
    }
  }

  private statusOf(node: RuleTreeNode): NodeStatus {
    if (node.status.has('added')) return 'added';
    return node.status.has('removed') ? 'removed' : 'changed';
  }

  private summary(node: RuleTreeNode, target: ReportTarget): string {
    const status = this.statusOf(node);
    if (status !== 'changed') {
      const entry = status === 'removed' ? node.oldEntry : node.newEntry;
      return kindOfMode(entry?.mode ?? 0) + (status === 'added' ? '+' : '-').repeat(SUMMARY_ORDER.length - 1);
    }
    const before = node.oldEntry as AideEntry;
    const after = node.newEntry as AideEntry;
    return SUMMARY_ORDER.map((key, index) => {
      if (index === 0) return kindOfMode(after.mode);
      const covered = coveredBy(key);
      const removed = without(before.attributes, after.attributes);
      const added = without(after.attributes, before.attributes);
      const kept = before.attributes & after.attributes;
      const shrunk = key === 'size' && includesAny(covered, without(node.changed, target.ignoredRemoved)) && before.size > after.size;
      if (includesAny(covered, node.changed & (target.forced | ~target.ignoredChanged))) return shrunk ? '<' : attributeOf(key).summary;
      if (includesAny(covered, removed & (target.forced | ~target.ignoredRemoved))) return '-';
      if (includesAny(covered, added & (target.forced | ~target.ignoredAdded))) return '+';
      if (includesAny(covered, (removed & target.ignoredRemoved) | (added & target.ignoredAdded) | (kept & target.ignoredChanged))) return ':';
      if (includesAny(covered, kept)) return key === 'size' ? '=' : '.';
      return ' ';
    }).join('');
  }

  private printDetails(): void {
    for (const state of this.states) {
      const rank = reportRank(state.target.level);
      if ((state.changed > 0 && rank >= reportRank('changed_attributes'))
        || (state.added + state.removed > 0 && rank >= reportRank('added_removed_entries'))) {
        state.text += this.heading('Detailed information about changes');
      }
    }
    for (const node of this.tree.root.walk()) {
      if (node.status.has('changed')) this.printEntry('changed_attributes', node.oldEntry, node.newEntry, node.changed, false);
      if (node.status.has('added')) this.printEntry('added_removed_entries', null, node.newEntry, node.newEntry?.attributes ?? 0n, false);
      if (node.status.has('removed')) this.printEntry('added_removed_entries', node.oldEntry, null, node.oldEntry?.attributes ?? 0n, false);
    }
  }

  private printEntry(level: ReportLevel, before: AideEntry | null, after: AideEntry | null, attributes: AttributeSet, always: boolean): void {
    const shown = (after ?? before) as AideEntry;
    const type = formatOfMode(shown.mode) === 0 ? '' : `${FILE_TYPES[kindOfMode(shown.mode)] ?? 'Unknown file type'}: `;
    for (const state of this.states) {
      const { target } = state;
      if (!this.compares && !(this.subject.initializes && target.detailedInit) && !always) continue;
      const both = before !== null && after !== null;
      const added = both ? without(without(after.attributes, before.attributes), target.ignoredAdded) : 0n;
      const removed = both ? without(without(before.attributes, after.attributes), target.ignoredRemoved) : 0n;
      const hidesFlags = !both || ((before.inodeFlags ^ after.inodeFlags) & ~target.ignoredFlags) === 0;
      const changed = without(hidesFlags ? without(attributes, FLAGS) : attributes, target.ignoredChanged);
      const reported = changed === 0n ? 0n : changed | (both ? target.forced : attributes);
      const rank = reportRank(target.level);
      if (rank >= reportRank(level) && changed !== 0n) state.text += `\n${type}${shown.path}\n`;
      for (const key of DETAIL_ORDER) {
        const bit = attributeBit(key);
        const wanted = (includesAny(bit, reported) && rank >= reportRank(level))
          || (reported !== 0n && includesAny(bit, added | removed) && rank >= reportRank('added_removed_attributes'));
        if (wanted) state.text += this.detailLines(attributeOf(key), before, after, target);
      }
    }
  }

  private detailLines(attribute: AideAttribute, before: AideEntry | null, after: AideEntry | null, target: ReportTarget): string {
    const olds = this.valuesOf(attribute.key, before, target);
    const news = this.valuesOf(attribute.key, after, target);
    const width = COLUMN_WIDTH - 1;
    let text = '';
    for (let index = 0; index < Math.max(olds.length, news.length); index++) {
      const old = olds[index] ?? '';
      const fresh = news[index] ?? '';
      for (let part = 0; old.length - COLUMN_WIDTH * part >= 0 || fresh.length - COLUMN_WIDTH * part >= 0; part++) {
        const first = index + part === 0;
        const label = ` ${(first ? attribute.details ?? '' : '').padEnd(NAME_WIDTH)}${first ? ':' : ' '} `;
        const oldPart = old.slice(part * width, (part + 1) * width);
        const newPart = fresh.slice(part * width, (part + 1) * width);
        if (olds.length === 0) text += `${label}${' '.repeat(COLUMN_WIDTH)}  ${newPart}\n`;
        else if (news.length === 0) text += `${label}${oldPart}\n`;
        else text += `${label}${oldPart.padEnd(COLUMN_WIDTH)}| ${newPart}\n`;
      }
    }
    return text;
  }

  private valuesOf(key: AttributeKey, entry: AideEntry | null, target: ReportTarget): string[] {
    if (entry === null || !includesAny(entry.attributes, attributeBit(key))) return [];
    switch (key) {
      case 'acl': return aclLines(entry.acl);
      case 'xattrs': return xattrLines(entry.xattrs);
      case 'ftype': return [FILE_TYPES[kindOfMode(entry.mode)] ?? 'Unknown file type'];
      case 'linkname': return [entry.linkTarget ?? ''];
      case 'size': case 'sizeg': return [String(entry.size)];
      case 'perm': return [describePermissions(entry.mode)];
      case 'atime': case 'mtime': case 'ctime': return [this.time(entry[key] * 1000)];
      case 'bcount': return [String(entry.blocks)];
      case 'uid': return [String(entry.uid)];
      case 'gid': return [String(entry.gid)];
      case 'inode': return [String(entry.inode)];
      case 'linkcount': return [String(entry.linkCount)];
      case 'selinux': return [entry.selinux ?? ''];
      case 'e2fsattrs': return [describeInodeFlags(entry.inodeFlags, target.ignoredFlags)];
      case 'capabilities': return [entry.capabilities ?? ''];
      default: {
        const hash = entry.hashes.get(key) ?? '';
        return [target.base16 ? bytesToHex(base64ToBytes(hash)) : hash];
      }
    }
  }

  private printDatabases(): void {
    if (this.subject.digests.length === 0) return;
    this.print('database_attributes', this.heading('The attributes of the (uncompressed) database(s)'));
    for (const { name, hashes } of this.subject.digests) {
      const entry = { path: name, mode: 0, attributes: attributeSet(...hashes.keys()), hashes, inodeFlags: 0 } as AideEntry;
      this.printEntry('database_attributes', entry, null, entry.attributes, true);
    }
  }

  private printFooter(): void {
    const seconds = Math.floor((this.subject.endedAtMs - this.subject.startedAtMs) / 1000);
    this.print('summary', `\n\nEnd timestamp: ${this.time(this.subject.endedAtMs)} (run time: ${Math.floor(seconds / 60)}m ${seconds % 60}s)\n`);
  }
}
