import specs from './builtinPackageSpecs.json';
import { sysPackageAccess } from '../naming/SysPackages';
import type { DescribedArgument, DescribedSubprogram } from '../commands/DescribeObject';

type CapturedArgument = [name: string, dataType: string, flags?: number];
type CapturedMember = [name: string, returnType?: string | 0, parameters?: CapturedArgument[]];

const CAPTURED = specs as unknown as Record<string, { readonly members: readonly CapturedMember[] }>;
const MODES = ['IN', 'OUT', 'IN OUT'] as const;

export interface BuiltinPackageSpec {
  readonly hasPublicSynonym: boolean;
  readonly members: readonly DescribedSubprogram[];
}

export function builtinPackageSpec(name: string): BuiltinPackageSpec | null {
  const captured = Object.hasOwn(CAPTURED, name) ? CAPTURED[name] : undefined;
  if (captured === undefined) return null;
  return { hasPublicSynonym: sysPackageAccess(name)?.synonym !== false, members: captured.members.map(memberOf) };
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
