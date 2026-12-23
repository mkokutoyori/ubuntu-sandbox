import { FortiMessages, FORTI_CONFIG_RETURN } from '../FortiMessages';
import { referencesTo } from './references';
import type { FortiAttributeSpec, FortiCommitContext, FortiDerivedEntry, FortiTableSpec } from '../schema/types';
import { FortiConfigTree } from './FortiConfigTree';
import { FortiObject, type FortiObjectSnapshot } from './FortiObject';
import { FortiTable, type MovePosition } from './FortiTable';
import { FortiValidator } from './FortiValidator';
import { clearOf, ENC_PREFIX } from './secretEncoding';
import { reservedCharacterHint, reservedCharacterIn } from '../schema/reservedCharacters';

export interface TableFrame {
  readonly kind: 'table';
  readonly table: FortiTable;
}

export interface ObjectFrame {
  readonly kind: 'object';
  readonly object: FortiObject;
  readonly existed: boolean;
  readonly snapshot: FortiObjectSnapshot;
  readonly owner: FortiTable | null;
  promptLabel?: string;
}

export type FortiFrame = TableFrame | ObjectFrame;

export interface FortiConfigChange {
  readonly action: 'Add' | 'Edit' | 'Delete';
  readonly path: readonly string[];
  readonly key?: string;
  readonly attributes: readonly string[];
}

function changedAttributes(
  snapshot: FortiObjectSnapshot, object: FortiObject,
): readonly string[] {
  const changed: string[] = [];
  for (const spec of object.spec.attributes) {
    const before = (snapshot.values.get(spec.name) ?? []).join(' ');
    const after = (object.explicit(spec.name) ?? []).join(' ');
    if (before !== after) changed.push(spec.name);
  }
  return changed;
}

export interface NavigatorDeps {
  readonly tree: FortiConfigTree;
  readonly validator: FortiValidator;
  readonly commitContext: () => FortiCommitContext;
  readonly onConfigured?: (change: FortiConfigChange) => void;
  readonly expandVariables?: (value: string) => string;
}

const EMPTY = '';
const INVALID_ADDRESS_CODE = -8;
const NEW_ENTRY_PREFIX = "new entry '";

function isPredefined(table: FortiTable, key: string): boolean {
  return table.spec.predefined?.includes(key) === true || table.isSeeded(key);
}

export class FortiNavigator {
  private readonly stack: FortiFrame[] = [];

  constructor(private readonly deps: NavigatorDeps) {}

  depth(): number {
    return this.stack.length;
  }

  suspend(): () => void {
    const held = this.stack.splice(0);
    return () => { this.stack.push(...held); };
  }

  frames(): readonly FortiFrame[] {
    return [...this.stack];
  }

  private top(): FortiFrame | undefined {
    return this.stack[this.stack.length - 1];
  }

  currentObject(): FortiObject | undefined {
    const frame = this.top();
    return frame?.kind === 'object' ? frame.object : undefined;
  }

  currentTable(): FortiTable | undefined {
    const frame = this.top();
    return frame?.kind === 'table' ? frame.table : undefined;
  }

  currentSpec(): FortiTableSpec | undefined {
    const frame = this.top();
    if (!frame) return undefined;
    return frame.kind === 'table' ? frame.table.spec : frame.object.spec;
  }

  label(): string | null {
    const frame = this.top();
    if (!frame) return null;
    if (frame.kind === 'table') return lastPathWord(frame.table.spec);
    const spec = frame.object.spec;
    return spec.kind === 'object' ? lastPathWord(spec) : frame.promptLabel ?? frame.object.key;
  }

