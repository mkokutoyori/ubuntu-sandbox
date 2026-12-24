import type { PcrePattern } from '../regex/PcrePattern';
import {
  describeAttributes, describeRestriction, RULE_PREFIX, type AttributeSet, type RuleType,
} from './AideAttributes';
import type { AideEntry } from './AideEntry';
import type { AideLog, ConfigPlace } from './AideLog';

export interface AideRule {
  readonly type: RuleType;
  readonly pattern: PcrePattern;
  readonly kinds: ReadonlySet<string>;
  readonly attributes: AttributeSet;
  readonly place: ConfigPlace;
}

export type NodeStatus = 'added' | 'removed' | 'changed';

export class RuleTreeNode {
  readonly children: RuleTreeNode[] = [];
  readonly rules: Readonly<Record<RuleType, AideRule[]>> = { selective: [], equal: [], negative: [] };
  readonly status = new Set<NodeStatus>();
  inOld = false;
  inNew = false;
  visited = false;
  movedIn = false;
  movedOut = false;
  newAllowed = false;
  removalAllowed = false;
  changed: AttributeSet = 0n;
  oldEntry: AideEntry | null = null;
  newEntry: AideEntry | null = null;

  constructor(readonly path: string, readonly parent: RuleTreeNode | null) {}

  get hasRules(): boolean {
    return this.rules.selective.length + this.rules.equal.length + this.rules.negative.length > 0;
  }

  *walk(): Generator<RuleTreeNode> {
    yield this;
    for (const child of this.children) yield* child.walk();
  }
}

export interface Verdict {
  readonly match: 'selective' | 'equal' | null;
  readonly rule: AideRule | null;
}

type ListVerdict = 'none' | 'partial' | 'restricted' | 'match';

export const describeRule = (rule: AideRule): string => {
  const attributes = rule.type === 'negative' ? '' : ` ${describeAttributes(rule.attributes)}`;
  return `'${RULE_PREFIX[rule.type]}${rule.pattern.source} ${describeRestriction(rule.kinds)}${attributes}' (${origin(rule)})`;
};

const origin = (rule: AideRule): string => `${rule.place.file}:${rule.place.number}: '${rule.place.text ?? ''}'`;

const TRUNCATING = new Set(['(', '^', '$', '?', '*', '[']);

export function literalDirectory(pattern: string): string {
  let directory = '/';
  let lastSlash = 1;
  for (let at = 1; at < pattern.length; at++) {
    const character = pattern[at];
    if (character === '/') lastSlash = directory.length;
    if (TRUNCATING.has(character)) break;
    directory += character === '\\' ? pattern[++at] ?? '' : character;
  }
  return directory.slice(0, lastSlash);
}

export function parentDirectory(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash <= 0 ? '/' : path.slice(0, slash);
}

interface Search {
  readonly path: string;
  readonly kind: string;
  rule: AideRule | null;
  matched: 'selective' | 'equal' | null;
  started: boolean;
}

export class RuleTree {
  readonly root = new RuleTreeNode('/', null);
  private readonly nodes = new Map<string, RuleTreeNode>([['/', this.root]]);

  constructor(private readonly log: AideLog) {}

  nodeAt(path: string): RuleTreeNode | null {
    return this.nodes.get(path) ?? null;
  }

  ensureNode(path: string): RuleTreeNode {
    const known = this.nodes.get(path);
    if (known !== undefined) return known;
    const parent = this.ensureNode(parentDirectory(path));
    const node = new RuleTreeNode(path, parent);
    const following = parent.children.findIndex((child) => child.path > path);
    parent.children.splice(following < 0 ? parent.children.length : following, 0, node);
    this.nodes.set(path, node);
    return node;
  }

  add(rule: AideRule): RuleTreeNode {
    const node = this.ensureNode(literalDirectory(rule.pattern.source));
    node.rules[rule.type].push(rule);
    return node;
  }

  describe(): void {
    const show = (node: RuleTreeNode, depth: number): void => {
      this.log.message('rule', `${(depth === 0 ? '\u250c' : '\u251d').padEnd(Math.max(1, depth - 2))} ${node.path}:`);
      const bar = '\u2502'.padEnd(Math.max(1, depth));
      for (const type of ['equal', 'selective', 'negative'] as const) {
        for (const rule of node.rules[type]) this.log.message('rule', `${bar}  ${describeRule(rule)}`);
      }
      for (const child of node.children) show(child, depth + 2);
    };
    show(this.root, 0);
    this.log.message('rule', '\u2514');
  }

