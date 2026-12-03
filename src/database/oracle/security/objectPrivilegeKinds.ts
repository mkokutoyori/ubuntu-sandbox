export type GrantableObjectKind = 'TABLE' | 'VIEW' | 'SEQUENCE' | 'PROCEDURE' | 'FUNCTION' | 'PACKAGE' | 'TYPE' | 'DIRECTORY';

export const ALL_OBJECT_PRIVILEGES: Readonly<Record<GrantableObjectKind, readonly string[]>> = {
  TABLE: ['ALTER', 'ASSERTION REFERENCES', 'DEBUG', 'DELETE', 'FLASHBACK', 'INDEX', 'INSERT', 'ON COMMIT REFRESH', 'QUERY REWRITE', 'READ', 'REFERENCES', 'SELECT', 'UPDATE'],
  VIEW: ['DEBUG', 'DELETE', 'FLASHBACK', 'INSERT', 'MERGE VIEW', 'ON COMMIT REFRESH', 'QUERY REWRITE', 'READ', 'REFERENCES', 'SELECT', 'UPDATE'],
  SEQUENCE: ['ALTER', 'SELECT'],
  PROCEDURE: ['DEBUG', 'EXECUTE'],
  FUNCTION: ['DEBUG', 'EXECUTE'],
  PACKAGE: ['DEBUG', 'EXECUTE'],
  TYPE: ['DEBUG', 'EXECUTE'],
  DIRECTORY: ['EXECUTE', 'READ', 'WRITE'],
};

const PROGRAM_KINDS: ReadonlySet<GrantableObjectKind> = new Set(['PROCEDURE', 'FUNCTION', 'PACKAGE']);

export function objectPrivilegeRefusal(kind: GrantableObjectKind, privilege: string): 'ORA_02224' | 'ORA_02225' | 'ORA_02205' | 'ORA_02204' | 'ORA_02305' | null {
  const upper = privilege.toUpperCase();
  if (PROGRAM_KINDS.has(kind)) return upper === 'EXECUTE' || upper === 'DEBUG' ? null : 'ORA_02225';
  if (kind === 'SEQUENCE') return upper === 'SELECT' || upper === 'ALTER' ? null : 'ORA_02205';
  if (kind === 'VIEW') return ['ALTER', 'INDEX', 'EXECUTE'].includes(upper) ? 'ORA_02204' : null;
  if (kind === 'TYPE') return ['EXECUTE', 'DEBUG', 'UNDER'].includes(upper) ? null : 'ORA_02305';
  if (kind === 'TABLE') return upper === 'EXECUTE' || upper === 'WRITE' ? 'ORA_02224' : null;
  return null;
}

export const OBJECT_PRIVILEGE_NAMES: ReadonlySet<string> = new Set([
  'ALTER', 'ASSERTION REFERENCES', 'DEBUG', 'DELETE', 'EXECUTE', 'FLASHBACK', 'INDEX', 'INSERT', 'MERGE VIEW', 'ON COMMIT REFRESH',
  'QUERY REWRITE', 'READ', 'REFERENCES', 'SELECT', 'UNDER', 'UPDATE', 'WRITE', 'USE',
]);

export function isAllObjectPrivileges(privilege: string): boolean {
  const upper = privilege.toUpperCase();
  return upper === 'ALL' || upper === 'ALL PRIVILEGES';
}