  descend(words: readonly string[]): string {
    if (words.length === 0) return FortiMessages.incompleteObject(FORTI_CONFIG_RETURN);

    const parent = this.currentObject();
    if (parent && !parent.spec.scopeOnly) return this.descendChild(parent, words);

    if (!parent && this.currentTable()) {
      return FortiMessages.commandFail(
        '`config` from inside a table needs an object opened with `edit` first.',
      );
    }

    const spec = this.deps.tree.spec(words);
    if (!spec) {
      if (this.deps.tree.branchNames(words).length > 0) return FortiMessages.incompleteObject(FORTI_CONFIG_RETURN);
      return this.descendWithKeyOnConfigLine(words);
    }
    if (spec.unavailable) return FortiMessages.commandFail(spec.unavailable);
    if (spec.requiresMultiVdom === true && (this.deps.tree.setting('system global', 'vdom-mode')[0] ?? 'no-vdom') === 'no-vdom') {
      return FortiMessages.unknownPath(words.join(' '), 'config', words[words.length - 1]);
    }

    if (spec.kind === 'object') {
      const object = this.deps.tree.singleton(spec);
      this.stack.push({
        kind: 'object', object, existed: true, snapshot: object.snapshot(), owner: null,
      });
      return EMPTY;
    }

    this.stack.push({ kind: 'table', table: this.deps.tree.table(spec) });
    return EMPTY;
  }

  private descendWithKeyOnConfigLine(words: readonly string[]): string {
    const spec = words.length > 1 ? this.deps.tree.spec(words.slice(0, -1)) : undefined;
    if (!spec || spec.keyOnConfigLine !== true) {
      return FortiMessages.unknownPath(words.join(' '));
    }
    if (spec.unavailable) return FortiMessages.commandFail(spec.unavailable);

    this.stack.push({ kind: 'table', table: this.deps.tree.table(spec) });
    const opened = this.edit(words[words.length - 1]);
    if (opened !== EMPTY && !opened.startsWith(NEW_ENTRY_PREFIX)) this.stack.pop();
    return opened;
  }

  private descendChild(parent: FortiObject, words: readonly string[]): string {
    if (words.length === 2 && parent.child(words[0])?.spec.keyOnConfigLine === true) {
      const keyed = parent.child(words[0])!;
      this.stack.push({ kind: 'table', table: keyed });
      const opened = this.edit(words[1]);
      if (opened !== EMPTY && !opened.startsWith(NEW_ENTRY_PREFIX)) this.stack.pop();
      return opened;
    }
    if (words.length !== 1) return FortiMessages.unknownPath(words.join(' '));

    const single = parent.childObject(words[0]);
    if (single && single.spec.availableWhen !== undefined && !single.spec.availableWhen(parent)) {
      return FortiMessages.unknownPath(words[0]);
    }
    if (single) {
      this.stack.push({
        kind: 'object', object: single, existed: true,
        snapshot: single.snapshot(), owner: null,
      });
      return EMPTY;
    }

    const child = parent.child(words[0]);
    if (!child) return FortiMessages.unknownPath(words[0]);
    if (child.spec.availableWhen !== undefined && !child.spec.availableWhen(parent)) {
      return FortiMessages.unknownPath(words[0]);
    }

    if (child.spec.unavailable) return FortiMessages.commandFail(child.spec.unavailable);
    this.stack.push({ kind: 'table', table: child });
    return EMPTY;
  }

  edit(key: string | undefined): string {
    const frame = this.top();
    if (!frame) return FortiMessages.outsideTable('edit');
    if (frame.kind === 'object') {
      return FortiMessages.notATable(frame.object.spec.path.join(' '));
    }
    if (key === undefined) return EMPTY;

    const table = frame.table;
    const spec = table.spec;
    const resolved = unquote(key);

    if (resolved === '') return FortiMessages.valueDetail('empty table name', '', -56);
    const earlyRejection = spec.keyType === 'integer' ? spec.keyRejects?.(resolved) : null;
    if (earlyRejection) return FortiMessages.rejection(earlyRejection.lines, resolved, earlyRejection.code);
    if (spec.keyType === 'integer' && !/^\d+$/.test(resolved)) return FortiMessages.invalidInteger(resolved);
    if (spec.keyType === 'integer' && Number(resolved) > 4294967294) {
      return FortiMessages.outOfRange(spec.keyName ?? 'id', resolved, 0, 4294967294);
    }

    const keyRejection = spec.keyRejects?.(resolved);
    if (keyRejection) return FortiMessages.rejection(keyRejection.lines, resolved, keyRejection.code);

    const lateRejection = spec.keyRefusedAfterAdd?.(resolved);
    if (lateRejection && !table.has(resolved)) return FortiMessages.addedThenRejected(resolved, lateRejection.lines, lateRejection.code);

    const keyAttribute = spec.attributes[0];
    if (keyAttribute?.referenceTo !== undefined && keyAttribute.datasourceReference === true && !table.has(resolved)) {
      if (!this.deps.validator.referenceResolves(keyAttribute, resolved)) return FortiMessages.valueDetail('entry not found in datasource', resolved, -3);
    }

    const refusedKey = this.refusedKey(resolved);
    if (refusedKey) return refusedKey;

    const full = this.refusedWhenFull(table, resolved);
    if (full) return full;

    if (spec.fixedKeys && !spec.fixedKeys.includes(resolved)) {
      return FortiMessages.unknownKey(resolved);
    }

    const existed = table.has(resolved);
    const object = table.ensure(resolved);
    if (!existed) {
      for (const [name, values] of Object.entries(spec.creationDefaults ?? {})) object.set(name, [...values]);
      object.fillCreatedEntries();
    }
    this.stack.push({
      kind: 'object', object, existed, snapshot: object.snapshot(), owner: table,
    });
    return existed ? EMPTY : `${NEW_ENTRY_PREFIX}${object.key}' added`;
  }

