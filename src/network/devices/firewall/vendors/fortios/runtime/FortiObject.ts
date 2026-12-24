import { uuidFromSeed } from '../../../../host/hardware/HardwareIdentity';
import {
  attributeMap, childMap, attributeArity, keyAttributeName, EMPTY_ENVIRONMENT,
  type FortiAttributeSpec, type FortiObjectView, type FortiSchemaEnvironment,
  type FortiTableSpec,
} from '../schema/types';
import { FortiTable } from './FortiTable';

type PosedValue = readonly string[] | (() => string);

export interface FortiObjectSnapshot {
  readonly values: ReadonlyMap<string, PosedValue>;
  readonly children: ReadonlyMap<string, unknown>;
}

export class FortiObject implements FortiObjectView {
  private readonly values = new Map<string, PosedValue>();
  private readonly childTables = new Map<string, FortiTable>();
  private readonly childSingletons = new Map<string, FortiObject>();
  private readonly attributes: ReadonlyMap<string, FortiAttributeSpec>;
  private readonly keyAttribute: string | undefined;

  constructor(
    readonly spec: FortiTableSpec,
    public key: string,
    private readonly env: FortiSchemaEnvironment = EMPTY_ENVIRONMENT,
    private readonly parent?: FortiObject,
  ) {
    this.attributes = attributeMap(spec);
    if (this.attributes.has('uuid') && spec.noAutoUuid !== true) this.values.set('uuid', [uuidFromSeed(`fortios:${spec.path.join(' ')}:${key}`)]);
    for (const [name, factoryValue] of Object.entries(spec.factorySettings ?? {})) this.values.set(name, [...factoryValue]);
    this.keyAttribute = keyAttributeName(spec);
    for (const [name, childSpec] of childMap(spec)) {
      if (childSpec.kind === 'object') {
        this.childSingletons.set(name, new FortiObject(childSpec, name, env, this));
        continue;
      }
      const childTable = new FortiTable(childSpec, env, this);
      for (const predefinedKey of childSpec.predefined ?? []) childTable.ensure(predefinedKey);
      this.childTables.set(name, childTable);
    }
  }

  setting(path: string, attribute: string): readonly string[] {
    return this.env.setting(path, attribute);
  }

  hasPhysicalKey(): boolean {
    return this.env.isPhysicalPort?.(this.key) ?? false;
  }

  parentObject(): FortiObject | undefined {
    return this.parent;
  }

  childEntries(name: string): readonly FortiObject[] {
    return this.childTables.get(name)?.all() ?? [];
  }

  childSetting(name: string, attribute: string): readonly string[] {
    return this.childSingletons.get(name)?.effective(attribute) ?? [];
  }

  childGroup(name: string): FortiObject | undefined {
    return this.childSingletons.get(name);
  }

  childObject(name: string): FortiObject | undefined {
    return this.childSingletons.get(name);
  }

  childSpec(name: string): FortiTableSpec | undefined {
    return this.childTables.get(name)?.spec ?? this.childSingletons.get(name)?.spec;
  }

  attribute(name: string): FortiAttributeSpec | undefined {
    return this.attributes.get(name);
  }

  attributeNames(): readonly string[] {
    return this.spec.attributes.map(a => a.name);
  }

  availableAttributes(): readonly FortiAttributeSpec[] {
    return this.spec.attributes.filter(a => this.isAvailable(a));
  }

  isAvailable(attribute: FortiAttributeSpec): boolean {
    return attribute.availableWhen === undefined || attribute.availableWhen(this);
  }

  child(name: string): FortiTable | undefined {
    return this.childTables.get(name);
  }

  childNames(): readonly string[] {
    return [...this.childTables.keys(), ...this.childSingletons.keys()];
  }

  set(name: string, values: readonly string[]): void {
    this.values.set(name, [...values]);
  }

  setOnFirstRead(name: string, read: () => string): void {
    this.values.set(name, read);
  }

  private posedValue(name: string): readonly string[] | undefined {
    const posed = this.values.get(name);
    if (typeof posed !== 'function') return posed;
    const read = [posed()];
    this.values.set(name, read);
    return read;
  }

  unset(name: string): void {
    this.values.delete(name);
  }

  isExplicit(name: string): boolean {
    return this.values.has(name);
  }

  explicit(name: string): readonly string[] | undefined {
    return this.posedValue(name);
  }

  explicitNames(): readonly string[] {
    return this.spec.attributes
      .filter(a => this.values.has(a.name))
      .map(a => a.name);
  }

  effective(name: string): readonly string[] {
    if (name === this.keyAttribute) return [this.key];

    const posed = this.posedValue(name);
    if (posed !== undefined) return posed;
    const attribute = this.attributes.get(name);
    return attribute?.liveValue?.(this.key, this.env) ?? attribute?.defaultValue ?? [];
  }

  string(name: string): string {
    return this.effective(name)[0] ?? '';
  }

  integer(name: string): number {
    return Number.parseInt(this.effective(name)[0] ?? '', 10);
  }

  bool(name: string): boolean {
    return this.effective(name)[0] === 'enable';
  }

  list(name: string): readonly string[] {
    return this.effective(name);
  }

  appendTo(name: string, values: readonly string[]): void {
    const current = [...this.effective(name)];
    for (const value of values) if (!current.includes(value)) current.push(value);
    this.values.set(name, current);
  }

  keepOnly(name: string, values: readonly string[]): void {
    const current = this.effective(name);
    this.values.set(name, current.filter(v => values.includes(v)));
  }

  removeFrom(name: string, values: readonly string[]): void {
    const current = this.effective(name);
    this.values.set(name, current.filter(v => !values.includes(v)));
  }

  arityOf(name: string): number {
    const attribute = this.attributes.get(name);
    return attribute ? attributeArity(attribute) : 1;
  }

  fillCreatedEntries(): void {
    for (const table of this.childTables.values()) {
      for (const [key, settings] of Object.entries(table.spec.createdEntries ?? {})) {
        const entry = table.ensure(key);
        for (const [name, values] of Object.entries(settings)) entry.set(name, [...values]);
      }
    }
    for (const single of this.childSingletons.values()) single.fillCreatedEntries();
  }

  differsFrom(snapshot: FortiObjectSnapshot, name: string): boolean {
    const before = snapshot.values.get(name);
    const now = this.values.get(name);
    if (before === now) return false;
    if (typeof before === 'function' || typeof now === 'function') return true;
    return (before ?? []).join(' ') !== (now ?? []).join(' ');
  }

  snapshot(): FortiObjectSnapshot {
    const values = new Map(this.values);
    const children = new Map<string, unknown>();
    for (const [name, table] of this.childTables) children.set(name, table.snapshot());
    for (const [name, single] of this.childSingletons) children.set(name, single.snapshot());
    return { values, children };
  }

  restore(snapshot: FortiObjectSnapshot): void {
    this.values.clear();
    for (const [name, posed] of snapshot.values) this.values.set(name, posed);
    for (const [name, state] of snapshot.children) {
      this.childTables.get(name)?.restore(state as never);
      this.childSingletons.get(name)?.restore(state as never);
    }
  }
}
