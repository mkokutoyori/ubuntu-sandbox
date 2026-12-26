export interface WriteSignal {
  readonly name: string;
  readonly childPid: number;
}

export class RedirectWriteError extends Error {
  constructor(readonly reason: string, readonly signal?: WriteSignal) {
    super(reason);
  }
}