  set(attribute: string | undefined, rawValues: readonly string[]): string {
    const values = rawValues.map(value => (value === "''" ? '""' : value));
    const object = this.currentObject();
    if (!object) return FortiMessages.setOutside(this.currentTable());
    if (attribute === undefined) return FortiMessages.incomplete('an attribute');

    const spec = object.attribute(attribute);
    if (!spec) {
      return FortiMessages.unknownAttribute(attribute, object.spec.path.join(' '));
    }
    if (!object.isAvailable(spec)) {
      return FortiMessages.parseError(
        spec.hiddenErrorAt === 'value' ? values[0] ?? attribute : attribute,
        `\`${attribute}\` does not apply in the current configuration of this object.`,
      );
    }

    const stored = spec.secret === true && values.length === 2 && values[0] === 'ENC';
    let cleaned: string[];
    if (stored) {
      cleaned = [clearOf(`${ENC_PREFIX}${values[1]}`)];
    } else {
      const verdict = this.deps.validator.validate(spec, values, object);
      if (!verdict.ok) return this.keepsWhatItHolds(spec, values, object) ? EMPTY : verdict.error;
      const expanded = verdict.values.map(
        value => this.deps.expandVariables?.(unquote(value)) ?? unquote(value));
      cleaned = spec.secret === true ? [decodeStoredSecret(expanded)] : expanded.map(value => spec.canonical?.(value) ?? value);
    }

    object.set(attribute, cleaned);
    spec.appliesImmediately?.(cleaned, {
      ...this.deps.commitContext(), position: -1,
    });
    for (const [name, replacement] of Object.entries(spec.replacesOnSet ?? {})) {
      if (replacement === null) object.unset(name);
      else object.set(name, replacement);
    }
    for (const [name, implied] of Object.entries(spec.impliesOnSet?.(cleaned, object) ?? {})) {
      if (!object.isExplicit(name)) object.set(name, implied);
    }
    const adjustment = spec.adjustsOnSet?.(cleaned) ?? null;
    if (adjustment === null) return spec.noticeOnSet?.(cleaned, object) ?? EMPTY;
    object.set(adjustment.attribute, [...adjustment.values]);
    return adjustment.notice;
  }

  private keepsWhatItHolds(spec: FortiAttributeSpec, raw: readonly string[], object: FortiObject): boolean {
    if (spec.unimplemented === undefined && spec.unimplementedValues === undefined) return false;
    const held = object.effective(spec.name);
    return held.length === raw.length && raw.length > 0 && raw.every((value, index) => unquote(value) === held[index]);
  }

  unset(attribute: string | undefined): string {
    const object = this.currentObject();
    if (!object) return FortiMessages.outsideObject('unset');
    if (attribute === undefined) return FortiMessages.incomplete('an attribute');
    if (!object.attribute(attribute)) {
      return FortiMessages.unknownAttribute(attribute, object.spec.path.join(' '));
    }

    const refusal = object.attribute(attribute)?.unsetRefusal?.(object) ?? null;
    if (refusal !== null) return FortiMessages.rejection(refusal.lines, attribute, refusal.code, false, true);
    object.unset(attribute);
    return EMPTY;
  }

