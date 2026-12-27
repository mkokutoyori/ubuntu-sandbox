import { children, integerValue, oidValue, parseDer, TAG, type DerNode } from '../der/Asn1';
import { EXTENSION_OID, type CertificateFacts } from './CertificateFacts';

export const ANY_POLICY = '2.5.29.32.0';

export interface PolicyRules {
  readonly explicit: boolean;
  readonly inhibitAny: boolean;
  readonly inhibitMapping: boolean;
  readonly accepted: readonly string[];
}

export interface PolicyNode {
  readonly policy: string;
  readonly critical: boolean;
  readonly qualifiers: DerNode | null;
}

export interface PolicyOutcome {
  readonly verdict: 'valid' | 'invalid' | 'failure';
  readonly explicit: boolean;
  readonly authority: readonly PolicyNode[] | null;
  readonly user: readonly PolicyNode[] | null;
}

interface PolicyData extends PolicyNode {
  mapped: boolean;
  mappedFromAny: boolean;
  readonly expected: string[];
}

interface PolicyFacts {
  readonly any: PolicyData | null;
  readonly data: readonly PolicyData[] | null;
  readonly anySkip: number | null;
  readonly explicitSkip: number | null;
  readonly mappingSkip: number | null;
}

interface TreeNode {
  readonly data: PolicyData;
  readonly parent: TreeNode | null;
  children: number;
}

interface TreeLevel {
  readonly facts: PolicyFacts | null;
  readonly inhibitAny: boolean;
  readonly inhibitMapping: boolean;
  nodes: TreeNode[];
  any: TreeNode | null;
}

const policyData = (policy: string, critical: boolean, qualifiers: DerNode | null = null): PolicyData =>
  ({ policy, critical, qualifiers, mapped: false, mappedFromAny: false, expected: [] });

const CACHE = new WeakMap<CertificateFacts, PolicyFacts | 'invalid'>();

function skipCount(node: DerNode | undefined): number | null {
  if (node === undefined) return null;
  const value = Number(integerValue({ ...node, tag: TAG.INTEGER }));
  if (value < 0) throw new Error('negative skip count');
  return value;
}

function readPolicies(facts: CertificateFacts): PolicyFacts {
  const extension = (oid: string): { readonly value: DerNode; readonly critical: boolean } | null => {
    const found = facts.extensions.filter((candidate) => candidate.oid === oid);
    if (found.length > 1) throw new Error('duplicate extension');
    return found.length === 0 ? null : { value: parseDer(found[0].value), critical: found[0].critical };
  };
  const constraints = extension(EXTENSION_OID.policyConstraints);
  const limits = constraints === null ? [] : children(constraints.value);
  if (constraints !== null && limits.length === 0) throw new Error('empty policy constraints');
  const limit = (number: number): number | null => skipCount(limits.find((node) => (node.tag & 0x1f) === number));
  const [explicitSkip, mappingSkip] = [limit(0), limit(1)];
  const policies = extension(EXTENSION_OID.certificatePolicies);
  if (policies === null) return { any: null, data: null, anySkip: null, explicitSkip, mappingSkip };
  const all = children(policies.value).map((entry) => {
    const [identifier, qualifiers] = children(entry);
    return policyData(oidValue(identifier), policies.critical, qualifiers ?? null);
  });
  if (new Set(all.map(({ policy }) => policy)).size !== all.length) throw new Error('duplicate policy');
  const any = all.find(({ policy }) => policy === ANY_POLICY) ?? null;
  const data = all.filter(({ policy }) => policy !== ANY_POLICY);
  const mappings = extension(EXTENSION_OID.policyMappings);
  if (mappings !== null) applyMappings(mappings.value, data, any);
  return { any, data, anySkip: skipCount(extension(EXTENSION_OID.inhibitAnyPolicy)?.value), explicitSkip, mappingSkip };
}

