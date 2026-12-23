interface EndedUnit {
  readonly state: string;
  readonly failedReason?: string;
  readonly lastExit?: { readonly code?: number; readonly signal?: string };
}

export function unitFailedResult(u: EndedUnit): string {
  if (u.failedReason === 'start-limit-hit' || u.failedReason === 'oom-kill') return u.failedReason;
  return u.lastExit?.signal === undefined ? 'exit-code' : 'signal';
}

export function unitResult(u: EndedUnit): string {
  return u.state === 'failed' ? unitFailedResult(u) : 'success';
}