  append(attribute: string | undefined, values: readonly string[]): string {
    return this.listVerb('append', attribute, values,
      (object, name, cleaned) => object.appendTo(name, cleaned));
  }

  select(attribute: string | undefined, values: readonly string[]): string {
    return this.listVerb('select', attribute, values,
      (object, name, cleaned) => object.keepOnly(name, cleaned));
  }

  unselect(attribute: string | undefined, values: readonly string[]): string {
    return this.listVerb('unselect', attribute, values,
      (object, name, cleaned) => object.removeFrom(name, cleaned));
  }

  private listVerb(
    verb: string,
    attribute: string | undefined,
    values: readonly string[],
    apply: (object: FortiObject, name: string, cleaned: string[]) => void,
  ): string {
    const object = this.currentObject();
    if (!object) return FortiMessages.outsideObject(verb);
    if (attribute === undefined) return FortiMessages.incomplete('an attribute');

    const spec = object.attribute(attribute);
    if (!spec) return FortiMessages.unknownAttribute(attribute, object.spec.path.join(' '));
    if (!spec.multiValue) return FortiMessages.notMultiValue(verb, attribute);
    if (values.length === 0) return FortiMessages.incomplete('at least one value');

    const cleaned = values.map(unquote);
    if (verb === 'append') {
      const verdict = this.deps.validator.validate(spec, cleaned);
      if (!verdict.ok) return verdict.error;
    }

    apply(object, attribute, cleaned);
    return EMPTY;
  }

  next(): string {
    const frame = this.top();
    if (!frame) return FortiMessages.outsideObject('next');
    if (frame.kind !== 'object') return FortiMessages.outsideObject('next');
    if (frame.owner === null) return FortiMessages.outsideObject('next');

    this.assignPendingKey(frame);
    const refusal = this.commit(frame.object);
    if (refusal) {
      this.discard(frame);
      return FortiMessages.commitFailed(refusal);
    }

    this.announce(frame);
    this.stack.pop();
    return this.leaveNotice(frame);
  }

  settlePendingKey(): void {
    const frame = this.top();
    if (frame?.kind === 'object') this.assignPendingKey(frame);
  }

  private leaveNotice(frame: ObjectFrame): string {
    return frame.object.spec.noticeOnLeave?.(frame.object, {
      created: !frame.existed, attributes: changedAttributes(frame.snapshot, frame.object),
    }) ?? EMPTY;
  }

  private assignPendingKey(frame: ObjectFrame): void {
    const owner = frame.owner;
    if (!owner || owner.spec.keyType !== 'integer' || frame.object.key !== '0') return;
    frame.promptLabel = '0';
    owner.rename('0', owner.nextFreeIntegerKey());
  }

  private discard(frame: ObjectFrame): void {
    this.stack.pop();
    if (!frame.existed && frame.owner) frame.owner.remove(frame.object.key);
    else frame.object.restore(frame.snapshot);
  }

  end(): string {
    const frame = this.top();
    if (!frame) return EMPTY;

    if (frame.kind === 'object') {
      this.assignPendingKey(frame);
      const refusal = this.commit(frame.object);
      if (refusal) return this.leaveRefused(frame, refusal);

      this.announce(frame);
      this.stack.pop();
      if (this.currentTable() !== undefined) this.stack.pop();
      return this.leaveNotice(frame);
    }

    this.stack.pop();
    return EMPTY;
  }

  refuseLeaving(verb: 'next' | 'end', refusal: string): string {
    const frame = this.top();
    if (!frame || frame.kind !== 'object') return EMPTY;
    if (verb === 'end') return this.leaveRefused(frame, refusal);
    this.discard(frame);
    return FortiMessages.commitFailed(refusal);
  }

  private leaveRefused(frame: ObjectFrame, refusal: string): string {
    this.discard(frame);
    if (frame.existed || !frame.owner) this.reapplyImmediate(frame.object);
    if (this.currentTable() !== undefined) this.stack.pop();
    return FortiMessages.endRefused(refusal);
  }

