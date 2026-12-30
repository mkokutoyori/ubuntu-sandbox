import type { ExecTransition, PolicyProfile, ProfileMode } from './PolicyModel';
import type { FileAccess, FilePermissions, AuditedVerdict } from './SecurityProfile';
import { SecurityProfile } from './SecurityProfile';

export type SecurityLabel = string | null;

export const UNCONFINED = 'unconfined';

export interface MediatedTask {
  readonly pid: number;
  readonly comm: string;
  readonly fsuid: number;
}

export interface AppArmorKernelHost {
  audit(fields: Record<string, string | number>): void;
  task(): MediatedTask;
}

interface LoadedProfile {
  readonly profile: SecurityProfile;
  readonly fingerprint: () => string;
}

type Decision = 'allowed' | 'denied';

const ACCESS_ORDER: readonly FileAccess[] = ['x', 'w', 'r', 'a', 'c', 'd', 'k', 'm', 'l'];
const EACCES = -13;
const EPERM = -1;
const ENOENT = -2;
const EEXIST = -17;
const KEYWORD_NAMES: ReadonlySet<string> = new Set(['unconfined']);

const maskOf = (accesses: Iterable<FileAccess>): string => {
  const wanted = new Set(accesses);
  return ACCESS_ORDER.filter((access) => wanted.has(access)).join('');
};

export interface ExecOutcome {
  readonly decision: Decision;
  readonly label: SecurityLabel;
}

export class AppArmorKernel {
  private loaded: LoadedProfile[] = [];
  private learnt = new Map<string, readonly SecurityProfile[]>();
  private silent = false;
  private bootPolicy: (() => void) | null = null;

  constructor(private readonly host: AppArmorKernelHost) {}

  whenPolicyIsNeeded(load: () => void): void { this.bootPolicy = load; }

  private profiles(): readonly LoadedProfile[] {
    const load = this.bootPolicy;
    this.bootPolicy = null;
    load?.();
    return this.loaded;
  }

  forgetPolicy(): void {
    this.bootPolicy = null;
    this.loaded = [];
    this.learnt.clear();
  }

  private familyOf(profile: SecurityProfile): SecurityProfile[] {
    return profile.family().flatMap((member) => [member, ...(this.learnt.get(member.name) ?? []).flatMap((child) => this.familyOf(child))]);
  }

  listing(): Array<{ readonly name: string; readonly mode: ProfileMode }> {
    return [...this.profiles()].reverse().flatMap(({ profile }) => this.familyOf(profile)).map(({ name, mode }) => ({ name, mode }));
  }

  find(name: string): SecurityProfile | null {
    for (const { profile } of this.profiles()) {
      const found = this.familyOf(profile).find((member) => member.name === name);
      if (found !== undefined) return found;
    }
    return null;
  }

  describe(label: SecurityLabel): string {
    const profile = label === null ? null : this.find(label);
    return profile === null ? UNCONFINED : `${profile.name} (${profile.mode})`;
  }

  isConfined(label: SecurityLabel): boolean { return label !== null && this.find(label)?.confines === true; }

  private status(operation: string, subject: SecurityLabel, name: string | null, info?: string, error = 0): void {
    const { pid, comm } = this.host.task();
    this.host.audit({
      apparmor: 'STATUS', operation, ...(info === undefined ? {} : { info, ...(error === 0 ? {} : { error }) }),
      profile: subject === null ? UNCONFINED : subject, ...(name === null ? {} : { name }), pid, comm,
    });
  }

  load(profile: SecurityProfile, fingerprint: () => string, replaces: boolean, subject: SecurityLabel): number {
    const family = profile.family();
    const present = this.profiles().findIndex((known) => known.profile.name === profile.name);
    if (present >= 0 && !replaces) {
      this.status('profile_load', subject, profile.name, 'profile can not be replaced', EEXIST);
      return EEXIST;
    }
    const previous = present < 0 ? undefined : this.loaded[present];
    const known = new Set(previous?.profile.family().map(({ name }) => name) ?? []);
    const same = previous !== undefined && (previous.profile === profile || previous.fingerprint() === fingerprint());
    for (const { name } of family) {
      this.status(known.has(name) ? 'profile_replace' : 'profile_load', subject, name, same ? 'same as current profile, skipping' : undefined);
    }
    if (same) return 0;
    if (present < 0) this.loaded = [...this.loaded, { profile, fingerprint }];
    else this.loaded = this.loaded.map((entry, at) => (at === present ? { profile, fingerprint } : entry));
    return 0;
  }

