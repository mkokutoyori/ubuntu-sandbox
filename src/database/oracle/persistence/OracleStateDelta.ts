import { typesInCreationOrder } from '../metadata/TypeDependencies';
import { Logger } from '@/network/core/Logger';
import type { CatalogPrivilege, CatalogRole, CatalogUser } from '../../engine/catalog/BaseCatalog';
import type { SerializedTable, TablespaceMeta } from '../OracleStorage';
import type { OracleDatabase } from '../OracleDatabase';
import type { QuotaRecord } from '../security/types';
import { DataPumpEngine, EXCLUDED_SCHEMAS, type DataPumpDump } from '../datapump/DataPumpEngine';
import { DictionaryDdl, ddlStatements } from '../metadata/DictionaryDdl';
import { listSchemaObjects, type SchemaObjectKind, type SchemaObjectRef } from '../metadata/SchemaObjects';

export type { SchemaObjectKind, SchemaObjectRef };
import { ROOT_CONTAINER_ID, ROOT_CONTAINER_NAME, type ServiceAttributes } from '../services/DatabaseServiceRegistry';
import type { ApplicationContextDefinition, ApplicationContextType } from '../security/ApplicationContexts';

import type { AwrContents } from '../awr/AwrSnapshotManager';
import type { PreferenceContents } from '../statistics/StatisticsPreferences';
import type { ResourceContents } from '../resource/ResourceManager';
import type { SchedulerContents } from '../scheduler/SchedulerManager';
import { adoptFields, changedFields, revived, saved, type SavedFields, type SavedValue } from './FieldState';

export interface SchemaObjectState extends SchemaObjectRef {
  ddl: string;
}

export interface SchemaTypeState {
  readonly owner: string;
  readonly name: string;
  readonly ddl: string;
  readonly alterations?: readonly string[];
}

export interface OracleDelta {
  users: Array<{ record: CatalogUser; password?: string }>;
  dump: unknown;
  sealedTables?: SerializedTable[];
  quotas?: QuotaRecord[];
  types?: SchemaTypeState[];
  droppedUsers?: string[];
  droppedTables?: Array<{ schema: string; name: string }>;
  objects?: SchemaObjectState[];
  droppedObjects?: SchemaObjectRef[];
  roles?: Array<CatalogRole & { password?: string }>;
  droppedRoles?: string[];
  grants?: OracleGrantDelta;
  profiles?: Array<{ name: string; limits: Array<[string, string]> }>;
  droppedProfiles?: string[];
  tablespaces?: TablespaceMeta[];
  droppedTablespaces?: string[];
  parameters?: { memory: Record<string, string>; spfile: Record<string, string>; spfileReset?: string[] };
  services?: Array<{ name: string; networkName: string; container: string; attributes?: ServiceAttributes }>;
  contexts?: Array<{ namespace: string; schema: string; package: string; type: ApplicationContextType; created: string }>;
  droppedContexts?: string[];
  security?: Readonly<Record<string, SavedFields>>;
  scheduler?: SavedValue;
  auditTrails?: SavedFields;
  awr?: SavedValue;
  resourcePlans?: SavedValue;
  statisticsPreferences?: SavedValue;
}

interface RoleGrantRow { grantee: string; role: string; adminOption: boolean }
interface ColumnGrantRow {
  grantee: string; grantor: string; objectSchema: string; objectName: string;
  columnName: string; privilege: string; grantable: boolean;
}

export interface OracleGrantDelta {
  system: { granted: CatalogPrivilege[]; revoked: CatalogPrivilege[] };
  table: { granted: CatalogPrivilege[]; revoked: CatalogPrivilege[] };
  role: { granted: RoleGrantRow[]; revoked: RoleGrantRow[] };
  column: { granted: ColumnGrantRow[]; revoked: ColumnGrantRow[] };
}

interface DeltaSection {
  capture(live: OracleDatabase, factory: OracleDatabase): Partial<OracleDelta>;
  restore(db: OracleDatabase, delta: OracleDelta): void;
}

const key = (ref: SchemaObjectRef): string => `${ref.kind}:${ref.owner}.${ref.name}`;

function accountSignature(record: CatalogUser, password: string | undefined, provisionedAt: Date): string {
  const { created: _created, lockDate, ...rest } = record;
  const locked = lockDate === null ? null : lockDate.getTime() === provisionedAt.getTime() ? 'PROVISIONED' : lockDate.toISOString();
  return JSON.stringify({ record: rest, locked, password });
}