  abortToRoot(): void {
    while (this.stack.length > 0) this.end();
  }

  abort(): string {
    const frame = this.stack.pop();
    if (frame === undefined) return EMPTY;
    if (frame.kind !== 'object') return EMPTY;
    if (!frame.existed && frame.owner) frame.owner.remove(frame.object.key);
    else {
      frame.object.restore(frame.snapshot);
      this.reapplyImmediate(frame.object);
    }
    if (this.currentTable() !== undefined) this.stack.pop();
    return EMPTY;
  }

  private reapplyImmediate(object: FortiObject): void {
    for (const spec of object.availableAttributes()) {
      if (!spec.appliesImmediately) continue;
      spec.appliesImmediately(object.effective(spec.name), this.deps.commitContext());
    }
  }

  delete(key: string | undefined): string {
    const table = this.currentTable();
    if (!table || table.spec.verbs?.delete === false) return FortiMessages.outsideTable('delete');
    if (key === undefined) return EMPTY;

    const resolved = unquote(key);
    if (table.spec.keyType === 'integer' && !/^\d+$/.test(resolved)) return FortiMessages.invalidInteger(resolved);
    const deletedKeyAttribute = table.spec.attributes[0];
    if (!table.has(resolved) && deletedKeyAttribute?.datasourceReference === true && deletedKeyAttribute.referenceTo !== undefined
      && !this.deps.validator.referenceResolves(deletedKeyAttribute, resolved)) return FortiMessages.valueDetail('entry not found in datasource', resolved, -3);
    const badKey = table.has(resolved) ? null : table.spec.keyRejects?.(resolved) ?? null;
    if (badKey !== null && badKey.code === INVALID_ADDRESS_CODE) return FortiMessages.rejection(badKey.lines, resolved, badKey.code);
    if (!table.has(resolved)) return FortiMessages.deleteMissing(resolved);
    if (isPredefined(table, resolved)) {
      return FortiMessages.commandFail(
        'Entry is predefined and cannot be deleted.');
    }
    const followers = this.followersOf(table, resolved);
    const holders = this.holdersBeyond(followers, table.spec.path, resolved);
    if (holders > 0) return FortiMessages.entryInUse(holders);
    table.remove(resolved);

    table.spec.onDelete?.(resolved, this.deps.commitContext());
    for (const entry of followers) this.removeDerived(entry);
    this.deps.onConfigured?.({
      action: 'Delete', path: table.spec.path, key: resolved, attributes: [],
    });
    return EMPTY;
  }

  private followersOf(table: FortiTable, key: string): readonly FortiDerivedEntry[] {
    const object = table.get(key);
    return object === undefined ? [] : (table.spec.derivedEntries?.(object) ?? []).filter(entry => entry.followsOwner === true);
  }

  private holdersBeyond(followers: readonly FortiDerivedEntry[], path: readonly string[], key: string): number {
    const own = new Set(followers.map(entry => `${entry.path.join('.')}/${entry.key}`));
    const others = referencesTo(this.deps.tree, path, key).filter(held => !own.has(`${held.table}/${held.key}`));
    const ofFollowers = followers.filter(entry => entry.path.join(' ') !== path.join(' '))
      .flatMap(entry => referencesTo(this.deps.tree, entry.path, entry.key));
    return others.length + ofFollowers.length;
  }

  private removeDerived(entry: FortiDerivedEntry): void {
    const spec = this.deps.tree.spec(entry.path);
    if (spec === undefined || !this.deps.tree.table(spec).remove(entry.key)) return;
    spec.onDelete?.(entry.key, this.deps.commitContext());
  }

  purge(): string {
    const table = this.currentTable();
    if (!table) return FortiMessages.outsideTable('purge');

    const context = this.deps.commitContext();
    for (const key of table.keys()) {
      if (isPredefined(table, key)) continue;
      const followers = this.followersOf(table, key);
      if (!table.remove(key)) continue;
      table.spec.onDelete?.(key, context);
      for (const entry of followers) this.removeDerived(entry);
    }
    return EMPTY;
  }