function applyMappings(mappings: DerNode, data: PolicyData[], any: PolicyData | null): void {
  const pairs = children(mappings).map((mapping) => children(mapping).map(oidValue));
  if (pairs.length === 0 || pairs.some((pair) => pair.includes(ANY_POLICY))) throw new Error('invalid policy mapping');
  for (const [issuerPolicy, subjectPolicy] of pairs) {
    let mapped = data.find(({ policy }) => policy === issuerPolicy);
    if (mapped === undefined) {
      if (any === null) continue;
      mapped = policyData(issuerPolicy, any.critical, any.qualifiers);
      mapped.mappedFromAny = true;
      data.push(mapped);
    } else mapped.mapped = true;
    mapped.expected.push(subjectPolicy);
  }
}

function policyFacts(facts: CertificateFacts): PolicyFacts | 'invalid' {
  const known = CACHE.get(facts);
  if (known !== undefined) return known;
  let read: PolicyFacts | 'invalid';
  try { read = readPolicies(facts); } catch { read = 'invalid'; }
  CACHE.set(facts, read);
  return read;
}

export const hasInvalidPolicy = (facts: CertificateFacts): boolean => policyFacts(facts) === 'invalid';

const lowered = (skip: number | null, current: number): number => (skip !== null && skip < current ? skip : current);

function levelsOf(chain: readonly CertificateFacts[], policies: readonly PolicyFacts[], rules: PolicyRules): TreeLevel[] {
  const root: TreeLevel = { facts: null, inhibitAny: false, inhibitMapping: false, nodes: [], any: null };
  addNode(root, policyData(ANY_POLICY, false), null);
  const levels = [root];
  let anySkip = rules.inhibitAny ? 0 : chain.length;
  let mappingSkip = rules.inhibitMapping ? 0 : chain.length;
  for (let index = chain.length - 2; index >= 0; index--) {
    const facts = policies[index];
    const { selfIssued } = chain[index];
    const inhibitAny = facts.any === null || (anySkip === 0 && (!selfIssued || index === 0));
    if (anySkip > 0) anySkip = lowered(facts.anySkip, selfIssued ? anySkip : anySkip - 1);
    const inhibitMapping = mappingSkip === 0;
    if (mappingSkip > 0) mappingSkip = lowered(facts.mappingSkip, selfIssued ? mappingSkip : mappingSkip - 1);
    levels.push({ facts, inhibitAny, inhibitMapping, nodes: [], any: null });
  }
  return levels;
}

function addNode(level: TreeLevel, data: PolicyData, parent: TreeNode | null): void {
  const node: TreeNode = { data, parent, children: 0 };
  if (data.policy === ANY_POLICY) level.any = node;
  else level.nodes.push(node);
  if (parent !== null) parent.children++;
}

const isMapped = (data: PolicyData): boolean => data.mapped || data.mappedFromAny;

function nodeAccepts(level: TreeLevel, node: TreeNode, policy: string): boolean {
  return level.inhibitMapping || !isMapped(node.data) ? node.data.policy === policy : node.data.expected.includes(policy);
}

function linkMatching(previous: TreeLevel, level: TreeLevel, data: PolicyData): void {
  const parents = previous.nodes.filter((node) => nodeAccepts(previous, node, data.policy));
  for (const parent of parents) addNode(level, data, parent);
  if (parents.length === 0 && previous.any !== null) addNode(level, data, previous.any);
}

function linkAny(previous: TreeLevel, level: TreeLevel, any: PolicyData): void {
  const add = (policy: string, parent: TreeNode): void => addNode(level, policyData(policy, parent.data.critical, any.qualifiers), parent);
  for (const node of previous.nodes) {
    if (previous.inhibitMapping || !node.data.mapped) {
      if (node.children === 0) add(node.data.policy, node);
    } else if (node.children !== node.data.expected.length) {
      for (const policy of node.data.expected) {
        if (!level.nodes.some((candidate) => candidate.parent === node && candidate.data.policy === policy)) add(policy, node);
      }
    }
  }
  if (previous.any !== null) addNode(level, any, previous.any);
}

