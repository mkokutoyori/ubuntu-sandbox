/**
 * DBA_DEPENDENCIES — what each view, synonym, materialized view, trigger and
 * stored unit refers to, read from the live catalog: the relations of the SQL
 * they hold (relationReferences), the sequences they number from, the stored
 * units and packages they call, and the SYS packages every PL/SQL unit leans on.
 */

import { columnsOf } from './_columns';
import type { ViewContext } from './types';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { followSynonyms, isRelation } from '../naming/SynonymResolution';
import { typesOfTable, typesOfType } from '../metadata/TypeDependencies';
import { relationReferences } from '../plsql/SqlRelationReferences';

export type DependencyRow = (string | null)[];

export const PLSQL_STANDARD_CONSTRUCTS = /:=|\bIF\b|\bLOOP\b|\bDECLARE\b/i;

const STANDARD_TYPES = /\b(?:NUMBER|VARCHAR2|DATE|INTEGER|BOOLEAN|CHAR|PLS_INTEGER|BINARY_INTEGER|TIMESTAMP|CLOB|BLOB)\b|%(?:ROW)?TYPE/i;

const scrubbed = (source: string): string => source
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/--[^\n]*/g, ' ')
  .replace(/'(?:[^']|'')*'/g, "''");

export function dependencyRows({ catalog, storage, types }: Pick<ViewContext, 'catalog' | 'storage'> & { types?: ViewContext['instance']['types'] }): DependencyRow[] {
    const rows: DependencyRow[] = [];
    const seen = new Set<string>();
    const add = (owner: string, name: string, type: string, refOwner: string, refName: string, refType: string, link: string | null = null, dependency = 'HARD'): void => {
      const key = [owner, name, type, refOwner, refName, refType, link, dependency].join('\u0000');
      if (seen.has(key)) return;
      seen.add(key);
      rows.push([owner, name, type, refOwner, refName, refType, link, dependency]);
    };
    const resolve = (schema: string, qualifier: string | null, name: string): { owner: string; name: string } | null => {
      const target = followSynonyms(storage, { schema: (qualifier ?? schema).toUpperCase(), name: name.toUpperCase() }, {
        exists: candidate => isRelation(storage, catalog, candidate),
        publicFallback: qualifier === null,
      });
      if (!isRelation(storage, catalog, target)) return null;
      const written = { schema: (qualifier ?? schema).toUpperCase(), name: name.toUpperCase() };
      if (isRelation(storage, catalog, written)) return { owner: target.schema, name: target.name };
      const synonym = storage.getSynonym(written.schema, written.name) ?? (qualifier === null ? storage.getSynonym('PUBLIC', written.name) : undefined);
      return synonym !== undefined ? { owner: synonym.owner, name: synonym.name } : { owner: target.schema, name: target.name };
    };
    const units = catalog.getStoredUnits();
    const sqlReferences = (owner: string, name: string, type: string, source: string): void => {
      const text = scrubbed(source);
      for (const reference of relationReferences(text)) {
        const target = resolve(owner, reference.qualifier, reference.name);
        if (target !== null && !(target.owner === owner && target.name === name)) add(owner, name, type, target.owner, target.name, catalog.resolveObjectType(target.owner, target.name));
      }
      for (const anchored of text.matchAll(/(?<![\w.])(?:"?(\w+)"?\s*\.\s*)?"?(\w+)"?\s*(?:\.\s*"?\w+"?\s*)?%\s*(?:ROW)?TYPE\b/gi)) {
        const target = resolve(owner, anchored[1] ?? null, anchored[2]);
        if (target !== null && !(target.owner === owner && target.name === name)) add(owner, name, type, target.owner, target.name, catalog.resolveObjectType(target.owner, target.name));
      }
      for (const sequence of text.matchAll(/(?<![\w.])(?:"?(\w+)"?\s*\.\s*)?"?(\w+)"?\s*\.\s*(?:NEXTVAL|CURRVAL)\b/gi)) {
        const schema = (sequence[1] ?? owner).toUpperCase();
        const sequenceName = sequence[2].toUpperCase();
        if (storage.sequenceExists(schema, sequenceName)) add(owner, name, type, schema, sequenceName, 'SEQUENCE');
      }
      for (const unit of units) {
        if (unit.schema !== owner || (unit.name === name && unit.type === type)) continue;
        if ((unit.type === 'PROCEDURE' || unit.type === 'FUNCTION') && new RegExp(`(?<![\\w.])${unit.name}(?![\\w])`, 'i').test(text)) add(owner, name, type, unit.schema, unit.name, unit.type);
        if (unit.type === 'PACKAGE' && new RegExp(`(?<![\\w.])${unit.name}\\s*\\.`, 'i').test(text)) add(owner, name, type, unit.schema, unit.name, 'PACKAGE');
      }
    };

    for (const view of storage.getAllViews()) sqlReferences(view.schema, view.name, 'VIEW', view.sourceText ?? view.queryText);
    for (const synonym of storage.getAllSynonyms()) {
      if (synonym.dbLink !== undefined) add(synonym.owner, synonym.name, 'SYNONYM', synonym.tableOwner, synonym.tableName, 'NON-EXISTENT', synonym.dbLink);
      else add(synonym.owner, synonym.name, 'SYNONYM', synonym.tableOwner, synonym.tableName, catalog.resolveObjectType(synonym.tableOwner, synonym.tableName));
    }
    for (const view of catalog.getMaterializedViews()) {
      add(view.owner, view.name, 'MATERIALIZED VIEW', view.owner, view.name, 'TABLE', null, 'REF');
      for (const base of view.baseTables) add(view.owner, view.name, 'MATERIALIZED VIEW', base.schema, base.table, catalog.resolveObjectType(base.schema, base.table), null, 'REF');
    }
    const systemTriggers = catalog.systemTriggers().map(trigger => ({ schema: trigger.owner, name: trigger.name, body: trigger.body, tableSchema: null, tableName: null }));
    for (const trigger of [...storage.getAllTriggers(), ...systemTriggers]) {
      if (trigger.tableSchema !== null) add(trigger.schema, trigger.name, 'TRIGGER', trigger.tableSchema, trigger.tableName, 'TABLE');
      if (STANDARD_TYPES.test(trigger.body) || PLSQL_STANDARD_CONSTRUCTS.test(scrubbed(trigger.body)) || /(?<![\w.])(?:DBMS|UTL)_\w+\s*\./i.test(scrubbed(trigger.body))) add(trigger.schema, trigger.name, 'TRIGGER', 'SYS', 'STANDARD', 'PACKAGE');
      sqlReferences(trigger.schema, trigger.name, 'TRIGGER', trigger.body);
    }
    const userTypes = types?.getObjectTypes().filter(type => !type.predefined && !type.incomplete) ?? [];
    for (const type of userTypes) {
      for (const used of typesOfType(types!, type)) add(type.owner, type.typeName, 'TYPE', used.owner, used.typeName, 'TYPE');
      add(type.owner, type.typeName, 'TYPE', 'SYS', 'STANDARD', 'PACKAGE');
    }
    for (const table of userTypes.length === 0 ? [] : storage.getAllTables()) {
      const used = typesOfTable(types!, table);
      if (used.length === 0) continue;
      for (const type of used) add(table.schema, table.name, 'TABLE', type.owner, type.typeName, 'TYPE');
      add(table.schema, table.name, 'TABLE', 'SYS', 'STANDARD', 'PACKAGE');
    }
    for (const unit of units) {
      const subprogram = unit.type === 'PROCEDURE' || unit.type === 'FUNCTION';
      if (unit.type === 'PACKAGE') { if (STANDARD_TYPES.test(unit.body)) add(unit.schema, unit.name, unit.type, 'SYS', 'STANDARD', 'PACKAGE'); continue; }
      if (!subprogram && unit.type !== 'PACKAGE BODY') continue;
      if (unit.type === 'PACKAGE BODY') { add(unit.schema, unit.name, unit.type, unit.schema, unit.name, 'PACKAGE'); }
      if (STANDARD_TYPES.test(`${unit.body} ${unit.returnType ?? ''} ${unit.parameters.map(p => p.dataType).join(' ')}`) || PLSQL_STANDARD_CONSTRUCTS.test(scrubbed(unit.body))) add(unit.schema, unit.name, unit.type, 'SYS', 'STANDARD', 'PACKAGE');
      sqlReferences(unit.schema, unit.name, unit.type, unit.body);
      const declared = scrubbed(`${unit.body} ${unit.returnType ?? ''} ${unit.parameters.map(p => p.dataType).join(' ')}`);
      for (const type of userTypes) {
        if (type.owner === unit.schema && new RegExp(`(?<![\\w.$#])${type.typeName.replace(/[$#]/g, '\\$&')}(?![\\w$#])`, 'i').test(declared)) add(unit.schema, unit.name, unit.type, type.owner, type.typeName, 'TYPE');
      }
      for (const supplied of scrubbed(unit.body).matchAll(/(?<![\w.])((?:DBMS|UTL)_\w+)\s*\./gi)) {
        add(unit.schema, unit.name, unit.type, 'SYS', supplied[1].toUpperCase(), 'PACKAGE');
        add(unit.schema, unit.name, unit.type, 'SYS', 'STANDARD', 'PACKAGE');
      }
      if (unit.type === 'PROCEDURE' && rows.some(row => row[0] === unit.schema && row[1] === unit.name && row[2] === unit.type && row[4] !== 'STANDARD' && row[5] !== 'PROCEDURE' && row[5] !== 'FUNCTION')) add(unit.schema, unit.name, unit.type, 'SYS', 'SYS_STUB_FOR_PURITY_ANALYSIS', 'PACKAGE');
    }
    return rows;
}

registerView({
  name: 'DBA_DEPENDENCIES',
  comment: 'Object dependencies',
  query({ catalog, storage, instance }) {
    return queryResult(
      columnsOf([['OWNER', 'str'], ['NAME', 'str'], ['TYPE', 'str', 18], ['REFERENCED_OWNER', 'str'], ['REFERENCED_NAME', 'str'], ['REFERENCED_TYPE', 'str', 18], ['REFERENCED_LINK_NAME', 'str'], ['DEPENDENCY_TYPE', 'str', 4]]),
      dependencyRows({ catalog, storage, types: instance.types }),
    );
  },
});
