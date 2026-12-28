import { sddlDaclControl, sddlOwner } from '../../security/Sddl';
import type { AdAccessRule } from './AdTypes';
import { accessRulesOf, securityOfAccessRules } from './gpoSecurity';

export interface ObjectSecurity {
  readonly rules: readonly AdAccessRule[];
  readonly owner?: string;
  readonly isProtected?: true;
}

const PROTECTED_CONTROL = 'PAI';

export function objectSecurityOf(descriptor: string, nameOf: (sid: string) => string): ObjectSecurity {
  const owner = sddlOwner(descriptor);
  return {
    rules: accessRulesOf(descriptor, nameOf),
    ...(owner === null ? {} : { owner }), ...(sddlDaclControl(descriptor).includes('P') ? { isProtected: true } : {}),
  };
}

export function descriptorOf(security: ObjectSecurity, defaultOwner: string, sidOf: (name: string) => string): string {
  return `O:${security.owner ?? defaultOwner}${securityOfAccessRules(security.rules, sidOf, security.isProtected ? PROTECTED_CONTROL : '')}`;
}

export function copiedSecurity(security: ObjectSecurity): ObjectSecurity {
  return { ...security, rules: security.rules.map((rule) => ({ ...rule })) };
}
