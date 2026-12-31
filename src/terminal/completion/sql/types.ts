export type CompletionKind =
  | 'column' | 'table' | 'view' | 'synonym' | 'schema' | 'alias' | 'cte' | 'function' | 'keyword'
  | 'snippet' | 'type' | 'user' | 'role' | 'tablespace' | 'parameter' | 'sequence' | 'directory' | 'value' | 'hint' | 'history';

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
  readonly signature?: string;
}

export interface RelationInfo {
  readonly name: string;
  readonly kind: 'TABLE' | 'VIEW' | 'SYNONYM';
  readonly rows?: number;
  readonly scope?: 'PUBLIC' | 'PRIVATE';
}

export interface SqlMetadata {
  currentSchema(): string;
  schemas(): readonly string[];
  relations(schema: string): readonly RelationInfo[];
  publicRelations?(): readonly RelationInfo[];
  dictionaryViews(): readonly string[];
  dictionaryViewComment?(name: string): string;
  columns(schema: string, name: string): readonly ColumnInfo[];
  foreignKeys(schema: string, name: string): readonly ForeignKeyInfo[];
  synonymTarget(schema: string | null, name: string): { readonly schema: string; readonly name: string } | null;
  functions(): readonly FunctionInfo[];
  sequences(schema: string): readonly string[];
  writableColumns?(schema: string, name: string, privilege: 'INSERT' | 'UPDATE'): readonly ColumnInfo[] | null;
}