  private refusedWhenFull(table: FortiTable, key: string): string | null {
    if (table.has(key)) return null;

    const context = { ...this.deps.commitContext(), position: -1 };
    const ceiling = table.spec.maxEntries?.(context);
    if (ceiling !== undefined && table.keys().length >= ceiling) {
      if (table.spec.maxEntriesAsReturnCode === true) return FortiMessages.maxEntriesReached();
      return FortiMessages.commandFail(
        `maximum number of entries has been reached (${ceiling}).`);
    }

    const configuredCeiling = table.spec.maxUserEntries?.(context);
    if (configuredCeiling === undefined) return null;
    const configured = table.keys().filter(name => !isPredefined(table, name)).length;
    if (configured < configuredCeiling) return null;
    return FortiMessages.commandFail(
      `maximum number of entries has been reached (${configuredCeiling}).`);
  }

  private refusedKey(key: string): string | null {
    const character = reservedCharacterIn(key);
    if (character === null) return null;
    return FortiMessages.valueError(key, reservedCharacterHint(character));
  }

  clone(words: readonly string[]): string {
    const table = this.currentTable();
    if (!table || table.spec.verbs?.clone === false) return FortiMessages.outsideTable('clone');

    const parsed = parsePair(words, 'to');
    if (!parsed) return FortiMessages.incomplete('`clone <key> to <new-key>`');
    if (parsed.from === parsed.to) return FortiMessages.cloneToItself();
    const refused = this.refusedKey(parsed.to);
    if (refused) return refused;
    if (table.spec.keyType === 'integer' && !/^\d+$/.test(parsed.to)) return FortiMessages.invalidInteger(parsed.to);
    if (!table.has(parsed.from)) return FortiMessages.tableEntryNotFound('entry', parsed.from);
    if (table.has(parsed.to)) return FortiMessages.duplicate(parsed.to);

    const copy = table.clone(parsed.from, parsed.to);
    if (!copy) return FortiMessages.commandFail('the copy failed.');

    this.commit(copy, table);
    return EMPTY;
  }

  rename(words: readonly string[]): string {
    const table = this.currentTable();
    if (!table || table.spec.verbs?.rename === false) return FortiMessages.outsideTable('rename');

    const parsed = parsePair(words, 'to');
    if (!parsed) return FortiMessages.incomplete('`rename <key> to <new-key>`');
    const refused = this.refusedKey(parsed.to);
    if (refused) return refused;
    if (!table.has(parsed.from)) return FortiMessages.tableEntryNotFound('name', parsed.from);
    if (table.has(parsed.to)) return FortiMessages.renameOverwriteQuestion();

    table.spec.onDelete?.(parsed.from, this.deps.commitContext());
    table.rename(parsed.from, parsed.to);
    const renamed = table.get(parsed.to);
    if (renamed) this.commit(renamed, table);
    return EMPTY;
  }

  renameOverwritePair(words: readonly string[]): { from: string; to: string } | null {
    const table = this.currentTable();
    if (!table || table.spec.verbs?.rename === false) return null;
    const parsed = parsePair(words, 'to');
    if (!parsed || this.refusedKey(parsed.to)) return null;
    return table.has(parsed.from) && table.has(parsed.to) ? { from: parsed.from, to: parsed.to } : null;
  }

  overwriteRename(from: string, to: string): void {
    const table = this.currentTable();
    if (!table) return;
    table.spec.onDelete?.(to, this.deps.commitContext());
    table.remove(to);
    this.rename([from, 'to', to]);
  }

  move(words: readonly string[]): string {
    const table = this.currentTable();
    if (!table || table.spec.verbs?.move === false) return FortiMessages.outsideTable('move');
    if (!table.spec.ordered && table.spec.verbs?.move !== true) {
      return FortiMessages.notOrdered('move', table.spec.path.join(' '));
    }

    const [key, positionWord, target] = words;
    if (!key || !positionWord || !target) {
      return FortiMessages.incomplete('`move <key> {before|after} <key>`');
    }
    if (positionWord !== 'before' && positionWord !== 'after') {
      return FortiMessages.parseError(positionWord, 'expected `before` or `after`.');
    }
    if (!table.move(unquote(key), positionWord as MovePosition, unquote(target))) {
      return FortiMessages.moveFailed();
    }

    this.recommitTable(table);
    return EMPTY;
  }

