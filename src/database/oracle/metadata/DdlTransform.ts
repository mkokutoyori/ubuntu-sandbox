export interface DdlTransform {
  readonly PRETTY: boolean;
  readonly SQLTERMINATOR: boolean;
  readonly SEGMENT_ATTRIBUTES: boolean;
  readonly SEGMENT_CREATION: boolean;
  readonly STORAGE: boolean;
  readonly TABLESPACE: boolean;
  readonly CONSTRAINTS: boolean;
  readonly REF_CONSTRAINTS: boolean;
  readonly CONSTRAINTS_AS_ALTER: boolean;
  readonly PARTITIONING: boolean;
  readonly FORCE: boolean;
  readonly EMIT_SCHEMA: boolean;
}

export const DEFAULT_DDL_TRANSFORM: DdlTransform = {
  PRETTY: true, SQLTERMINATOR: false, SEGMENT_ATTRIBUTES: true, SEGMENT_CREATION: true, STORAGE: true, TABLESPACE: true,
  CONSTRAINTS: true, REF_CONSTRAINTS: true, CONSTRAINTS_AS_ALTER: false, PARTITIONING: true, FORCE: true, EMIT_SCHEMA: true,
};

export function withTransformParameter(transform: DdlTransform, name: string, value: boolean): DdlTransform | null {
  const parameter = name.toUpperCase();
  if (parameter === 'DEFAULT') return DEFAULT_DDL_TRANSFORM;
  return parameter in DEFAULT_DDL_TRANSFORM ? { ...transform, [parameter]: value } : null;
}

export function unprettied(ddl: string): string {
  return ddl.replace(/^\n/, '\u0000').replace(/\t/g, '').replace(/ ?\n *\)/g, ')').replace(/ \n */g, ' ').replace(/\n */g, ' ').replace('\u0000', '\n').replace(/ {2,}\(/g, ' (');
}
