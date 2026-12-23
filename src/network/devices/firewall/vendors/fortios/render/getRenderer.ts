import type { ViewAccess } from './showRenderer';
import { renderTable, FIXED_TABLE } from '../../../../shells/cli/TextTable';
import { isQuoted, type FortiAttributeSpec, type FortiTableSpec } from '../schema/types';
import type { FortiConfigTree } from '../runtime/FortiConfigTree';
import type { FortiObject } from '../runtime/FortiObject';
import type { FortiTable } from '../runtime/FortiTable';

const FIELD_WIDTH = 20;

interface FieldRow {
  readonly name: string;
  readonly value: string;
}

function fieldValue(spec: FortiAttributeSpec, rawValues: readonly string[]): string {
  const values = spec.getDisplay === undefined ? rawValues : rawValues.map(spec.getDisplay);
  if (values.length === 0) return '';
  if (values.every(value => value === '')) return '';
  if (spec.secret === true || values[0]?.startsWith('ENC ') === true) return '*';
  if (!spec.multiValue || (spec.referenceTo === undefined && !isQuoted(spec))) return values.join(' ');
  return values.map(v => `"${v}"`).join(' ');
}

export function renderObjectFields(object: FortiObject): string[] {
  const rows: FieldRow[] = [];
  for (const spec of object.spec.attributes) {
    if (!object.isAvailable(spec)) continue;
    if (spec.unimplemented && spec.showInGet !== true) continue;
    rows.push({ name: spec.name, value: fieldValue(spec, object.effective(spec.name)) });
  }

  const lines = renderTable<FieldRow>(rows, [
    { header: '', width: FIELD_WIDTH, value: r => r.name },
    { header: '', width: 0, value: r => `: ${r.value}` },
  ], FIXED_TABLE).slice(1);
  const children = (object.spec.children ?? [])
    .filter(child => child.availableWhen === undefined || child.availableWhen(object));
  const placed = new Map<string, string[]>();
  const trailing: string[] = [];
  const blockOf = (child: FortiTableSpec): string[] => {
    const header = `${child.path[child.path.length - 1]}:`;
    if (child.kind === 'table') {
      const label = child.attributes.find(attribute => attribute.readOnly === true)?.name ?? 'name';
      return [header, ...object.childEntries(child.path[child.path.length - 1]).flatMap(entry => [`    == [ ${entry.key} ]`, child.getRowLine ? `    ${child.getRowLine(entry)}` : `    ${label}:     ${entry.key}`])];
    }
    const nested = child.kind === 'object' ? object.childObject(child.path[child.path.length - 1]) : undefined;
    if (nested === undefined) return [header];
    return [header, ...renderObjectFields(nested).map(line => `    ${line}`)];
  };
  const childNames = new Set(children.map(child => child.path[child.path.length - 1]));
  const chained = new Map<string, FortiTableSpec[]>();
  for (const child of children) {
    if (child.getAfter === undefined) continue;
    if (childNames.has(child.getAfter)) { chained.set(child.getAfter, [...(chained.get(child.getAfter) ?? []), child]); continue; }
  }
  const emitted = new Set<FortiTableSpec>();
  const emitWithFollowers = (child: FortiTableSpec): string[] => {
    if (emitted.has(child)) return [];
    emitted.add(child);
    const name = child.path[child.path.length - 1];
    return [...blockOf(child), ...(chained.get(name) ?? []).flatMap(emitWithFollowers)];
  };
  for (const child of children) {
    if (child.getAfter === undefined) { trailing.push(...emitWithFollowers(child)); continue; }
    if (childNames.has(child.getAfter)) continue;
    placed.set(child.getAfter, [...(placed.get(child.getAfter) ?? []), ...emitWithFollowers(child)]);
  }
  const out: string[] = [];
  rows.forEach((row, index) => {
    out.push(lines[index]);
    out.push(...(placed.get(row.name) ?? []));
  });
  return [...out, ...trailing];
}

export function renderTableKeys(table: FortiTable, access: ViewAccess = {}): string[] {
  const out: string[] = [];
  for (const [position, object] of table.all().entries()) {
    if (access.keeps?.(table.spec, object.key) === false) continue;
    out.push(`== [ ${object.key} ]`);
    const keyAttribute = table.spec.attributes.find(attribute => attribute.readOnly === true);
    const label = keyAttribute?.name ?? (table.spec.keyType === 'integer' ? 'policyid' : 'name');
    const columns = (table.spec.getListColumns ?? [])
      .filter(column => object.isExplicit(column))
      .map(column => `   ${column}: ${object.effective(column).join(' ')}`);
    const extras = (table.spec.getListExtras?.(object, position) ?? []).map(extra => `   ${extra}`);
    out.push(`${label}: ${object.key}${columns.join('')}${extras.join('')}`);
  }
  return out;
}

export function renderGet(
  tree: FortiConfigTree, path: readonly string[], key?: string, access: ViewAccess = {},
): string[] | null {
  const spec = tree.spec(path);
  if (!spec) return null;
  if (key !== undefined && access.keeps?.(spec, key) === false) return null;

  if (spec.kind === 'object') return renderObjectFields(tree.singleton(spec));

  const table = tree.table(spec);
  if (key === undefined) return renderTableKeys(table, access);

  const object = table.get(key);
  return object ? renderObjectFields(object) : null;
}
