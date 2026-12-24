export interface Suspendable {
  pause(): void;
  resume(): void;
}

export class SuspendableProcess {
  private suspended = false;
  private waiting: (() => void)[] = [];
  private readonly inputs = new Set<Suspendable>();

  get isSuspended(): boolean {
    return this.suspended;
  }

  deliver(event: () => void): void {
    if (this.suspended) this.waiting.push(event);
    else event();
  }

  holds(input: Suspendable): () => void {
    this.inputs.add(input);
    if (this.suspended) input.pause();
    return () => { this.inputs.delete(input); };
  }

  suspend(): void {
    if (this.suspended) return;
    this.suspended = true;
    for (const input of this.inputs) input.pause();
  }

  resume(): void {
    if (!this.suspended) return;
    this.suspended = false;
    for (const event of this.waiting.splice(0)) event();
    for (const input of [...this.inputs]) input.resume();
  }

  forget(): void {
    this.suspended = false;
    this.waiting = [];
    this.inputs.clear();
  }
}
