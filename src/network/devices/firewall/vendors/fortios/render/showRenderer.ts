import { encodeSecret } from '../runtime/secretEncoding';
import {
  isQuoted, keyAttributeName,
  type FortiAttributeSpec, type FortiTableSpec,
} from '../schema/types';
import type { FortiConfigTree } from '../runtime/FortiConfigTree';
import type { FortiObject } from '../runtime/FortiObject';
import type { FortiTable } from '../runtime/FortiTable';

const STEP = '    ';
const VDOM_TABLE = ['vdom'];

export interface ViewAccess {
  readonly visible?: (spec: FortiTableSpec) => boolean;
  readonly keeps?: (spec: FortiTableSpec, key: string) => boolean;
}

export interface ShowOptions extends ViewAccess {
  readonly full: boolean;
  readonly exported?: boolean;
}

export function escapeForConfig(value: string): string {
  return value.split('\\').join('\\\\').split('"').join('\\"').split("'").join("\\'");
}

export function renderValue(spec: FortiAttributeSpec, values: readonly string[]): string {
  if (spec.secret === true) return `ENC ${encodeSecret(values.join(' '))}`;
  if (spec.quoteValue) {
    return values.map(
      v => (spec.quoteValue?.(v) === true ? `"${escapeForConfig(v)}"` : v)).join(' ');
  }
  if (!isQuoted(spec)) return values.join(' ');
  return values.map(v => `"${escapeForConfig(v)}"`).join(' ');
}


export function renderKey(spec: FortiTableSpec, key: string): string {
  if (spec.quotedKey !== undefined) {
    return spec.quotedKey ? `"${escapeForConfig(key)}"` : key;
  }
  return spec.keyType === 'integer' || spec.keyType === 'address'
    ? key : `"${escapeForConfig(key)}"`;
}

function holdsDefault(spec: FortiAttributeSpec, values: readonly string[]): boolean {
  const fallback = spec.defaultValue ?? [];
  if (fallback.length === 0) return values.every(value => value === '');
  return fallback.length === values.length && fallback.every((value, index) => value === values[index]);
}

function shownAttributes(spec: FortiTableSpec, full: boolean): readonly FortiAttributeSpec[] {
  const order = spec.showOrder;
  if (order === undefined || full) return spec.attributes;
  const listed = order.flatMap(name => spec.attributes.filter(attribute => attribute.name === name));
  return [...listed, ...spec.attributes.filter(attribute => !order.includes(attribute.name))];
}

function anchorIndex(spec: FortiTableSpec, full: boolean, name: string, seen: readonly string[] = []): number {
  const anchor = spec.children?.find(child => child.path[child.path.length - 1] === name)?.getAfter;
  if (anchor === undefined || seen.includes(anchor)) return -1;
  const index = shownAttributes(spec, full).findIndex(attribute => attribute.name === anchor);
  return index >= 0 ? index : anchorIndex(spec, full, anchor, [...seen, name]);
}

function attributeLines(
  object: FortiObject, options: ShowOptions, indent: string,
): { line: string; order: number }[] {
  const out: { line: string; order: number }[] = [];
  const key = keyAttributeName(object.spec);
  for (const [order, spec] of shownAttributes(object.spec, options.full).entries()) {
    if (spec.name === key) continue;
    if (!object.isAvailable(spec)) continue;
    if (spec.unimplemented && (spec.showInGet !== true || !(options.full || (object.isExplicit(spec.name) && !holdsDefault(spec, object.effective(spec.name)))))) continue;
    if (spec.showInGet === false && !object.isExplicit(spec.name)) continue;
    if (spec.hidden === true && options.exported !== true) continue;
    const alwaysShown = spec.showDefault === true || object.spec.shownAtCreation?.includes(spec.name) === true;
    if (!options.full && !object.isExplicit(spec.name) && !alwaysShown) continue;

    const values = object.effective(spec.name);
    if (spec.omittedAt !== undefined && options.exported !== true && values[0] === spec.omittedAt && (!options.full || values[0] === '')) continue;
    if (spec.unsetWhenEmpty === true && (options.full || alwaysShown) && values.every(value => value === '' || value === spec.unsetAt)) {
      out.push({ order, line: `${indent}unset ${spec.name}` });
      continue;
    }
    if (values.length === 0) {
      if (options.full && spec.secret === true) {
        out.push({ order, line: `${indent}set ${spec.name} ${renderValue(spec, values)}` });
        continue;
      }
      if (options.full && object.spec.fullShowsEmpty === true && spec.omittedWhenEmpty !== true) out.push({ order, line: spec.multiValue === true ? `${indent}unset ${spec.name}` : `${indent}set ${spec.name} ''` });
      continue;
    }
    if (!options.full && options.exported !== true && !alwaysShown && object.spec.creationDefaults?.[spec.name] === undefined
      && holdsDefault(spec, values)) continue;
    const rendered = renderValue(spec, values);
    out.push({ order, line: `${indent}set ${spec.name} ${rendered === '' || (spec.secret !== true && values.every(value => value === '')) ? "''" : rendered}` });
  }
  return out;
}

