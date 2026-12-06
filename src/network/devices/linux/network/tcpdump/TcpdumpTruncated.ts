let signalled = 0;

export class Truncated extends Error {}

export class LongjmpTruncated extends Truncated {
  constructor() {
    super();
    signalled++;
  }
}

export function truncationSignals(): number {
  return signalled;
}
