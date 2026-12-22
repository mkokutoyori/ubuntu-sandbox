import { errnoName, errnoNumber, isErrno } from '@/network/core/Errno';

export function auditNameToErrno(name: string): number {
  const negative = name.startsWith('-');
  const key = negative ? name.slice(1) : name;
  if (!isErrno(key)) return 0;
  return negative ? -errnoNumber(key) : errnoNumber(key);
}

export function errnoToName(error: number): string | null {
  return error < 0 ? null : errnoName(error);
}
