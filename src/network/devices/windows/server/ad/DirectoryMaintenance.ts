export interface DirectoryTask {
  readonly intervalMs: () => number;
  readonly run: () => void;
}

export class DirectoryMaintenance {
  private readonly dueAt = new Map<DirectoryTask, number>();

  constructor(private readonly tasks: readonly DirectoryTask[]) {}

  advance(nowMs: number, elapsedMs: number): void {
    for (const task of this.tasks) {
      const due = this.dueAt.get(task) ?? nowMs - elapsedMs + task.intervalMs();
      this.dueAt.set(task, nowMs >= due ? nowMs + task.intervalMs() : Math.min(due, nowMs + task.intervalMs()));
      if (nowMs >= due) task.run();
    }
  }
}
