import { signalNumber } from './SignalNames';
import { PathMatcher, expandVariables, type VariableSet } from './PathPattern';
import type { Condition, ExecTransition, FilePermission, FileRule, MediatedClass, MediationRule, PolicyDocument, PolicyProfile, ProfileMode, ResourceLimit } from './PolicyModel';

export type FileAccess = 'x' | 'w' | 'r' | 'a' | 'c' | 'd' | 'k' | 'm' | 'l';

const GRANTED_BY: Readonly<Record<FilePermission, readonly FileAccess[]>> = {
  r: ['r'], w: ['w', 'a', 'c', 'd'], a: ['a'], x: ['x'], m: ['m'], k: ['k'], l: ['l'],
};

export interface FilePermissions {
  readonly allowed: ReadonlySet<FileAccess>;
  readonly quiet: ReadonlySet<FileAccess>;
  readonly audited: ReadonlySet<FileAccess>;
  readonly exec: ExecTransition | null;
}

export interface AuditedVerdict {
  readonly allowed: boolean;
  readonly quiet: boolean;
  readonly audited: boolean;
}

interface CompiledFileRule {
  readonly rule: FileRule;
  readonly matcher: PathMatcher;
}

interface CompiledMediation {
  readonly rule: MediationRule;
  readonly subject: PathMatcher | null;
  readonly target: PathMatcher | null;
  readonly peers: PathMatcher | null;
  readonly signals: ReadonlySet<number> | null;
}

export class PolicyConflict extends Error {}

const valuesOf = (conditions: readonly Condition[], name: string): readonly string[] | null => {
  const found = conditions.filter((condition) => condition.name === name).flatMap(({ values }) => values);
  return found.length === 0 ? null : found;
};

const sameTransition = (a: ExecTransition | null, b: ExecTransition | null): boolean =>
  a === b || (a !== null && b !== null && a.unsafe === b.unsafe && a.target === b.target && a.steps.join() === b.steps.join());

function verdictOf<T extends { readonly deny: boolean; readonly audit: boolean }>(rules: readonly T[]): AuditedVerdict {
  const denied = rules.filter(({ deny }) => deny);
  const granted = rules.filter(({ deny }) => !deny);
  return {
    allowed: denied.length === 0 && granted.length > 0, quiet: denied.some(({ audit }) => !audit), audited: denied.length === 0 && granted.some(({ audit }) => audit),
  };
}

export class SecurityProfile {
  readonly name: string;
  readonly children: SecurityProfile[];
  readonly attachment: PathMatcher | null;
  readonly attachmentText: string;
  readonly mode: ProfileMode;
  readonly audit: boolean;
  readonly hat: boolean;
  readonly limits: readonly ResourceLimit[];
  private readonly files: readonly CompiledFileRule[];
  private readonly mediations: readonly CompiledMediation[];
  private readonly source: PolicyProfile;

  constructor(source: PolicyProfile, readonly parent: SecurityProfile | null, variables: VariableSet, aliases: PolicyDocument['aliases']) {
    this.source = source;
    this.name = parent === null ? source.name : `${parent.name}//${source.name}`;
    this.mode = source.mode;
    this.audit = source.audit;
    this.hat = source.hat;
    this.limits = source.limits;
    const scoped = new Map(variables).set('profile_name', [this.name]);
    const matcherOf = (text: string): PathMatcher => {
      const expanded = expandVariables(text, scoped);
      return new PathMatcher([...expanded, ...expanded.flatMap((path) => aliases.filter(({ from }) => path.startsWith(from)).map(({ from, to }) => to + path.slice(from.length)))]);
    };
    this.attachmentText = source.attachment ?? source.name;
    this.attachment = this.attachmentText.startsWith('/') || this.attachmentText.startsWith('@{') ? matcherOf(this.attachmentText) : null;
    this.files = source.files.map((rule) => ({ rule, matcher: matcherOf(rule.path) }));
    this.mediations = source.mediations.map((rule) => ({
      rule,
      subject: rule.subject === null ? null : matcherOf(rule.subject),
      target: rule.target === null ? null : matcherOf(rule.target),
      peers: this.peersOf(rule, matcherOf),
      signals: rule.kind !== 'signal' || valuesOf(rule.conditions, 'set') === null ? null
        : new Set(valuesOf(rule.conditions, 'set')!.map((name) => signalNumber(name) ?? -1)),
    }));
    this.children = source.children.map((child) => new SecurityProfile(child, this, variables, aliases));
  }

  get confines(): boolean { return this.mode !== 'unconfined'; }