function reviveUser(record: CatalogUser): CatalogUser {
  const date = (value: Date | string | null): Date | null => (value === null ? null : new Date(value));
  return {
    ...record,
    created: new Date(record.created),
    lockDate: date(record.lockDate),
    expiryDate: date(record.expiryDate),
  };
}

const accounts: DeltaSection = {
  capture(live, factory) {
    const factoryAccounts = new Map(factory.catalog.getAllUsers().map((record) =>
      [record.username, accountSignature(record, factory.catalog.getStoredPassword(record.username), factory.catalog.provisionedAt)]));
    const all = live.catalog.getAllUsers().map((record) => ({
      record,
      password: live.catalog.getStoredPassword(record.username),
    }));
    const users = all.filter((u) => factoryAccounts.get(u.record.username) !== accountSignature(u.record, u.password, live.catalog.provisionedAt));
    const liveNames = new Set(all.map((u) => u.record.username));
    const droppedUsers = [...factoryAccounts.keys()].filter((name) => !liveNames.has(name));
    return {
      users,
      ...(droppedUsers.length > 0 ? { droppedUsers } : {}),
    };
  },
  restore(db, delta) {
    for (const username of delta.droppedUsers ?? []) {
      if (db.catalog.userExists(username)) db.catalog.dropUser(username);
    }
    for (const u of delta.users) {
      db.catalog.createUser(reviveUser(u.record));
      if (u.password !== undefined) db.catalog.setPassword(u.record.username, u.password);
    }
    db.catalog.resumeUserIds();
  },
};

function quotasOfUnrecordedFile(db: OracleDatabase, delta: OracleDelta): QuotaRecord[] {
  const records = db.catalog.getSecurityEngine()?.quotas.records() ?? [];
  const homes = [
    ...delta.users.map(({ record }) => ({ username: record.username, tablespace: record.defaultTablespace })),
    ...(delta.dump as DataPumpDump).tables.map(table => ({ username: table.schema, tablespace: table.tablespace ?? db.catalog.getUser(table.schema)?.defaultTablespace ?? 'USERS' })),
  ];
  return [...records, ...homes.map(home => ({ ...home, maxBytes: -1 }))];
}

const quotas: DeltaSection = {
  capture(live) {
    return { quotas: live.catalog.getSecurityEngine()?.quotas.records() ?? [] };
  },
  restore(db, delta) {
    db.catalog.getSecurityEngine()?.quotas.replaceAll(delta.quotas ?? quotasOfUnrecordedFile(db, delta));
  },
};

const userTypes: DeltaSection = {
  capture(live, factory) {
    const sources = (db: OracleDatabase): SchemaTypeState[] => {
      const dictionary = new DictionaryDdl(db.storage, db.catalog, db.instance.types);
      return typesInCreationOrder(db.instance.types).map(({ owner, typeName }) => {
        const [ddl, ...alterations] = dictionary.typeStatements(owner, typeName);
        return { owner, name: typeName, ddl, ...(alterations.length === 0 ? {} : { alterations }) };
      });
    };
    const shipped = new Set(sources(factory).map(sig));
    const changed = sources(live).filter((type) => !shipped.has(sig(type)));
    return changed.length > 0 ? { types: changed } : {};
  },
  restore(db, delta) {
    for (const type of delta.types ?? []) for (const statement of [...ddlStatements(type.ddl), ...(type.alterations ?? [])]) replay(db, statement, `TYPE:${type.owner}.${type.name}`);
  },
};

function tablesAddedToSystemSchemas(live: OracleDatabase, factory: OracleDatabase): DataPumpDump['tables'] {
  const schemas = live.storage.getSchemas().filter((schema) => EXCLUDED_SCHEMAS.has(schema.toUpperCase()));
  const added = schemas.flatMap((schema) => live.storage.getTableNames(schema)
    .filter((name) => !factory.storage.tableExists(schema, name))
    .map((name) => `${schema}.${name}`));
  return added.length === 0 ? [] : new DataPumpEngine(live).export({ schemas, tables: added }).dump.tables;
}

