export type FilePermission = 'r' | 'w' | 'a' | 'x' | 'm' | 'k' | 'l';
export type ExecStep = 'inherit' | 'unconfined' | 'profile' | 'child';
export type Owner = 'any' | 'owner' | 'other';
export type ProfileMode = 'enforce' | 'complain' | 'kill' | 'unconfined';

export interface ExecTransition {
  readonly steps: readonly ExecStep[];
  readonly unsafe: boolean;
  readonly target: string | null;
}

export interface RulePrefix {
  readonly audit: boolean;
  readonly deny: boolean;
  readonly owner: Owner;
}

export interface FileRule extends RulePrefix {
  readonly path: string;
  readonly permissions: ReadonlySet<FilePermission>;
  readonly exec: ExecTransition | null;
  readonly linkTarget: string | null;
}

export interface CapabilityRule extends RulePrefix {
  readonly names: readonly string[];
}

export interface NetworkRule extends RulePrefix {
  readonly family: string | null;
  readonly type: string | null;
}

export interface Condition {
  readonly name: string;
  readonly values: readonly string[];
}

export type MediatedClass = 'signal' | 'ptrace' | 'unix' | 'dbus' | 'mount' | 'remount' | 'umount' | 'pivot_root' | 'change_profile';

export interface MediationRule extends RulePrefix {
  readonly kind: MediatedClass;
  readonly accesses: readonly string[];
  readonly conditions: readonly Condition[];
  readonly peer: readonly Condition[];
  readonly subject: string | null;
  readonly target: string | null;
}

export interface ResourceLimit {
  readonly resource: string;
  readonly value: number;
}

export interface PolicyProfile {
  name: string;
  readonly namespace: string | null;
  readonly attachment: string | null;
  readonly attributes: readonly Condition[];
  mode: ProfileMode;
  readonly audit: boolean;
  readonly flags: readonly string[];
  readonly hat: boolean;
  readonly files: FileRule[];
  readonly capabilities: CapabilityRule[];
  readonly network: NetworkRule[];
  readonly mediations: MediationRule[];
  readonly limits: ResourceLimit[];
  readonly children: PolicyProfile[];
}

export interface PolicyWarning {
  readonly kind: 'deprecated' | 'dangerous' | 'missing';
  readonly text: string;
  readonly file: string | null;
  readonly line: number;
}

export interface PolicyDocument {
  readonly profiles: readonly PolicyProfile[];
  readonly variables: ReadonlyMap<string, readonly string[]>;
  readonly aliases: readonly { readonly from: string; readonly to: string }[];
  readonly abi: string | null;
  readonly warnings: readonly PolicyWarning[];
}