  deleteEveryObject(): void {
    const base = { ...this.deps.commitContext(), position: -1 };
    const tables = [...this.deps.tree.existingTables()]
      .sort((a, b) => b.spec.renderOrder - a.spec.renderOrder);
    for (const table of tables) {
      const onDelete = table.spec.onDelete;
      if (onDelete === undefined) continue;
      for (const key of table.keys()) {
        if (isPredefined(table, key)) continue;
        try { onDelete(key, base); } catch { continue; }
      }
    }
  }

  commitDefaults(spec: FortiTableSpec): void {
    if (spec.kind !== 'object' || spec.onCommit === undefined) return;
    const object = this.deps.tree.singleton(spec);
    spec.onCommit(object, { ...this.deps.commitContext(), position: -1 });
  }

  commitEntries(spec: FortiTableSpec): void {
    if (spec.kind !== 'table' || spec.onCommit === undefined) return;
    const table = this.deps.tree.table(spec);
    for (const object of table.all()) this.commit(object, table);
  }

  private commit(object: FortiObject, owner?: FortiTable | null): string | void {
    const table = owner ?? this.ownerOf(object);
    const position = table ? table.keys().indexOf(object.key) : -1;
    const context = { ...this.deps.commitContext(), position };
    const refusal = object.spec.onCommit?.(object, context);
    if (!refusal) {
      const defaults = { ...(object.spec.commitDefaults ?? {}), ...(object.spec.commitDefaultsFrom?.(object, context) ?? {}) };
      for (const [name, values] of Object.entries(defaults)) {
        if (!object.isExplicit(name)) object.set(name, [...values]);
      }
    }
    return refusal;
  }

  private materialise(object: FortiObject, changed: readonly string[], existed: boolean): void {
    for (const entry of object.spec.derivedEntries?.(object) ?? []) {
      const spec = this.deps.tree.spec(entry.path);
      if (spec === undefined) continue;
      const table = this.deps.tree.table(spec);
      if (!table.has(entry.key) && existed && entry.followsOwner !== true && !changed.includes('role')) continue;
      const derived = table.ensure(entry.key);
      for (const [name, values] of Object.entries(entry.values)) derived.set(name, [...values]);
      if (entry.inCurrentVdom === true && !derived.isExplicit('vdom')) derived.set('vdom', [this.deps.commitContext().vdom]);
      this.commit(derived, table);
    }
  }

  private announce(frame: ObjectFrame): void {
    const changed = changedAttributes(frame.snapshot, frame.object);
    this.materialise(frame.object, changed, frame.existed);
    const announce = this.deps.onConfigured;
    if (!announce) return;
    if (!frame.existed) {
      announce({
        action: 'Add', path: frame.object.spec.path,
        key: frame.owner ? frame.object.key : undefined, attributes: changed,
      });
      return;
    }
    if (changed.length === 0) return;
    announce({
      action: 'Edit', path: frame.object.spec.path,
      key: frame.owner ? frame.object.key : undefined, attributes: changed,
    });
  }

  private ownerOf(object: FortiObject): FortiTable | null {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const frame = this.stack[i];
      if (frame.kind === 'object' && frame.object === object) return frame.owner;
    }
    return null;
  }

  private recommitTable(table: FortiTable): void {
    const base = this.deps.commitContext();
    for (const key of table.keys()) table.spec.onDelete?.(key, base);
    table.all().forEach((object, position) => {
      table.spec.onCommit?.(object, { ...base, position });
    });
  }
}

export function unquote(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1);
  }
  return value;
}

function parsePair(
  words: readonly string[], keyword: string,
): { from: string; to: string } | null {
  const at = words.indexOf(keyword);
  if (at !== 1 || words.length !== 3) return null;
  return { from: unquote(words[0]), to: unquote(words[2]) };
}

function lastPathWord(spec: { path: readonly string[] }): string {
  return spec.path[spec.path.length - 1];
}

function decodeStoredSecret(values: readonly string[]): string {
  const joined = values.join(' ');
  return joined.startsWith(ENC_PREFIX) ? clearOf(joined) : joined;
}
