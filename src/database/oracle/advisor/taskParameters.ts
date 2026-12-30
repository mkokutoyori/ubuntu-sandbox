import captured from '../views/capturedViews19c.json';

export interface TaskParameter {
  readonly name: string;
  readonly value: string;
  readonly type: string;
  readonly modifiableAnytime: boolean;
  readonly description: string | null;
}

export const TUNING_ADVISOR = 'SQL Tuning Advisor';
export const SEGMENT_ADVISOR = 'Segment Advisor';
const COMMON_TO_ADVISORS = 'Default Advisor';

type DefaultParameter = [advisor: string, name: string, value: string, type: string, isDefault: string, isOutput: string, modifiable: string, systemOnly: string, description: string | null];

function declaredFor(advisor: string): readonly TaskParameter[] {
  const byName = new Map<string, TaskParameter>();
  for (const holder of [COMMON_TO_ADVISORS, advisor]) {
    for (const [owner, name, value, type, , , modifiable, systemOnly, description] of captured.DBA_ADVISOR_DEF_PARAMETERS.rows as unknown as DefaultParameter[]) {
      if (owner === holder && systemOnly === 'N') byName.set(name, { name, value, type, modifiableAnytime: modifiable === 'Y', description });
    }
  }
  return [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
}

const PARAMETERS = { [TUNING_ADVISOR]: declaredFor(TUNING_ADVISOR), [SEGMENT_ADVISOR]: declaredFor(SEGMENT_ADVISOR) } as const;

export type BuiltAdvisor = keyof typeof PARAMETERS;

export const taskParametersOf = (advisor: BuiltAdvisor): readonly TaskParameter[] => PARAMETERS[advisor];

export const ADVISOR_NAMES: ReadonlySet<string> = new Set((captured.DBA_ADVISOR_DEFINITIONS.rows as unknown as [number, string][]).map(([, name]) => name));
const OBJECT_TYPES: ReadonlyMap<string, number> = new Map((captured.DBA_ADVISOR_OBJECT_TYPES.rows as unknown as [number, string][]).map(([id, name]) => [name, id]));

export const isAdvisorObjectType = (name: string): boolean => OBJECT_TYPES.has(name);
export const objectTypeId = (name: string): number | null => OBJECT_TYPES.get(name) ?? null;