  adopt(child: PolicyProfile): SecurityProfile {
    const adopted = new SecurityProfile(child, this, new Map(), []);
    this.children.push(adopted);
    return adopted;
  }

  family(): SecurityProfile[] { return [this, ...this.children.flatMap((child) => child.family())]; }

  file(path: string, owned: boolean): FilePermissions {
    const matching = this.files.filter(({ rule, matcher }) => (rule.owner === 'any' || (rule.owner === 'owner') === owned) && matcher.matches(path));
    const allowed = new Set<FileAccess>();
    const audited = new Set<FileAccess>();
    const quiet = new Set<FileAccess>();
    const accesses = ({ permissions }: FileRule): FileAccess[] => [...permissions].flatMap((permission) => GRANTED_BY[permission]);
    for (const { rule } of matching.filter((entry) => !entry.rule.deny)) {
      for (const access of accesses(rule)) {
        allowed.add(access);
        if (rule.audit) audited.add(access);
      }
    }
    for (const { rule } of matching.filter((entry) => entry.rule.deny)) {
      for (const access of accesses(rule)) {
        allowed.delete(access);
        audited.delete(access);
        if (!rule.audit) quiet.add(access);
      }
    }
    return { allowed, audited, quiet, exec: this.transitionAmong(matching.filter(({ rule }) => !rule.deny && rule.permissions.has('x'))) };
  }

  private transitionAmong(matching: readonly CompiledFileRule[]): ExecTransition | null {
    const exact = matching.filter(({ matcher }) => matcher.literal);
    const deciding = exact.length > 0 ? exact : matching;
    return deciding[0]?.rule.exec ?? null;
  }

  conflictingExecRules(): boolean {
    const executing = this.files.filter(({ rule }) => !rule.deny && rule.exec !== null);
    return executing.some((a, at) => executing.slice(at + 1).some((b) => a.rule.path === b.rule.path && a.rule.owner === b.rule.owner && !sameTransition(a.rule.exec, b.rule.exec)))
      || this.children.some((child) => child.conflictingExecRules());
  }

  linkTargets(path: string, target: string, owned: boolean): boolean {
    return this.files.some(({ rule, matcher }) => !rule.deny && rule.linkTarget !== null && (rule.owner === 'any' || (rule.owner === 'owner') === owned)
      && matcher.matches(path) && new PathMatcher([rule.linkTarget]).matches(target));
  }

  capability(name: string): AuditedVerdict {
    return verdictOf(this.source.capabilities.filter(({ names }) => names.length === 0 || names.includes(name)));
  }

  socket(family: string, type: string): AuditedVerdict {
    return verdictOf(this.source.network.filter((rule) => (rule.family === null || rule.family === family) && (rule.type === null || rule.type === type)));
  }

  signal(access: 'send' | 'receive', signal: number, peer: string): AuditedVerdict {
    return verdictOf(this.granting('signal', access).filter(({ signals, peers }) => (signals === null || signals.has(signal)) && (peers === null || peers.matches(peer)))
      .map(({ rule }) => rule));
  }

  mount(kind: MediatedClass, subject: string | null, target: string | null): AuditedVerdict {
    return verdictOf(this.granting(kind, null).filter((entry) => entry.rule.conditions.length === 0
      && (entry.subject === null || (subject !== null && entry.subject.matches(subject)))
      && (entry.target === null || (target !== null && entry.target.matches(target)))).map(({ rule }) => rule));
  }

  mayChangeProfile(target: string): boolean {
    return verdictOf(this.granting('change_profile', null).filter((entry) => entry.target === null || entry.target.matches(target)).map(({ rule }) => rule)).allowed;
  }

  private granting(kind: MediatedClass, access: string | null): CompiledMediation[] {
    return this.mediations.filter(({ rule }) => rule.kind === kind && (access === null || rule.accesses.length === 0 || rule.accesses.includes(access)));
  }

  private peersOf(rule: MediationRule, matcherOf: (text: string) => PathMatcher): PathMatcher | null {
    const names = valuesOf(rule.conditions, 'peer') ?? valuesOf(rule.peer, 'label');
    return names === null ? null : matcherOf(names[0]);
  }
}

export function compilePolicy(document: PolicyDocument): SecurityProfile[] {
  const profiles = document.profiles.map((profile) => new SecurityProfile(profile, null, document.variables, document.aliases));
  for (const profile of profiles) if (profile.conflictingExecRules()) throw new PolicyConflict(profile.name);
  return profiles;
}
