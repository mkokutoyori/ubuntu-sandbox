/**
 * DBA_SOURCE — PL/SQL unit source lines, from the stored-units provider.
 */

import type { TypeRegistry } from '../metadata/TypeRegistry';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';

const UNIT_START = /^\s*create\s+(?:or\s+replace\s+)?(?:(?:non)?editionable\s+)?/i;

export function declaredNoneditionable(source: string): boolean {
  return /^\s*create\s+(?:or\s+replace\s+)?noneditionable\b/i.test(source);
}
const COMPILED_UNIT = /^(?:procedure|function|package)\b/i;
const OWNER_PREFIX = /^((?:procedure|function|package(?:\s+body)?)\s+)("?[\w$#]+"?\s*\.\s*)/i;

export function dictionarySourceLines(sourceLines: readonly string[]): string[] {
  const lines = sourceLines.map(line => line.replace(/\s+$/, ''));
  if (lines.length === 0) return lines;
  lines[0] = lines[0].replace(UNIT_START, '').replace(OWNER_PREFIX, (_all, keyword: string, owner: string) => keyword + ' '.repeat(owner.length));
  const last = lines.length - 1;
  if (!lines[last].endsWith(';') && !COMPILED_UNIT.test(lines[0])) lines[last] += ';';
  return lines;
}

export function typeSourceLines(types: TypeRegistry, owner: string, typeName: string, version = types.versionOf(owner, typeName)): string[] {
  const lines = dictionarySourceLines(types.sourceLinesOf(owner, typeName, version));
  if (version > 1 && types.alterationsOf(owner, typeName).length > 0) lines[lines.length - 1] = lines[lines.length - 1].replace(/;$/, '');
  return lines;
}

const ORIGIN_CON_ID = 1;

registerView({
  name: 'DBA_SOURCE',
  comment: 'PL/SQL source code',
  query({ catalog, storage, instance }) {
    const rows: (string | number)[][] = [];
    for (const u of catalog.getStoredUnits()) {
      const lines = dictionarySourceLines(u.sourceLines);
      for (let i = 0; i < lines.length; i++) {
        rows.push([u.schema, u.name, u.type, i + 1, lines[i], ORIGIN_CON_ID]);
      }
    }
    const systemTriggers = instance.systemTriggers.list().map(trigger => ({ schema: trigger.owner, name: trigger.name, sourceText: trigger.sourceText }));
    for (const trigger of [...storage.getAllTriggers(), ...systemTriggers]) {
      if (!trigger.sourceText) continue;
      const lines = dictionarySourceLines(trigger.sourceText.replace(/;\s*$/, '').split('\n'));
      if ('callsRoutine' in trigger && trigger.callsRoutine === true) lines[lines.length - 1] = lines[lines.length - 1].replace(/;$/, '');
      for (let i = 0; i < lines.length; i++) rows.push([trigger.schema, trigger.name, 'TRIGGER', i + 1, lines[i], ORIGIN_CON_ID]);
    }
    for (const type of instance.types.getObjectTypes()) {
      const lines = typeSourceLines(instance.types, type.owner, type.typeName);
      for (let i = 0; i < lines.length; i++) rows.push([type.owner, type.typeName, 'TYPE', i + 1, lines[i], ORIGIN_CON_ID]);
    }
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(30) },
        { name: 'NAME', dataType: oracleVarchar2(30) },
        { name: 'TYPE', dataType: oracleVarchar2(12) },
        { name: 'LINE', dataType: oracleNumber(10) },
        { name: 'TEXT', dataType: oracleVarchar2(4000) },
        { name: 'ORIGIN_CON_ID', dataType: oracleNumber(10) },
      ],
      rows
    );
  },
});