const tables: DeltaSection = {
  capture(live, factory) {
    const factoryTables = new Map(new DataPumpEngine(factory).export({ full: true }).dump.tables
      .map((t) => [`${t.schema}.${t.name}`, JSON.stringify(t)]));
    const { dump } = new DataPumpEngine(live).export({ full: true });
    const changed = dump.tables.filter((t) => factoryTables.get(`${t.schema}.${t.name}`) !== JSON.stringify(t));
    const liveTables = new Set(dump.tables.map((t) => `${t.schema}.${t.name}`));
    const droppedTables = [...factoryTables.keys()]
      .filter((k) => !liveTables.has(k))
      .map((k) => ({ schema: k.slice(0, k.indexOf('.')), name: k.slice(k.indexOf('.') + 1) }));
    const captured = [...changed, ...tablesAddedToSystemSchemas(live, factory)];
    const sealedTables = captured.filter((t) => live.storage.encryptsRowsOf(t.schema, t.name)).flatMap((t) => live.storage.serializeTable(t.schema, t.name) ?? []);
    const sealedNames = new Set(sealedTables.map((t) => `${t.schema}.${t.table}`));
    return {
      dump: { ...dump, tables: captured.filter((t) => !sealedNames.has(`${t.schema}.${t.name}`)) },
      ...(sealedTables.length > 0 ? { sealedTables } : {}),
      ...(droppedTables.length > 0 ? { droppedTables } : {}),
    };
  },
  restore(db, delta) {
    for (const { schema, name } of delta.droppedTables ?? []) {
      if (db.storage.tableExists(schema, name)) db.storage.dropTable(schema, name);
    }
    const parsed = DataPumpEngine.parse(JSON.stringify(delta.dump));
    if (parsed) new DataPumpEngine(db).import(parsed, { tableExistsAction: 'REPLACE' });
    for (const sealed of delta.sealedTables ?? []) db.storage.loadSegment(sealed);
  },
};

function ddlOf(db: OracleDatabase, ref: SchemaObjectRef): string | null {
  const dictionary = new DictionaryDdl(db.storage, db.catalog, db.instance.types, undefined, (sequence) => sequence.currentValue + sequence.incrementBy);
  return dictionary.ddlOf(ref.kind === 'PACKAGE' ? 'PACKAGE_SPEC' : ref.kind, ref.name, ref.owner)?.trim() ?? null;
}

const CREATION_ORDER: readonly SchemaObjectKind[] = [
  'CLUSTER', 'SEQUENCE', 'VIEW', 'SYNONYM', 'INDEX', 'PROCEDURE', 'FUNCTION', 'PACKAGE', 'PACKAGE_BODY', 'TRIGGER',
];

function dropStatement(ref: SchemaObjectRef, isPublicSynonym: boolean): string {
  const kind = ref.kind === 'PACKAGE_BODY' ? 'PACKAGE BODY' : ref.kind;
  if (ref.kind === 'SYNONYM' && isPublicSynonym) return `DROP PUBLIC SYNONYM "${ref.name}"`;
  return `DROP ${kind} "${ref.owner}"."${ref.name}"`;
}

function replay(db: OracleDatabase, statement: string, subject: string): void {
  const { executor, sid } = db.connectAsSysdba();
  try {
    db.executeSql(executor, statement);
  } catch (error) {
    Logger.warn('oracle', 'persistence.restore-failed', `${subject}: ${String(error)}`);
  } finally {
    db.disconnect(sid);
  }
}

function writtenObjects(db: OracleDatabase): SchemaObjectRef[] {
  const enforcing = new Set(db.storage.getSchemas().flatMap((schema) => db.storage.getTableNames(schema)
    .flatMap((name) => db.storage.getTableMeta(schema, name)?.constraints ?? [])
    .filter((constraint) => constraint.generated === true && constraint.indexName !== undefined)
    .map((constraint) => key({ kind: 'INDEX', owner: schema, name: constraint.indexName! }))));
  return listSchemaObjects(db).filter((ref) => !enforcing.has(key(ref)));
}

