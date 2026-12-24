import { expandSpecifiers, type SpecifierHost } from '../UnitSpecifiers';
import { LOG_WARNING, absolutePathHandler, type Assignment, type ConfigDiagnostic } from '../ConfigFiles';

const PATH_CONDITIONS = [
  'PathExists', 'PathExistsGlob', 'PathIsDirectory', 'PathIsSymbolicLink', 'PathIsMountPoint', 'PathIsReadWrite', 'PathIsEncrypted',
  'DirectoryNotEmpty', 'FileNotEmpty', 'FileIsExecutable', 'NeedsUpdate',
] as const;
const STRING_CONDITIONS = [
  'Architecture', 'Firmware', 'Virtualization', 'Host', 'KernelCommandLine', 'KernelVersion', 'Security', 'Capability', 'ACPower', 'FirstBoot',
  'User', 'Group', 'ControlGroupController', 'CPUs', 'Memory', 'Environment', 'CPUFeature', 'OSRelease',
] as const;

export type ConditionType = (typeof PATH_CONDITIONS)[number] | (typeof STRING_CONDITIONS)[number];
export type ConditionKind = 'Condition' | 'Assert';
export type ConditionResult = 'untested' | 'succeeded' | 'failed' | 'error';

const CONDITION_TYPES: ReadonlySet<string> = new Set([...PATH_CONDITIONS, ...STRING_CONDITIONS]);
const TAKES_PATH: ReadonlySet<string> = new Set(PATH_CONDITIONS);
const UNKNOWN_IN_UNIT_FILES: ReadonlySet<string> = new Set(['ConditionCPUFeature', 'AssertCPUFeature', 'AssertFirmware']);

export class UnitCondition {
  result: ConditionResult = 'untested';

  constructor(
    readonly kind: ConditionKind, readonly type: ConditionType,
    readonly trigger: boolean, readonly negate: boolean, readonly parameter: string,
  ) {}

  get name(): string {
    return `${this.kind}${this.type}`;
  }

  get value(): string {
    return `${this.trigger ? '|' : ''}${this.negate ? '!' : ''}${this.parameter}`;
  }

  get unmet(): boolean {
    return this.result === 'failed' || this.result === 'error';
  }
}

export interface UnitConditions {
  readonly conditions: readonly UnitCondition[];
  readonly asserts: readonly UnitCondition[];
}

export function conditionNamed(name: string): { kind: ConditionKind; type: ConditionType } | null {
  const [, kind, type] = /^(Condition|Assert)(.+)$/.exec(name) ?? [];
  return CONDITION_TYPES.has(type) ? { kind: kind as ConditionKind, type: type as ConditionType } : null;
}

export class ConditionReader {
  private readonly lists: Record<ConditionKind, UnitCondition[]> = { Condition: [], Assert: [] };

  constructor(private readonly unit: string, private readonly host: SpecifierHost) {}

  assign(name: string, value: string, warn: (message: string) => void): boolean {
    const named = conditionNamed(name);
    if (named === null) return false;
    const { kind, type } = named;
    if (value === '') {
      this.lists[kind] = [];
      return true;
    }
    const takesPath = TAKES_PATH.has(type);
    const blanks = takesPath ? '' : '\\s*';
    const [, trigger, negate, text] = new RegExp(`^(\\|${blanks})?(!${blanks})?(.*)$`, 's').exec(value)!;
    const expanded = expandSpecifiers(text, this.unit, this.host);
    if (expanded === null) {
      warn(`Failed to resolve unit specifiers in ${takesPath ? text : `'${text}'`}, ignoring: Invalid slot`);
      return true;
    }
    const add = (parameter: string | null): void => {
      this.lists[kind].unshift(new UnitCondition(kind, type, trigger !== undefined, negate !== undefined, parameter ?? ''));
    };
    if (takesPath) absolutePathHandler(add)(expanded, { file: '', line: 0, section: 'Unit', key: name }, warn);
    else add(expanded);
    return true;
  }

  read(): UnitConditions {
    return { conditions: this.lists.Condition, asserts: this.lists.Assert };
  }
}

export function conditionsOf(
  assignments: readonly (Assignment & { readonly path: string })[], unit: string, host: SpecifierHost, report: (problem: ConfigDiagnostic) => void,
): UnitConditions {
  const reader = new ConditionReader(unit, host);
  for (const { section, key, value, path, line } of assignments) {
    if (section === 'Unit' && !UNKNOWN_IN_UNIT_FILES.has(key)) reader.assign(key, value, (message) => report({ priority: LOG_WARNING, file: path, line, message: `${path}:${line}: ${message}` }));
  }
  return reader.read();
}