function childLines(object: FortiObject, options: ShowOptions, indent: string): { lines: string[]; after?: number }[] {
  const out: { lines: string[]; after?: number }[] = [];
  for (const name of object.childNames()) {
    const availableWhen = object.childSpec(name)?.availableWhen;
    if (availableWhen !== undefined && !availableWhen(object)) continue;
    const lines: string[] = [];
    const table = object.child(name);
    if (table) {
      if (table.size() === 0) continue;
      if (table.spec.keyOnConfigLine === true) {
        for (const entry of table.all()) {
          lines.push(`${indent}config ${name} ${renderKey(table.spec, entry.key)}`, ...objectLines(entry, options, indent + STEP), `${indent}end`);
        }
      } else {
        lines.push(`${indent}config ${name}`, ...tableBody(table, options, indent + STEP), `${indent}end`);
      }
    } else {
      const single = object.childObject(name);
      if (!single) continue;
      const body = objectLines(single, options, indent + STEP);
      if (body.length === 0 && single.spec.showWhenEmpty !== true) continue;
      lines.push(`${indent}config ${name}`, ...body, `${indent}end`);
    }
    const index = anchorIndex(object.spec, options.full, name);
    out.push({ lines, after: index >= 0 ? index : undefined });
  }
  return out;
}

function objectLines(object: FortiObject, options: ShowOptions, indent: string): string[] {
  const attributes = attributeLines(object, options, indent);
  const children = childLines(object, options, indent);
  const merged: string[] = [];
  const emitted = new Set<number>();
  attributes.forEach(attribute => {
    children.forEach((child, index) => {
      if (child.after !== undefined && !emitted.has(index) && attribute.order > child.after) {
        merged.push(...child.lines);
        emitted.add(index);
      }
    });
    merged.push(attribute.line);
  });
  children.forEach((child, index) => { if (!emitted.has(index)) merged.push(...child.lines); });
  return merged;
}

function tableBody(
  table: FortiTable, options: ShowOptions, indent: string, only?: string,
): string[] {
  const out: string[] = [];
  for (const object of table.all()) {
    if (only !== undefined && object.key !== only) continue;
    if (options.keeps?.(table.spec, object.key) === false) continue;
    out.push(`${indent}edit ${renderKey(table.spec, object.key)}`);
    out.push(...objectLines(object, options, indent + STEP));
    out.push(`${indent}next`);
  }
  return out;
}

export function renderTableConfig(
  table: FortiTable, options: ShowOptions, only?: string,
): string[] {
  const path = table.spec.path.join(' ');
  if (table.spec.keyOnConfigLine === true) {
    return keyedTableConfig(table, options, path, only);
  }
  return [`config ${path}`, ...tableBody(table, options, STEP, only), 'end'];
}

function keyedTableConfig(
  table: FortiTable, options: ShowOptions, path: string, only?: string,
): string[] {
  const out: string[] = [];
  for (const object of table.all()) {
    if (only !== undefined && object.key !== only) continue;
    const body = objectLines(object, options, STEP);
    if (body.length === 0) continue;
    out.push(`config ${path} ${renderKey(table.spec, object.key)}`, ...body, 'end');
  }
  return out;
}

export function renderSingletonConfig(
  object: FortiObject, options: ShowOptions,
): string[] {
  const path = object.spec.path.join(' ');
  return [`config ${path}`, ...objectLines(object, options, STEP), 'end'];
}

export function renderPath(
  tree: FortiConfigTree, path: readonly string[], options: ShowOptions,
  key?: string,
): string[] | null {
  const spec = tree.spec(path);
  if (!spec) return null;

  if (spec.kind === 'table') {
    const table = tree.table(spec);
    if (key !== undefined && (!table.has(key) || options.keeps?.(spec, key) === false)) return null;
    return renderTableConfig(table, options, key);
  }
  if (key !== undefined) return null;
  return renderSingletonConfig(tree.singleton(spec), options);
}

export function renderNestedConfig(object: FortiObject, options: ShowOptions): string[] {
  if (object.spec.kind === 'table') {
    const table = object.spec.path[object.spec.path.length - 1];
    return [`config ${table}`, `${STEP}edit ${renderKey(object.spec, object.key)}`, ...objectLines(object, options, STEP + STEP), `${STEP}next`, 'end'];
  }
  return [`config ${object.key}`, ...objectLines(object, options, STEP), 'end'];
}

export function renderNestedTable(table: FortiTable, options: ShowOptions): string[] {
  return [`config ${table.spec.path[table.spec.path.length - 1]}`, ...tableBody(table, options, STEP), 'end'];
}

export function renderWholeConfig(tree: FortiConfigTree, options: ShowOptions): string[] {
  const out: string[] = [];
  for (const spec of tree.populatedPaths()) {
    if (options.visible?.(spec) === false) continue;
    out.push(...(renderPath(tree, spec.path, options) ?? []));
  }
  return out;
}

export function renderMultiVdomConfig(tree: FortiConfigTree, header: string, vdoms: readonly string[], options: ShowOptions): string[] {
  const seen = (spec: FortiTableSpec): boolean => options.visible?.(spec) !== false;
  const registry = tree.spec(VDOM_TABLE);
  const global = renderWholeConfig(tree, { ...options, visible: (spec) => seen(spec) && spec.scope !== 'vdom' && spec !== registry });
  return [
    header,
    ...(renderPath(tree, VDOM_TABLE, options) ?? []),
    ...(global.length === 0 ? [] : ['config global', ...global, 'end']),
    ...vdoms.flatMap((vdom) => {
      const own = tree.within(vdom, () => renderWholeConfig(tree, { ...options, visible: (spec) => seen(spec) && spec.scope === 'vdom' }));
      return own.length === 0 ? [] : ['config vdom', `edit ${vdom}`, ...own, 'end'];
    }),
  ];
}