const schemaObjects: DeltaSection = {
  capture(live, factory) {
    const factoryDdl = new Map(writtenObjects(factory).map((ref) => [key(ref), ddlOf(factory, ref)]));
    const liveRefs = writtenObjects(live);
    const objects: SchemaObjectState[] = [];
    for (const ref of liveRefs) {
      const ddl = ddlOf(live, ref);
      if (ddl !== null && factoryDdl.get(key(ref)) !== ddl) objects.push({ ...ref, ddl });
    }
    const liveKeys = new Set(liveRefs.map(key));
    const droppedObjects = writtenObjects(factory).filter((ref) => !liveKeys.has(key(ref)));
    return {
      ...(objects.length > 0 ? { objects } : {}),
      ...(droppedObjects.length > 0 ? { droppedObjects } : {}),
    };
  },
  restore(db, delta) {
    for (const ref of delta.droppedObjects ?? []) {
      replay(db, dropStatement(ref, db.storage.getAllSynonyms().some((s) => s.isPublic && s.name === ref.name)), key(ref));
    }
    const ordered = [...(delta.objects ?? [])]
      .sort((a, b) => CREATION_ORDER.indexOf(a.kind) - CREATION_ORDER.indexOf(b.kind));
    for (const object of ordered) {
      const replaceable = object.kind === 'SEQUENCE' || object.kind === 'INDEX';
      if (replaceable && ddlOf(db, object) !== null) replay(db, dropStatement(object, false), key(object));
      for (const statement of ddlStatements(object.ddl)) replay(db, statement, key(object));
    }
  },
};

const sig = (value: unknown): string => JSON.stringify(value);

function changesBetween<T>(live: readonly T[], factory: readonly T[]): { granted: T[]; revoked: T[] } {
  const liveKeys = new Set(live.map(sig));
  const factoryKeys = new Set(factory.map(sig));
  return {
    granted: live.filter((row) => !factoryKeys.has(sig(row))),
    revoked: factory.filter((row) => !liveKeys.has(sig(row))),
  };
}

const roles: DeltaSection = {
  capture(live, factory) {
    const describe = (db: OracleDatabase) => db.catalog.getAllRoles()
      .map((role) => ({ ...role, password: db.catalog.getRolePassword(role.name) }));
    const liveRoles = describe(live);
    const factoryKeys = new Map(describe(factory).map((r) => [r.name, sig(r)]));
    const changed = liveRoles.filter((r) => factoryKeys.get(r.name) !== sig(r));
    const liveNames = new Set(liveRoles.map((r) => r.name));
    const droppedRoles = [...factoryKeys.keys()].filter((name) => !liveNames.has(name));
    return {
      ...(changed.length > 0 ? { roles: changed } : {}),
      ...(droppedRoles.length > 0 ? { droppedRoles } : {}),
    };
  },
  restore(db, delta) {
    for (const name of delta.droppedRoles ?? []) {
      if (db.catalog.roleExists(name)) db.catalog.dropRole(name);
    }
    for (const role of delta.roles ?? []) {
      db.catalog.createRole(role.name, role.authenticationType);
      if (role.password !== undefined) db.catalog.setRolePassword(role.name, role.password);
    }
  },
};

const grants: DeltaSection = {
  capture(live, factory) {
    const system = changesBetween(live.catalog.getSysPrivilegeGrants(), factory.catalog.getSysPrivilegeGrants());
    const table = changesBetween(live.catalog.getTablePrivilegeGrants(), factory.catalog.getTablePrivilegeGrants());
    const role = changesBetween(live.catalog.getRoleGrants(), factory.catalog.getRoleGrants());
    const column = changesBetween(live.catalog.getColumnPrivileges(), factory.catalog.getColumnPrivileges());
    const all = [system, table, role, column];
    if (all.every((c) => c.granted.length === 0 && c.revoked.length === 0)) return {};
    return { grants: { system, table, role, column } as OracleGrantDelta };
  },
  restore(db, delta) {
    if (!delta.grants) return;
    const { system, table, role, column } = delta.grants;
    for (const g of system.revoked) db.catalog.revokeSystemPrivilege(g.grantee, g.privilege);
    for (const g of table.revoked) db.catalog.revokeTablePrivilege(g.grantee, g.privilege, g.objectSchema ?? '', g.objectName ?? '');
    for (const g of role.revoked) db.catalog.revokeRole(g.grantee, g.role);
    for (const g of column.revoked) {
      db.catalog.revokeColumnPrivilege(g.grantee, g.privilege, g.objectSchema, g.objectName, g.columnName);
    }
    for (const g of system.granted) db.catalog.grantSystemPrivilege(g.grantee, g.privilege, g.grantable);
    for (const g of table.granted) {
      db.catalog.grantTablePrivilege(g.grantee, g.privilege, g.objectSchema ?? '', g.objectName ?? '', g.grantable, g.grantor);
    }
    for (const g of role.granted) db.catalog.grantRole(g.grantee, g.role, g.adminOption);
    for (const g of column.granted) {
      db.catalog.grantColumnPrivilege(g.grantee, g.privilege, g.objectSchema, g.objectName, g.columnName, g.grantor, g.grantable);
    }
  },
};