  remove(name: string, subject: SecurityLabel): number {
    const [parent, child] = name.split('//');
    const at = this.profiles().findIndex(({ profile }) => profile.name === parent);
    if (at < 0 || child !== undefined) {
      this.status('profile_remove', subject, name, 'profile does not exist', ENOENT);
      return ENOENT;
    }
    this.loaded = this.loaded.filter((_entry, index) => index !== at);
    this.status('profile_remove', subject, name);
    return 0;
  }

  private attached(candidates: readonly SecurityProfile[], path: string): { readonly profile: SecurityProfile | null; readonly conflict: boolean } {
    let best: SecurityProfile | null = null;
    let conflict = false;
    for (const candidate of candidates) {
      if (candidate.attachment?.matches(path) !== true) continue;
      if (candidate.attachment.literal && candidate.attachmentText === candidate.name) return { profile: candidate, conflict: false };
      const length = candidate.attachment.literalLength;
      const longest = best?.attachment?.literalLength ?? -1;
      if (length < longest) continue;
      if (length === longest) conflict = true;
      else {
        best = candidate;
        conflict = false;
      }
    }
    return { profile: conflict ? null : best, conflict };
  }

  afterExec(label: SecurityLabel, path: string): ExecOutcome {
    this.silent = true;
    try {
      return this.exec(label, path, 0);
    } finally {
      this.silent = false;
    }
  }

  exec(label: SecurityLabel, path: string, owner: number): ExecOutcome {
    const tops = this.profiles().map(({ profile }) => profile);
    const current = label === null ? null : this.find(label);
    if (current === null || !current.confines) return { decision: 'allowed', label: this.attached(tops, path).profile?.name ?? (current?.name ?? null) };
    const permissions = current.file(path, owner === this.host.task().fsuid);
    if (permissions.allowed.has('x') && permissions.exec !== null) return this.transition(current, tops, path, owner, permissions, permissions.exec);
    if (current.mode === 'complain') {
      const learnt = this.learningProfile(current, path);
      this.reportFile(current, 'exec', path, ['x'], permissions, owner, { target: learnt.name });
      return { decision: 'allowed', label: learnt.name };
    }
    this.reportFile(current, 'exec', path, ['x'], permissions, owner);
    return { decision: 'denied', label };
  }

  private learningProfile(parent: SecurityProfile, path: string): SecurityProfile {
    const name = `null-${path}`;
    const siblings = this.learnt.get(parent.name) ?? [];
    const known = siblings.find((child) => child.name === `${parent.name}//${name}`);
    if (known !== undefined) return known;
    const learning: PolicyProfile = {
      name, namespace: null, attachment: null, attributes: [], mode: 'complain', audit: false, flags: [], hat: false,
      files: [], capabilities: [], network: [], mediations: [], limits: [], children: [],
    };
    const made = new SecurityProfile(learning, parent, new Map(), []);
    this.learnt.set(parent.name, [...siblings, made]);
    return made;
  }

  private transition(
    current: SecurityProfile, tops: readonly SecurityProfile[], path: string, owner: number, permissions: FilePermissions, exec: ExecTransition,
  ): ExecOutcome {
    const [first, fallback] = exec.steps;
    const allow = (label: SecurityLabel, extra: { info?: string; target?: string } = {}): ExecOutcome => {
      this.reportFile(current, 'exec', path, ['x'], permissions, owner, { ...extra, ...(extra.target === undefined && label !== current.name ? { target: label ?? UNCONFINED } : {}) });
      return { decision: 'allowed', label };
    };
    if (first === 'inherit') return allow(current.name);
    if (first === 'unconfined') return allow(null);
    const chosen = this.destination(current, tops, path, exec);
    if (chosen !== null) return allow(chosen.name);
    if (fallback === 'inherit') return allow(current.name, { info: 'ix fallback' });
    if (fallback === 'unconfined') return allow(null, { info: 'ux fallback' });
    const withoutExec: FilePermissions = { ...permissions, allowed: new Set([...permissions.allowed].filter((access) => access !== 'x')) };
    this.reportFile(current, 'exec', path, ['x'], withoutExec, owner, { info: 'profile transition not found', ...(exec.target === null ? {} : { target: exec.target }) });
    return { decision: current.mode === 'complain' ? 'allowed' : 'denied', label: current.name };
  }

