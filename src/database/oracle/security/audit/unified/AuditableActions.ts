import { auditActionNumber } from '../classic/AuditActionCatalog';
import { UNIFIED_AUDIT_ACTION_GROUPS_19C } from './unifiedAuditActions19c';

export type UnifiedActionComponent = 'Standard' | 'Datapump' | 'Direct path API' | 'Label Security' | 'XS' | 'Database Vault' | 'Protocol';

export const COMPONENT_KEYWORDS: Readonly<Record<string, UnifiedActionComponent>> = {
  DATAPUMP: 'Datapump',
  DIRECT_LOAD: 'Direct path API',
  OLS: 'Label Security',
  XS: 'XS',
  DV: 'Database Vault',
  PROTOCOL: 'Protocol',
};

const spelled = (name: string): string => name.toUpperCase().replace(/\s+/g, ' ');

const AUDITABLE_NAMES: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  UNIFIED_AUDIT_ACTION_GROUPS_19C.map(({ component, auditable }) => [component, new Set(auditable.map(([, name]) => spelled(name)))]),
);

const TYPE_NUMBERS: ReadonlyMap<string, number> = new Map(UNIFIED_AUDIT_ACTION_GROUPS_19C.map(({ component, type }) => [component, type]));

const ACTION_NUMBERS: ReadonlyMap<string, ReadonlyMap<string, number>> = new Map(
  UNIFIED_AUDIT_ACTION_GROUPS_19C.map(({ component, auditable, recordedOnly }) =>
    [component, new Map([...recordedOnly, ...auditable].map(([action, name]) => [spelled(name), action]))]),
);

const ACCEPTED_BUT_UNLISTED: ReadonlySet<string> = new Set([
  'ALTER CUBE', 'CREATE CUBE', 'DEBUG CONNECT', 'DEBUG PROCEDURE', 'EXECUTE DIRECTORY', 'READ DIRECTORY', 'TRANSLATE SQL', 'WRITE DIRECTORY',
]);

export const isStandardAction = (name: string): boolean => isComponentAction('Standard', name) || ACCEPTED_BUT_UNLISTED.has(spelled(name));

export function isComponentAction(component: UnifiedActionComponent, action: string): boolean {
  return AUDITABLE_NAMES.get(component)?.has(spelled(action)) ?? false;
}

export const unifiedAuditTypeNumber = (component: string): number => TYPE_NUMBERS.get(component) ?? 0;

export function unifiedActionNumber(component: string, name: string): number {
  return ACTION_NUMBERS.get(component)?.get(spelled(name)) ?? auditActionNumber(name);
}

export interface AuditableSystemAction {
  readonly type: number;
  readonly component: string;
  readonly action: number;
  readonly name: string;
}

export function auditableSystemActions(): AuditableSystemAction[] {
  return UNIFIED_AUDIT_ACTION_GROUPS_19C.flatMap(({ type, component, auditable }) =>
    auditable.map(([action, name]) => ({ type, component, action, name })));
}
