export type ApplicationContextType = 'ACCESSED LOCALLY' | 'ACCESSED GLOBALLY' | 'INITIALIZED EXTERNALLY' | 'INITIALIZED GLOBALLY';

export interface ApplicationContextDefinition {
  readonly namespace: string;
  readonly schema: string;
  readonly package: string;
  readonly type: ApplicationContextType;
  readonly created: Date;
  readonly oracleMaintained: boolean;
}

export interface ContextValue {
  readonly namespace: string;
  readonly attribute: string;
  readonly value: string | null;
}

export interface GlobalContextValue extends ContextValue {
  readonly username: string | null;
  readonly clientIdentifier: string | null;
}

export const CONTEXT_OBJECT_NAMESPACE = 21;

export const BUILT_IN_CONTEXT_NAMESPACE = 'USERENV';

const SHIPPED_CONTEXTS: ReadonlyArray<readonly [string, string, string, ApplicationContextType]> = [
  ['DBFS_CONTEXT', 'SYS', 'DBMS_DBFS_CONTENT_ADMIN', 'ACCESSED GLOBALLY'],
  ['DR$APPCTX', 'CTXSYS', 'DRIXMD', 'ACCESSED LOCALLY'],
  ['GLOBAL_AQCLNTDB_CTX', 'SYS', 'DBMS_AQJMS', 'ACCESSED GLOBALLY'],
  ['LBAC$LABELS', 'LBACSYS', 'LBAC_CACHE', 'ACCESSED LOCALLY'],
  ['LBAC_CTX', 'LBACSYS', 'LBAC_CACHE', 'ACCESSED LOCALLY'],
  ['LSBY_APPLY_CONTEXT', 'SYS', 'DBMS_LOGSTDBY_CONTEXT', 'ACCESSED LOCALLY'],
  ['LT_CTX', 'WMSYS', 'LT_CTX_PKG', 'ACCESSED LOCALLY'],
  ['MAC$FACTOR', 'DVSYS', 'DBMS_MACSEC', 'ACCESSED LOCALLY'],
  ['OPG_CTX', 'MDSYS', 'OPG_CTX', 'ACCESSED GLOBALLY'],
  ['OPG_CTX_SESSION', 'MDSYS', 'OPG_CTX_SESSION', 'ACCESSED LOCALLY'],
  ['ORA_OLS_SESSION_LABELS', 'LBACSYS', 'SA_AUDIT_ADMIN', 'ACCESSED LOCALLY'],
  ['REGISTRY$CTX', 'SYS', 'DBMS_REGISTRY_SYS', 'ACCESSED LOCALLY'],
  ['SDO_SEM_CTX', 'MDSYS', 'SDO_SEM_CTX', 'ACCESSED GLOBALLY'],
  ['SDO_SEM_CTX_SESSION', 'MDSYS', 'SDO_SEM_CTX_SESSION', 'ACCESSED LOCALLY'],
  ['SDO_SEM_HTTP_CTX', 'MDSYS', 'SDO_SEM_HTTP_CTX', 'ACCESSED LOCALLY'],
  ['SDO_SEM_UPDATE_CTX', 'MDSYS', 'SDO_SEM_UPDATE_CTX', 'ACCESSED LOCALLY'],
  ['SHARD_CTX', 'GSMADMIN_INTERNAL', 'DBMS_GSM_POOLADMIN', 'ACCESSED LOCALLY'],
  ['SHARD_CTX2', 'GSMADMIN_INTERNAL', 'DBMS_GSM_UTILITY', 'ACCESSED LOCALLY'],
];

export class ApplicationContextCatalog {
  private readonly definitions = new Map<string, ApplicationContextDefinition>();

  constructor(installed: Date) {
    for (const [namespace, schema, pkg, type] of SHIPPED_CONTEXTS) {
      this.definitions.set(namespace, { namespace, schema, package: pkg, type, created: installed, oracleMaintained: true });
    }
  }

  isTaken(namespace: string): boolean {
    return namespace.toUpperCase() === BUILT_IN_CONTEXT_NAMESPACE || this.definitions.has(namespace);
  }

  define(definition: ApplicationContextDefinition): void {
    this.definitions.set(definition.namespace, definition);
  }

  drop(namespace: string): boolean {
    return this.definitions.delete(namespace);
  }

  find(namespace: string): ApplicationContextDefinition | undefined {
    return this.definitions.get(namespace);
  }

  all(): ApplicationContextDefinition[] {
    return [...this.definitions.values()];
  }

  isGloballyAccessed(namespace: string): boolean {
    return this.definitions.get(namespace)?.type === 'ACCESSED GLOBALLY';
  }

  trusts(namespace: string, callingUnit: string | null): boolean {
    const definition = this.definitions.get(namespace);
    return definition !== undefined && callingUnit === `${definition.schema}.${definition.package}`;
  }
}

export class GlobalContextStore {
  private values: GlobalContextValue[] = [];

  set(entry: GlobalContextValue): void {
    this.values = this.values.filter(value => !sameSlot(value, entry));
    this.values.unshift(entry);
  }

  clear(namespace: string, clientIdentifier: string | null, attribute: string | null): void {
    this.values = this.values.filter(value => value.namespace !== namespace
      || (attribute !== null && value.attribute !== attribute)
      || (clientIdentifier !== null && value.clientIdentifier !== clientIdentifier));
  }

  visibleValue(namespace: string, attribute: string, username: string, clientIdentifier: string | null): GlobalContextValue | undefined {
    return this.values.find(value => value.namespace === namespace && value.attribute === attribute
      && (value.username === null || value.username === username)
      && (value.clientIdentifier === null || value.clientIdentifier === clientIdentifier));
  }

  entries(): readonly GlobalContextValue[] {
    return this.values;
  }

  reset(): void {
    this.values = [];
  }
}

function sameSlot(a: GlobalContextValue, b: GlobalContextValue): boolean {
  return a.namespace === b.namespace && a.attribute === b.attribute && a.username === b.username && a.clientIdentifier === b.clientIdentifier;
}