const profiles: DeltaSection = {
  capture(live, factory) {
    const describe = (db: OracleDatabase) =>
      new Map([...db.catalog.getProfiles()].map(([name, limits]) => [name, [...limits].sort()]));
    const liveProfiles = describe(live);
    const factoryProfiles = describe(factory);
    const changed = [...liveProfiles]
      .filter(([name, limits]) => sig(factoryProfiles.get(name)) !== sig(limits))
      .map(([name, limits]) => ({ name, limits: limits as Array<[string, string]> }));
    const droppedProfiles = [...factoryProfiles.keys()].filter((name) => !liveProfiles.has(name));
    return {
      ...(changed.length > 0 ? { profiles: changed } : {}),
      ...(droppedProfiles.length > 0 ? { droppedProfiles } : {}),
    };
  },
  restore(db, delta) {
    for (const name of delta.droppedProfiles ?? []) db.catalog.dropProfile(name);
    for (const profile of delta.profiles ?? []) {
      const limits = new Map(profile.limits);
      if (profile.name === 'DEFAULT' || db.catalog.getProfiles().has(profile.name)) db.catalog.alterProfile(profile.name, limits);
      else db.catalog.createProfile(profile.name, limits);
    }
  },
};

const tablespaces: DeltaSection = {
  capture(live, factory) {
    const factorySig = new Map(factory.storage.getAllTablespaces().map((t) => [t.name, sig(t)]));
    const liveAll = live.storage.getAllTablespaces();
    const changed = liveAll.filter((t) => factorySig.get(t.name) !== sig(t));
    const liveNames = new Set(liveAll.map((t) => t.name));
    const droppedTablespaces = [...factorySig.keys()].filter((name) => !liveNames.has(name));
    return {
      ...(changed.length > 0 ? { tablespaces: changed } : {}),
      ...(droppedTablespaces.length > 0 ? { droppedTablespaces } : {}),
    };
  },
  restore(db, delta) {
    for (const name of delta.droppedTablespaces ?? []) {
      if (db.storage.getTablespace(name)) db.storage.dropTablespace(name);
    }
    for (const ts of delta.tablespaces ?? []) db.storage.restoreTablespace(ts);
  },
};

const parameters: DeltaSection = {
  capture(live, factory) {
    const differing = (liveMap: Map<string, string>, factoryMap: Map<string, string>) =>
      Object.fromEntries([...liveMap].filter(([k, v]) => factoryMap.get(k) !== v));
    const memory = differing(live.instance.getAllParameters(), factory.instance.getAllParameters());
    const liveSpfile = live.instance.getSpfileParameters();
    const spfile = differing(liveSpfile, factory.instance.getSpfileParameters());
    const spfileReset = [...factory.instance.getSpfileParameters().keys()].filter((name) => !liveSpfile.has(name));
    return Object.keys(memory).length + Object.keys(spfile).length + spfileReset.length > 0
      ? { parameters: { memory, spfile, ...(spfileReset.length > 0 ? { spfileReset } : {}) } }
      : {};
  },
  restore(db, delta) {
    for (const [name, value] of Object.entries(delta.parameters?.memory ?? {})) db.instance.setParameter(name, value, 'MEMORY');
    for (const [name, value] of Object.entries(delta.parameters?.spfile ?? {})) db.instance.setParameter(name, value, 'SPFILE');
    for (const name of delta.parameters?.spfileReset ?? []) db.instance.resetParameter(name, 'SPFILE');
  },
};