function prune(levels: readonly TreeLevel[], last: number): boolean {
  const removeWhere = (level: TreeLevel, removed: (node: TreeNode) => boolean): void => {
    level.nodes = [...level.nodes].reverse().filter((node) => {
      if (!removed(node)) return true;
      if (node.parent !== null) node.parent.children--;
      return false;
    }).reverse();
  };
  if (levels[last].inhibitMapping) removeWhere(levels[last], (node) => isMapped(node.data));
  for (let index = last - 1; index >= 0; index--) {
    const level = levels[index];
    removeWhere(level, (node) => node.children === 0);
    if (level.any !== null && level.any.children === 0) {
      if (level.any.parent !== null) level.any.parent.children--;
      level.any = null;
    }
  }
  return levels[0].any !== null;
}

function authorityPolicies(levels: readonly TreeLevel[]): { readonly authority: TreeNode[]; readonly candidates: TreeNode[] } {
  const unique = (nodes: readonly TreeNode[]): TreeNode[] =>
    nodes.filter((node, index) => nodes.findIndex((other) => other.data.policy === node.data.policy) === index);
  const found: TreeNode[] = [];
  for (let index = 1; index < levels.length && levels[index - 1].any !== null; index++) {
    found.push(...levels[index].nodes.filter((node) => node.parent === levels[index - 1].any));
  }
  const candidates = unique(found);
  const last = levels[levels.length - 1].any;
  return { authority: last === null ? candidates : [last], candidates };
}

function userPolicies(accepted: readonly string[], candidates: readonly TreeNode[], any: TreeNode | null): PolicyNode[] {
  return accepted.flatMap((policy) => {
    const node = candidates.find((candidate) => candidate.data.policy === policy);
    if (node !== undefined) return [node.data];
    return any === null ? [] : [policyData(policy, any.data.critical, any.data.qualifiers)];
  });
}

export function evaluatePolicies(chain: readonly CertificateFacts[], rules: PolicyRules): PolicyOutcome {
  const outcome = (verdict: PolicyOutcome['verdict'], explicit: boolean, authority: readonly PolicyNode[] | null = null, user: readonly PolicyNode[] | null = null): PolicyOutcome =>
    ({ verdict, explicit, authority, user: user === null || user.length === 0 ? null : user });
  if (chain.length === 1) return outcome('valid', false);
  const policies: PolicyFacts[] = [];
  let explicitSkip = rules.explicit ? 0 : chain.length;
  let empty = false;
  for (let index = chain.length - 2; index >= 0 && (explicitSkip > 0 || !empty); index--) {
    const facts = policyFacts(chain[index]);
    if (facts === 'invalid') return outcome('invalid', false);
    policies[index] = facts;
    if (facts.data === null) empty = true;
    if (explicitSkip > 0) explicitSkip = lowered(facts.explicitSkip, chain[index].selfIssued ? explicitSkip : explicitSkip - 1);
  }
  const explicit = explicitSkip === 0;
  if (empty) return outcome(explicit ? 'failure' : 'valid', explicit);
  const levels = levelsOf(chain, policies, rules);
  for (let index = 1; index < levels.length; index++) {
    const [previous, level] = [levels[index - 1], levels[index]];
    for (const data of level.facts?.data ?? []) linkMatching(previous, level, data);
    if (!level.inhibitAny && level.facts?.any) linkAny(previous, level, level.facts.any);
    if (!prune(levels, index)) return outcome(explicit ? 'failure' : 'valid', explicit);
  }
  const { authority, candidates } = authorityPolicies(levels);
  const any = levels[levels.length - 1].any;
  const unrestricted = rules.accepted.length === 0 || rules.accepted.includes(ANY_POLICY);
  const user = unrestricted ? null : userPolicies(rules.accepted, candidates, any);
  const chosen = rules.accepted.includes(ANY_POLICY) ? authority.map(({ data }) => data) : user;
  return outcome(explicit && (chosen === null || chosen.length === 0) ? 'failure' : 'valid', explicit, authority.map(({ data }) => data), chosen);
}
