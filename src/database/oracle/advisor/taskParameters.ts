import captured from '../views/capturedViews19c.json';

export interface TaskParameter {
  readonly name: string;
  readonly value: string;
  readonly type: string;
  readonly modifiableAnytime: boolean;
  readonly description: string | null;
}

export const TUNING_ADVISOR = 'SQL Tuning Advisor';
const COMMON_TO_ADVISORS = 'Default Advisor';

type DefaultParameter = [advisor: string, name: string, value: string, type: string, isDefault: string, isOutput: string, modifiable: string, systemOnly: string, description: string | null];

const byName = new Map<string, TaskParameter>();
for (const advisor of [COMMON_TO_ADVISORS, TUNING_ADVISOR]) {
  for (const [owner, name, value, type, , , modifiable, systemOnly, description] of captured.DBA_ADVISOR_DEF_PARAMETERS.rows as unknown as DefaultParameter[]) {
    if (owner === advisor && systemOnly === 'N') byName.set(name, { name, value, type, modifiableAnytime: modifiable === 'Y', description });
  }
}

export const TASK_PARAMETERS: readonly TaskParameter[] = [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