const services: DeltaSection = {
  capture(live, factory) {
    const created = live.instance.databaseServices.dictionaryServices()
      .filter((service) => service.kind === 'user' && service.networkName !== null
        && !factory.instance.databaseServices.find(service.name, service.containerId))
      .map((service) => ({
        name: service.name, networkName: service.networkName ?? '', container: service.containerName,
        attributes: {
          goal: service.goal, clbGoal: service.clbGoal, dtp: service.dtp, aqHaNotifications: service.aqHaNotifications,
          failover: service.failover, edition: service.edition,
        },
      }));
    return created.length > 0 ? { services: created } : {};
  },
  restore(db, delta) {
    for (const service of delta.services ?? []) {
      const pdb = db.instance.multitenant.findByName(service.container);
      db.instance.databaseServices.create(
        service.name, service.networkName, pdb?.conId ?? ROOT_CONTAINER_ID, pdb?.name ?? ROOT_CONTAINER_NAME, service.attributes);
    }
  },
};

const trustedUnitOf = (context: ApplicationContextDefinition): string => `${context.schema}.${context.package} ${context.type}`;

const contexts: DeltaSection = {
  capture(live, factory) {
    const shipped = factory.catalog.applicationContexts;
    const current = live.catalog.applicationContexts;
    const defined = current.all()
      .filter((context) => {
        const original = shipped.find(context.namespace);
        return original === undefined || trustedUnitOf(original) !== trustedUnitOf(context);
      })
      .map(({ namespace, schema, package: unit, type, created }) => ({ namespace, schema, package: unit, type, created: created.toISOString() }));
    const dropped = shipped.all().filter((context) => current.find(context.namespace) === undefined).map((context) => context.namespace);
    return { ...(defined.length > 0 ? { contexts: defined } : {}), ...(dropped.length > 0 ? { droppedContexts: dropped } : {}) };
  },
  restore(db, delta) {
    for (const namespace of delta.droppedContexts ?? []) db.catalog.applicationContexts.drop(namespace);
    for (const context of delta.contexts ?? []) {
      db.catalog.applicationContexts.define({ ...context, created: new Date(context.created), oracleMaintained: false });
    }
  },
};

interface SecurityStore {
  readonly name: string;
  readonly fields: readonly string[];
  hostIn(db: OracleDatabase): object | undefined;
}

const SECURITY_STORES: readonly SecurityStore[] = [
  {
    name: 'catalog', hostIn: (db) => db.catalog,
    fields: [
      'stmtAuditOpts', 'objAuditOpts', 'defaultObjectAudit', 'fgaPolicies', 'proxyUsers', 'proxyOnlyUsers', 'externalNames', 'defaultRoleSpecs',
      'rlsPolicies', 'rlsPolicyGroups', 'rlsPolicyContexts', 'dvRealms', 'dvRoles', 'dvRealmAuth', 'dvCommandRules', 'dvFactors',
      'dbLinks', 'directories',
    ],
  },
  {
    name: 'auditManagement', hostIn: (db) => db.catalog.auditManagement ?? undefined,
    fields: ['initialized', 'properties', 'lastArchive', 'locations', 'jobs', 'events'],
  },
  { name: 'unifiedPolicies', hostIn: (db) => db.catalog.unifiedPolicies, fields: ['policies', 'contexts'] },
  { name: 'logins', hostIn: (db) => db.catalog.getSecurityEngine()?.loginTracker, fields: ['attempts'] },
  { name: 'passwords', hostIn: (db) => db.catalog.getSecurityEngine()?.passwords, fields: ['history', 'lastChanged', 'forceExpired', 'expiredAt'] },
  { name: 'networkAcls', hostIn: (db) => db.instance.networkAcls, fields: ['acls', 'assignments', 'sequence'] },
  {
    name: 'optimizerStatistics', hostIn: (db) => db.instance.statistics ?? undefined,
    fields: ['tableStats', 'columnStats', 'histogramBuckets', 'indexStats', 'modifications', 'partitionStats', 'partitionIndexStats', 'partitionColumnStats', 'lockedStatistics', 'columnsUsed'],
  },
  { name: 'keystore', hostIn: (db) => db.instance.keystore, fields: ['databaseKeyId'] },
  { name: 'redaction', hostIn: (db) => db.instance.redaction, fields: ['policies', 'columns', 'expressions'] },
];

