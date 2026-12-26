import type { TuningOutcome } from './SqlTuningAdvisor';
import { TASK_PARAMETERS } from './taskParameters';

export const TUNING_EXECUTION = 'TUNE SQL';
export const COMPREHENSIVE = 'COMPREHENSIVE';

export interface TunedText {
  readonly sqlText: string;
  readonly schema: string;
  readonly bindsKnown: boolean;
}

export interface TaskRequest extends TunedText {
  readonly owner: string;
  readonly name: string | null;
  readonly description: string | null;
  readonly scope: string;
  readonly timeLimit: number;
}

export interface TaskExecution {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  readonly startedAt: Date;
  readonly endedAt: Date;
  readonly outcome: TuningOutcome;
}

export interface AdvisorTask extends TunedText {
  readonly id: number;
  readonly owner: string;
  readonly name: string;
  readonly description: string | null;
  readonly createdAt: Date;
  modifiedAt: Date;
  readonly parameters: Map<string, string>;
  executions: readonly TaskExecution[];
}

export const lastExecution = (task: AdvisorTask): TaskExecution | null => task.executions.at(-1) ?? null;
export const parameterOf = (task: AdvisorTask, name: string): string => task.parameters.get(name) ?? TASK_PARAMETERS.find(parameter => parameter.name === name)!.value;

export class AdvisorTasks {
  private readonly tasks = new Map<number, AdvisorTask>();
  private lastTaskId = 0;
  private lastExecutionId = 0;

  constructor(private readonly now: () => Date) {}

  all(): readonly AdvisorTask[] {
    return [...this.tasks.values()];
  }

  named(owner: string, name: string): AdvisorTask | null {
    return this.all().find(task => task.owner === owner && task.name === name) ?? null;
  }

  create({ owner, name, description, scope, timeLimit, sqlText, schema, bindsKnown }: TaskRequest): AdvisorTask {
    const id = ++this.lastTaskId;
    const createdAt = this.now();
    const parameters = new Map([['DEFAULT_EXECUTION_TYPE', TUNING_EXECUTION], ['TARGET_OBJECTS', '1'], ['TIME_LIMIT', String(timeLimit)]]);
    if (scope !== COMPREHENSIVE) parameters.set('MODE', scope);
    const task: AdvisorTask = { id, owner, name: name ?? `TASK_${id}`, description, sqlText, schema, bindsKnown, createdAt, modifiedAt: createdAt, parameters, executions: [] };
    this.tasks.set(id, task);
    return task;
  }

  execute(task: AdvisorTask, name: string | null, description: string | null, tune: () => TuningOutcome): TaskExecution {
    const id = ++this.lastExecutionId;
    const startedAt = this.now();
    const execution = { id, name: name ?? `EXEC_${id}`, description, startedAt, outcome: tune(), endedAt: this.now() };
    task.executions = [...task.executions, execution];
    task.modifiedAt = execution.endedAt;
    return execution;
  }

  reset(task: AdvisorTask): void {
    task.executions = [];
    task.modifiedAt = this.now();
  }

  drop(task: AdvisorTask): void {
    this.tasks.delete(task.id);
  }

  dropOwnedBy(owner: string): void {
    for (const task of this.all()) if (task.owner === owner) this.drop(task);
  }
}
