export class PendingReferences {
  private checks: Array<() => void> = [];
  private cascades: Array<() => void> = [];

  add(check: () => void): void {
    this.checks.push(check);
  }

  addCascade(cascade: () => void): void {
    this.cascades.push(cascade);
  }

  settle(): void {
    for (let cascade = this.cascades.shift(); cascade !== undefined; cascade = this.cascades.shift()) cascade();
    const { checks } = this;
    this.checks = [];
    for (const check of checks) check();
  }
}

export function checkReference(pending: PendingReferences | undefined, check: () => void): void {
  if (pending === undefined) check();
  else pending.add(check);
}