  private destination(current: SecurityProfile, tops: readonly SecurityProfile[], path: string, exec: ExecTransition): SecurityProfile | null {
    const child = exec.steps[0] === 'child';
    const stacked = exec.target?.startsWith('&') === true;
    if (exec.target === null) return this.attached(child ? current.children : tops, path).profile;
    const wanted = exec.target.replace(/^&/, '');
    if (KEYWORD_NAMES.has(wanted)) return null;
    const named = tops.find(({ name }) => name === wanted) ?? null;
    if (stacked) return named;
    return child ? current.children.find(({ name }) => name === `${current.name}//${wanted}`) ?? null : named ?? this.find(wanted);
  }

  file(label: SecurityLabel, operation: string, path: string, wanted: readonly FileAccess[], owner: number, target?: string): Decision {
    const profile = label === null ? null : this.find(label);
    if (profile === null || !profile.confines) return 'allowed';
    return this.reportFile(profile, operation, path, wanted, profile.file(path, owner === this.host.task().fsuid), owner, target === undefined ? {} : { target });
  }

  private reportFile(
    profile: SecurityProfile, operation: string, path: string, wanted: readonly FileAccess[], permissions: FilePermissions, owner: number,
    extra: { readonly info?: string; readonly target?: string } = {},
  ): Decision {
    const missing = wanted.filter((access) => !permissions.allowed.has(access));
    const decision: Decision = missing.length === 0 || profile.mode === 'complain' ? 'allowed' : 'denied';
    const reported = missing.length === 0
      ? wanted.filter((access) => profile.audit || permissions.audited.has(access))
      : missing.filter((access) => profile.audit || !permissions.quiet.has(access));
    if (reported.length === 0 || this.silent) return decision;
    const { pid, comm, fsuid } = this.host.task();
    const mask = maskOf(reported);
    this.host.audit({
      apparmor: this.verdictName(profile, missing.length > 0), operation,
      ...(extra.info === undefined ? {} : { info: extra.info, ...(missing.length === 0 ? {} : { error: EACCES }) }),
      profile: profile.name, name: path, pid, comm, requested_mask: mask, ...(missing.length === 0 ? {} : { denied_mask: mask }),
      fsuid, ouid: owner, ...(extra.target === undefined ? {} : { target: extra.target }),
    });
    return decision;
  }

  private verdictName(profile: SecurityProfile, refused: boolean): string {
    if (!refused) return 'AUDIT';
    if (profile.mode === 'complain') return 'ALLOWED';
    return profile.mode === 'kill' ? 'KILLED' : 'DENIED';
  }

  private generic(label: SecurityLabel, judge: (profile: SecurityProfile) => AuditedVerdict, operation: string, details: Record<string, string | number>, info?: string): Decision {
    const profile = label === null ? null : this.find(label);
    if (profile === null || !profile.confines) return 'allowed';
    const verdict = judge(profile);
    const decision: Decision = verdict.allowed || profile.mode === 'complain' ? 'allowed' : 'denied';
    if (verdict.allowed ? !(verdict.audited || profile.audit) : verdict.quiet && !profile.audit) return decision;
    const { pid, comm } = this.host.task();
    this.host.audit({ apparmor: this.verdictName(profile, !verdict.allowed), operation, ...(info === undefined ? {} : { info, error: EPERM }), profile: profile.name, pid, comm, ...details });
    return decision;
  }

  capable(label: SecurityLabel, number: number, name: string): Decision {
    return this.generic(label, (profile) => profile.capability(name), 'capable', { capability: number, capname: name });
  }

  socket(label: SecurityLabel, operation: string, family: string, type: string, protocol: number): Decision {
    return this.generic(label, (profile) => profile.socket(family, type), operation, {
      family, sock_type: type, protocol, requested_mask: operation, denied_mask: operation,
    });
  }

  signal(sender: SecurityLabel, receiver: SecurityLabel, signal: number, signalName: string): Decision {
    const nameOf = (label: SecurityLabel): string => (label !== null && this.find(label) !== null ? label : UNCONFINED);
    const ask = (label: SecurityLabel, access: 'send' | 'receive', peer: SecurityLabel): Decision =>
      this.generic(label, (profile) => profile.signal(access, signal, nameOf(peer)), 'signal', { requested_mask: access, denied_mask: access, signal: signalName, peer: nameOf(peer) });
    const sent = ask(sender, 'send', receiver);
    const received = ask(receiver, 'receive', sender);
    return sent === 'allowed' && received === 'allowed' ? 'allowed' : 'denied';
  }
}
