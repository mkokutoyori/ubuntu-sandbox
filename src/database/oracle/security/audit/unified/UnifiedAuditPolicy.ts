import type { UnifiedActionComponent } from './AuditableActions';

export interface UnifiedObjectAction {
  action: string;
  objectSchema: string;
  objectName: string;
  objectType: string;
}

export interface UnifiedComponentAction {
  component: UnifiedActionComponent;
  action: string;
  objectName?: string;
  objectType?: string;
}

export type EvaluationScope = 'STATEMENT' | 'SESSION' | 'INSTANCE';

export interface UnifiedAuditPolicy {
  name: string;
  privileges: string[];
  standardActions: string[];
  objectActions: UnifiedObjectAction[];
  componentActions: UnifiedComponentAction[];
  roles: string[];
  condition: string | null;
  evaluation: EvaluationScope | null;
  onlyToplevel: boolean;
  container: 'CURRENT' | 'ALL';
  oracleSupplied: boolean;
  enabledFor: PolicyEnablement[];
}

export type EnablementKind = 'BY USER' | 'EXCEPT USER' | 'BY GRANTED ROLE' | 'ALL USERS';

export interface PolicyEnablement {
  kind: EnablementKind;
  entity: string | null;
  success: boolean;
  failure: boolean;
}

export interface UnifiedAuditEvent {
  user: string;
  action: string;
  returncode: number;
  privilegesUsed: readonly string[];
  objectOwner: string | null;
  objectName: string | null;
  objectType: string | null;
  component: UnifiedActionComponent;
  topLevel: boolean;
  grantedRoles: () => readonly string[];
}