  check(path: string, kind: string): Verdict {
    this.log.message('rule', `\u2502 check '${path}'`);
    let parent = parentDirectory(path);
    let started = false;
    let node = this.nodeAt(parent);
    while (node === null) {
      started = true;
      parent = parentDirectory(parent);
      node = this.nodeAt(parent);
    }
    const search: Search = { path, kind, rule: null, matched: null, started };
    const kept = this.climb(node, search, 0);
    if (!kept) {
      this.log.message('rule', `\u2534 do NOT add '${path}' to the tree`);
      return { match: null, rule: search.rule };
    }
    this.log.message('rule', `\u2534 ADD '${path}' to the tree (attr: '${describeAttributes((search.rule as AideRule).attributes)}')`);
    this.ensureNode(path);
    return { match: search.matched, rule: search.rule };
  }

  private climb(node: RuleTreeNode | null, search: Search, depth: number): boolean {
    if (node === null) return search.matched !== null;
    if (!node.hasRules) {
      search.started = true;
      return this.climb(node.parent, search, depth);
    }
    const note = (text: string): void => this.log.message('rule', `\u2502 ${' '.padStart(Math.max(1, depth))}${text}`);
    const topLevel = !search.started;
    search.started = true;
    if (!topLevel) note(`node: '${node.path}' skip equal list (reason: not on top level)`);
    else this.tryPositive(node, search, 'equal', depth, note);
    if (search.matched !== null) note(`node: '${node.path}': skip selective list (reason: previous positive match)`);
    else this.tryPositive(node, search, 'selective', depth, note);
    if (!this.climb(node.parent, search, depth + 2)) {
      note(`node: '${node.path}': skip negative list (reason: no previous positive match)`);
      return false;
    }
    if (node.rules.negative.length === 0) {
      note(`node: '${node.path}': skip negative list (reason: list is empty)`);
      return true;
    }
    return !this.isExcluded(node, search, depth, note);
  }

  private tryPositive(node: RuleTreeNode, search: Search, type: 'equal' | 'selective', depth: number, note: (text: string) => void): void {
    if (node.rules[type].length === 0) {
      note(`node: '${node.path}': skip ${type} list (reason: list is empty)`);
      return;
    }
    note(`node: '${node.path}': check ${type} list`);
    const verdict = this.checkList(node.rules[type], search.path, search.kind, search, depth, false);
    if (verdict === 'match' || verdict === 'restricted') {
      note(`${type} match for '${search.path}' (node: '${node.path}')`);
      search.matched = type;
    } else if (verdict === 'partial' && search.kind === 'd') {
      this.ensureNode(search.path);
    }
  }

  private isExcluded(node: RuleTreeNode, search: Search, depth: number, note: (text: string) => void): boolean {
    note(`node: '${node.path}': check negative list (reason: previous positive match)`);
    let directory = parentDirectory(search.path);
    for (; directory > node.path; directory = parentDirectory(directory)) {
      note(`  check parent directory '${directory}' (unrestricted rules only)`);
      if (this.checkList(node.rules.negative, directory, 'd', search, depth + 4, true) === 'match') {
        note(`negative match for parent directory '${directory}'`);
        note(`node: '${node.path}': skip checking file '${search.path}' (reason: negative match for a parent directory)`);
        return true;
      }
    }
    note(`  check file '${search.path}'`);
    const verdict = this.checkList(node.rules.negative, search.path, search.kind, search, depth + 2, false);
    if (verdict !== 'match' && verdict !== 'restricted') return false;
    if (verdict === 'restricted' && search.kind === 'd') this.ensureNode(search.path);
    note(`negative match for '${search.path}' (node: '${node.path}')`);
    return true;
  }

  private checkList(rules: readonly AideRule[], path: string, kind: string, search: Search, depth: number, unrestrictedOnly: boolean): ListVerdict {
    let verdict: ListVerdict = 'none';
    const indent = ' '.padStart(depth + 2);
    const note = (border: string, rule: AideRule, text: string): void => {
      if (this.log.reports('rule')) this.log.message('rule', `${border} ${indent}'${path}' ${text} of ${rule.type} rule (${origin(rule)})`);
    };
    for (const rule of rules) {
      if (unrestrictedOnly && rule.kinds.size > 0) {
        this.log.message('rule', `\u2502 ${indent}skip restricted '${describeRestriction(rule.kinds)}' rule as requested (${origin(rule)})`);
        continue;
      }
      const matched = rule.pattern.matchAtStart(path);
      if (matched === 'none') {
        note('\u2502', rule, `does not match regex '${rule.pattern.source}'`);
      } else if (matched === 'partial') {
        note('\u2502', rule, `partially matches regex '${rule.pattern.source}'`);
        verdict = 'partial';
      } else if (rule.kinds.size > 0 && !rule.kinds.has(kind)) {
        note('\u2502', rule, `does not match restriction '${describeRestriction(rule.kinds)}'`);
        verdict = 'partial';
      } else {
        search.rule = rule;
        note('\u251d', rule, `matches regex '${rule.pattern.source}' and restriction '${describeRestriction(rule.kinds)}'`);
        return rule.kinds.size > 0 ? 'restricted' : 'match';
      }
    }
    return verdict;
  }
}
