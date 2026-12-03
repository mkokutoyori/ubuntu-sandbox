export type CompletionKind =
  | 'column' | 'table' | 'view' | 'synonym' | 'schema' | 'alias' | 'cte' | 'function' | 'keyword'
  | 'snippet' | 'type' | 'user' | 'role' | 'tablespace' | 'parameter' | 'sequence' | 'directory' | 'value';

export interface CompletionItem {
  readonly text: string;
  readonly kind: CompletionKind;
  readonly detail?: string;
  readonly documentation?: string;
  readonly tier?: number;
}

export interface ColumnInfo {
  readonly name: string;
  readonly type: string;
  readonly nullable: boolean;
  readonly primaryKey: boolean;
}

export interface ForeignKeyInfo {
  readonly columns: readonly string[];
  readonly refSchema: string;
  readonly refTable: string;
  readonly refColumns: readonly string[];
}

export interface FunctionInfo {
  readonly name: string;
  readonly description: string;
  readonly returns: string;
  readonly kind: 'NORMAL' | 'AGGREGATE' | 'ANALYTIC';
}

export interface RelationInfo {
  readonly name: string;
  readonly kind: 'TABLE' | 'VIEW' | 'SYNONYM';
  readonly rows?: number;
}

export interface SqlMetadata {
  currentSchema(): string;
  schemas(): readonly string[];
  relations(schema: string): readonly RelationInfo[];
  dictionaryViews(): readonly string[];
  columns(schema: string, name: string): readonly ColumnInfo[];
  foreignKeys(schema: string, name: string): readonly ForeignKeyInfo[];
  synonymTarget(schema: string, name: string): { readonly schema: string; readonly name: string } | null;
  functions(): readonly FunctionInfo[];
  sequences(schema: string): readonly string[];
  writableColumns?(schema: string, name: string, privilege: 'INSERT' | 'UPDATE'): readonly ColumnInfo[] | null;
}
