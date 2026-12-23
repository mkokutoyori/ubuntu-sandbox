export class RedirectWriteError extends Error {
  constructor(readonly reason: string, readonly signal?: string) {
    super(reason);
  }
}
