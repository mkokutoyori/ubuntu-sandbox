let signalled = 0;

export class Truncated extends Error {}

export function signalLongjmp(): void {
  signalled++;
}

export class LongjmpTruncated extends Truncated {
  constructor() {
    super();
    signalLongjmp();
  }
}

export function truncationSignals(): number {
  return signalled;
}