const security: DeltaSection = {
  capture(live, factory) {
    const changed = SECURITY_STORES.flatMap((store) => {
      const host = store.hostIn(live);
      const original = store.hostIn(factory);
      if (host === undefined || original === undefined) return [];
      const fields = changedFields({ host, provisionedAt: live.catalog.provisionedAt }, { host: original, provisionedAt: factory.catalog.provisionedAt }, store.fields);
      return Object.keys(fields).length === 0 ? [] : [[store.name, fields] as const];
    });
    return changed.length > 0 ? { security: Object.fromEntries(changed) } : {};
  },
  restore(db, delta) {
    for (const store of SECURITY_STORES) {
      const host = store.hostIn(db);
      const state = delta.security?.[store.name];
      if (host !== undefined && state !== undefined) adoptFields(host, state, store.fields);
    }
  },
};

const scheduler: DeltaSection = {
  capture(live) {
    const contents = live.scheduler.contents();
    return Object.values(contents).every(held => !Array.isArray(held) || held.length === 0) ? {} : { scheduler: saved(contents) };
  },
  restore(db, delta) {
    if (delta.scheduler !== undefined) db.scheduler.adoptContents(revived(delta.scheduler) as SchedulerContents);
  },
};

const workloadRepository: DeltaSection = {
  capture(live) {
    const contents = live.instance.awrManager.contents();
    return contents === null ? {} : { awr: saved(contents) };
  },
  restore(db, delta) {
    if (delta.awr !== undefined) db.instance.awrManager.adoptContents(revived(delta.awr) as AwrContents);
  },
};

const resourcePlans: DeltaSection = {
  capture(live, factory) {
    const contents = saved(live.instance.resourceManager.contents());
    return sig(contents) === sig(saved(factory.instance.resourceManager.contents())) ? {} : { resourcePlans: contents };
  },
  restore(db, delta) {
    if (delta.resourcePlans !== undefined) db.instance.resourceManager.adoptContents(revived(delta.resourcePlans) as ResourceContents);
  },
};

const statisticsPreferences: DeltaSection = {
  capture(live) {
    const contents = live.instance.statistics?.preferences.contents();
    return contents === undefined || contents.global.length + contents.tables.length === 0 ? {} : { statisticsPreferences: saved(contents) };
  },
  restore(db, delta) {
    if (delta.statisticsPreferences === undefined) return;
    db.instance.attachStatistics(db.storage).preferences.adoptContents(revived(delta.statisticsPreferences) as PreferenceContents);
  },
};

const AUDIT_TRAILS = ['auditTrail', 'fgaTrail', 'unifiedAuditTrail'] as const;

const auditTrails: DeltaSection = {
  capture(live, factory) {
    const changed = changedFields(
      { host: live.catalog, provisionedAt: live.catalog.provisionedAt }, { host: factory.catalog, provisionedAt: factory.catalog.provisionedAt }, AUDIT_TRAILS,
    );
    return Object.keys(changed).length === 0 ? {} : { auditTrails: changed };
  },
  restore(db, delta) {
    adoptFields(db.catalog, delta.auditTrails ?? {}, AUDIT_TRAILS);
  },
};

const SECTIONS: readonly DeltaSection[] = [
  profiles, roles, accounts, tablespaces, quotas, userTypes, tables, schemaObjects, grants, parameters, services, contexts, security, scheduler, workloadRepository, resourcePlans, statisticsPreferences, auditTrails,
];

const LAST_STORAGE_SECTION = tables;

export function captureOracleDelta(live: OracleDatabase, factory: OracleDatabase): OracleDelta | null {
  const delta = Object.assign({}, ...SECTIONS.map((s) => s.capture(live, factory))) as OracleDelta;
  const empty = delta.users.length === 0
    && (delta.dump as DataPumpDump).tables.length === 0
    && Object.keys(delta).every((k) => k === 'users' || k === 'dump' || k === 'quotas')
    && sig(delta.quotas) === sig(factory.catalog.getSecurityEngine()?.quotas.records() ?? []);
  return empty ? null : delta;
}

export function restoreOracleDelta(db: OracleDatabase, delta: OracleDelta, storageRestored: () => void = () => undefined): void {
  const factoryTrails = Object.fromEntries(AUDIT_TRAILS.map((name) => [name, saved((db.catalog as unknown as Record<string, unknown>)[name])]));
  db.instance.systemTriggers.withoutFiring(() => {
    for (const section of SECTIONS) {
      if (section === auditTrails) adoptFields(db.catalog, factoryTrails, AUDIT_TRAILS);
      section.restore(db, delta);
      if (section === LAST_STORAGE_SECTION) storageRestored();
    }
  });
}
