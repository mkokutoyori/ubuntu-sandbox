const FILETIME_UNIX_EPOCH = 11_644_473_600_000n;

export function toFileTime(moment: Date): bigint {
  return (BigInt(moment.getTime()) + FILETIME_UNIX_EPOCH) * 10_000n;
}

export function fromFileTime(value: bigint): Date {
  return new Date(Number(value / 10_000n - FILETIME_UNIX_EPOCH));
}
