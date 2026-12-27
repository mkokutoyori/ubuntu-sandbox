import type { ParamDecl } from './PlsqlAst';

export type Components = ReadonlySet<string> | null;
export type DeclaredState = 'incomplete' | 'duplicate' | 'undeclared-subprogram';
export type DeclaredRole = 'variable' | 'read-only' | 'exception' | 'subprogram';

export type Nature = 'boolean' | 'scalar';

export interface DeclaredName {
  readonly components: Components;
  readonly state?: DeclaredState;
  readonly role?: DeclaredRole;
  readonly nature?: Nature;
  readonly notNull?: boolean;
  readonly elementNotNull?: boolean;
  readonly nameAt?: number;
  readonly params?: readonly ParamDecl[];
}

export type SemanticScope = ReadonlyMap<string, DeclaredName>;

export const OPAQUE_NAME: DeclaredName = { components: null };
export const INCOMPLETE_NAME: DeclaredName = { components: null, state: 'incomplete' };
