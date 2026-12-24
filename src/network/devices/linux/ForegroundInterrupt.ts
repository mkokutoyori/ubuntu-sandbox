import type { InterruptToken } from '@/bash/interpreter/BashInterpreter';

export class ForegroundInterrupt implements InterruptToken {
  private readonly handlers = new Set<() => void>();
  private raised = false;

  get requested(): boolean {
    return this.raised;
  }

  request(): void {
    this.raised = true;
    for (const handler of [...this.handlers]) handler();
  }

  readonly whenRequested = (handler: () => void): (() => void) => {
    this.handlers.add(handler);
    return () => { this.handlers.delete(handler); };
  };
}
