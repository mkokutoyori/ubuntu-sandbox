import specs from './builtinPackageSpecs.json';
import memberNames from './builtinPackageMembers.json';
import { sysPackageAccess } from '../naming/SysPackages';
import type { DescribedArgument, DescribedSubprogram } from '../commands/DescribeObject';

type CapturedArgument = [name: string, dataType: string, flags?: number];
type CapturedMember = [name: string, returnType?: string | 0, parameters?: CapturedArgument[]];

const CAPTURED = specs as unknown as Record<string, { readonly members: readonly CapturedMember[]; readonly names?: readonly string[] }>;
const heldUnder = <T>(held: Record<string, T>, name: string): T | undefined => (Object.prototype.hasOwnProperty.call(held, name) ? held[name] : undefined);
const MODES = ['IN', 'OUT', 'IN OUT'] as const;

export interface BuiltinPackageSpec {
  readonly hasPublicSynonym: boolean;
  readonly members: readonly DescribedSubprogram[];
  readonly names: readonly string[] | null;
}

export function builtinPackageSpec(name: string): BuiltinPackageSpec | null {
  const captured = heldUnder(CAPTURED, name);
  if (captured === undefined) return null;
  return { hasPublicSynonym: sysPackageAccess(name)?.synonym !== false, members: captured.members.map(memberOf), names: captured.names ?? null };
}

function memberOf([name, returnType, parameters]: CapturedMember): DescribedSubprogram {
  return {
    name,
    ...(typeof returnType === 'string' ? { kind: 'FUNCTION' as const, returnType } : { kind: 'PROCEDURE' as const }),
    parameters: (parameters ?? []).map(argumentOf),
  };
}

function argumentOf([name, dataType, flags = 0]: CapturedArgument): DescribedArgument {
  return { name, dataType, mode: MODES[flags >> 1], hasDefault: (flags & 1) === 1 };
}

const NAMED_MEMBERS = memberNames as Record<string, { readonly p?: string; readonly f?: string; readonly b?: string; readonly n?: string }>;
const listed = (words: string | undefined): ReadonlySet<string> => new Set(words?.split(' ') ?? []);

export interface BuiltinPackageMembers {
  readonly procedures: ReadonlySet<string>;
  readonly functions: ReadonlySet<string>;
  readonly routines: ReadonlySet<string>;
  readonly names: ReadonlySet<string>;
}

export function builtinPackageMembers(name: string): BuiltinPackageMembers | null {
  const captured = heldUnder(NAMED_MEMBERS, name);
  if (captured === undefined) return null;
  const { p, f, b, n } = captured;
  return { procedures: listed(p), functions: listed(f), routines: listed(b), names: listed(n) };
}
