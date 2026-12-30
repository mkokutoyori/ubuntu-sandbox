import type { TuningOutcome } from './SqlTuningAdvisor';
import type { SegmentFinding } from './SegmentAdvisor';
import { SEGMENT_ADVISOR, taskParametersOf, TUNING_ADVISOR, type BuiltAdvisor } from './taskParameters';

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

export interface TaskExecution<Outcome = unknown> {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  readonly startedAt: Date;
  readonly endedAt: Date;
  readonly outcome: Outcome;
  readonly failure: string | null;
}

interface TaskRecord<Advisor extends BuiltAdvisor, Outcome> {
  readonly advisor: Advisor;
  readonly id: number;
  readonly owner: string;
  name: string;
  description: string | null;
  readonly createdAt: Date;
  modifiedAt: Date;
  readonly parameters: Map<string, string>;
  executions: readonly TaskExecution<Outcome>[];
}

export type TuningTask = TaskRecord<typeof TUNING_ADVISOR, TuningOutcome> & TunedText;

export interface AdvisedObject {
  readonly id: number;
  readonly type: string;
  readonly attributes: readonly (string | null)[];
}

export type SegmentTask = TaskRecord<typeof SEGMENT_ADVISOR, readonly SegmentFinding[]> & {
  objects: readonly AdvisedObject[];
  marks: ReadonlyMap<number, string>;
};

export type AdvisorTask = TuningTask | SegmentTask;

export const isTuning = (task: AdvisorTask): task is TuningTask => task.advisor === TUNING_ADVISOR;

export function lastExecution<Outcome>(task: { readonly executions: readonly TaskExecution<Outcome>[] }): TaskExecution<Outcome> | null {
  return task.executions.at(-1) ?? null;
}

export const parameterOf = (task: AdvisorTask, name: string): string => task.parameters.get(name) ?? taskParametersOf(task.advisor).find(parameter => parameter.name === name)!.value;

export const recommendedShrinks = (task: SegmentTask): readonly SegmentFinding[] => (lastExecution(task)?.outcome ?? []).filter(finding => finding.worthShrinking);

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

  create({ owner, name, description, scope, timeLimit, sqlText, schema, bindsKnown }: TaskRequest): TuningTask {
    const id = ++this.lastTaskId;
    const createdAt = this.now();
    const parameters = new Map([['DEFAULT_EXECUTION_TYPE', TUNING_EXECUTION], ['TARGET_OBJECTS', '1'], ['TIME_LIMIT', String(timeLimit)]]);
    if (scope !== COMPREHENSIVE) parameters.set('MODE', scope);
    const task: TuningTask = { advisor: TUNING_ADVISOR, id, owner, name: name ?? `TASK_${id}`, description, sqlText, schema, bindsKnown, createdAt, modifiedAt: createdAt, parameters, executions: [] };
    this.tasks.set(id, task);
    return task;
  }

  createForSegments(owner: string, name: string | null, description: string | null): SegmentTask {
    const id = ++this.lastTaskId;
    const createdAt = this.now();
    const task: SegmentTask = { advisor: SEGMENT_ADVISOR, id, owner, name: name ?? `TASK_${id}`, description, createdAt, modifiedAt: createdAt, parameters: new Map(), executions: [], objects: [], marks: new Map() };
    this.tasks.set(id, task);
    return task;
  }

  placeObjects(task: SegmentTask, tablespaceOf: (object: AdvisedObject) => string | null): void {
    task.objects = task.objects.map((object) => {
      const [first, second, third, fourth, fifth] = object.attributes;
      return { ...object, attributes: [first, second, third, tablespaceOf(object) ?? fourth, fifth] };
    });
  }

  addObject(task: SegmentTask, type: string, attributes: readonly (string | null)[]): number {
    const id = task.objects.length + 1;
    task.objects = [...task.objects, { id, type, attributes }];
    task.modifiedAt = this.now();
    return id;
  }

  execute<Outcome>(task: { executions: readonly TaskExecution<Outcome>[]; modifiedAt: Date }, name: string | null, description: string | null, examine: () => Outcome, failure: string | null = null): TaskExecution<Outcome> {
    const id = ++this.lastExecutionId;
    const startedAt = this.now();
    const execution = { id, name: name ?? `EXEC_${id}`, description, startedAt, outcome: examine(), failure, endedAt: this.now() };
    task.executions = [...task.executions, execution];
    task.modifiedAt = execution.endedAt;
    return execution;
  }

  reset(task: AdvisorTask): void {
    task.executions = [];
    if (!isTuning(task)) task.marks = new Map();
    task.modifiedAt = this.now();
  }

  drop(task: AdvisorTask): void {
    this.tasks.delete(task.id);
  }

  dropOwnedBy(owner: string): void {
    for (const task of this.all()) if (task.owner === owner) this.drop(task);
  }
}
