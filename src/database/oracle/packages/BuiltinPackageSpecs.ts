import specs from './builtinPackageSpecs.json';
import type { DescribedArgument, DescribedSubprogram } from '../commands/DescribeObject';

type CapturedArgument = [name: string, dataType: string, flags?: number];
type CapturedMember = [name: string, returnType?: string | 0, parameters?: CapturedArgument[]];

interface CapturedPackage {
  readonly grantees: readonly string[];
  readonly synonym?: false;
  readonly members: readonly CapturedMember[];
}

const CAPTURED = specs as unknown as Record<string, CapturedPackage>;
const MODES = ['IN', 'OUT', 'IN OUT'] as const;

export interface BuiltinPackageSpec {
  readonly grantees: readonly string[];
  readonly hasPublicSynonym: boolean;
  readonly members: readonly DescribedSubprogram[];
}

export function builtinPackageSpec(name: string): BuiltinPackageSpec | null {
  const captured = Object.hasOwn(CAPTURED, name) ? CAPTURED[name] : undefined;
  if (captured === undefined) return null;
  return { grantees: captured.grantees, hasPublicSynonym: captured.synonym !== false, members: captured.members.map(memberOf) };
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
