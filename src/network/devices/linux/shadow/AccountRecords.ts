import { strtolWhole } from '@/network/core/CRuntime';

export interface PasswdRecord { name: string; passwd: string; uid: number; gid: number; gecos: string; dir: string; shell: string }
export interface ShadowRecord {
  name: string; passwd: string; lastChange: number; min: number; max: number; warn: number; inactive: number; expire: number; flag: string;
}
export interface GroupRecord { name: string; passwd: string; gid: number; members: string[] }
export interface GshadowRecord { name: string; passwd: string; admins: string[]; members: string[] }
export interface SubordinateRange { name: string; start: number; count: number }

export interface RecordFormat<T extends { name: string }> {
  parse(line: string): T | null;
  render(record: T): string;
}

export const SHADOW_PASSWD_STRING = 'x';

const listOf = (field: string): string[] => field.split(',').filter((name) => name !== '');

function idOf(field: string): number | null {
  const value = /^\d+$/.test(field) ? Number(field) : null;
  return value === null || value >= 0xffffffff ? null : value;
}

function dayOf(field: string | undefined): number | null {
  return field === undefined || field === '' ? -1 : strtolWhole(field);
}

const dayField = (value: number): string => (value === -1 ? '' : String(value));

export const PASSWD_FORMAT: RecordFormat<PasswdRecord> = {
  parse(line) {
    const fields = line.split(':');
    if (fields.length !== 7) return null;
    const uid = idOf(fields[2]);
    const gid = idOf(fields[3]);
    if (uid === null || gid === null) return null;
    return { name: fields[0], passwd: fields[1], uid, gid, gecos: fields[4], dir: fields[5], shell: fields[6] };
  },
  render: (r) => [r.name, r.passwd, r.uid, r.gid, r.gecos, r.dir, r.shell].join(':'),
};

export const SHADOW_FORMAT: RecordFormat<ShadowRecord> = {
  parse(line) {
    const fields = line.split(':');
    if (fields.length !== 9 && fields.length !== 5) return null;
    const days = fields.slice(2, 8).map(dayOf);
    if (days.includes(null)) return null;
    const [lastChange, min, max, warn = -1, inactive = -1, expire = -1] = days as number[];
    return { name: fields[0], passwd: fields[1], lastChange, min, max, warn, inactive, expire, flag: fields[8] ?? '' };
  },
  render: (r) => [r.name, r.passwd, ...[r.lastChange, r.min, r.max, r.warn, r.inactive, r.expire].map(dayField), r.flag].join(':'),
};

export const GROUP_FORMAT: RecordFormat<GroupRecord> = {
  parse(line) {
    const fields = line.split(':');
    const gid = fields.length === 4 ? idOf(fields[2]) : null;
    return gid === null ? null : { name: fields[0], passwd: fields[1], gid, members: listOf(fields[3]) };
  },
  render: (r) => [r.name, r.passwd, r.gid, r.members.join(',')].join(':'),
};

export const GSHADOW_FORMAT: RecordFormat<GshadowRecord> = {
  parse(line) {
    const fields = line.split(':');
    return fields.length === 4 ? { name: fields[0], passwd: fields[1], admins: listOf(fields[2]), members: listOf(fields[3]) } : null;
  },
  render: (r) => [r.name, r.passwd, r.admins.join(','), r.members.join(',')].join(':'),
};

export const SUBORDINATE_FORMAT: RecordFormat<SubordinateRange> = {
  parse(line) {
    const fields = line.split(':');
    if (fields.length !== 3 || !/^\d+$/.test(fields[1]) || !/^\d+$/.test(fields[2])) return null;
    return { name: fields[0], start: Number(fields[1]), count: Number(fields[2]) };
  },
  render: (r) => [r.name, r.start, r.count].join(':'),
};

export type FileEntry<T> = { record: T | null; text: string };

export class RecordFile<T extends { name: string }> {
  private entries: FileEntry<T>[];
  changed = false;

  constructor(readonly path: string, readonly shown: string, private readonly format: RecordFormat<T>, content: string | null) {
    const lines = (content ?? '').split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    this.entries = lines.map((text) => ({ record: /^[+-]/.test(text) ? null : format.parse(text), text }));
  }

  get lines(): readonly FileEntry<T>[] { return this.entries; }

  removeLine(line: FileEntry<T>): void {
    this.entries = this.entries.filter((entry) => entry !== line);
    this.changed = true;
  }

  orderLike(names: readonly string[]): void {
    const rankOf = (entry: FileEntry<T>): number => (entry.record === null || !names.includes(entry.record.name) ? names.length : names.indexOf(entry.record.name));
    this.entries.sort((a, b) => rankOf(a) - rankOf(b));
    this.changed = true;
  }

  get records(): T[] {
    return this.entries.flatMap(({ record }) => (record === null ? [] : [record]));
  }

  locate(name: string): T | undefined {
    return this.records.find((record) => record.name === name);
  }

  update(record: T, formerName: string = record.name): void {
    const entry = { record, text: this.format.render(record) };
    const index = this.entries.findIndex((known) => known.record?.name === formerName);
    if (index >= 0 && formerName === record.name) this.entries[index] = entry;
    else {
      if (index >= 0) this.entries.splice(index, 1);
      this.append(record);
    }
    this.changed = true;
  }

  append(record: T): void {
    const entry = { record, text: this.format.render(record) };
    const compat = this.entries.findIndex(({ text }) => /^[+-]/.test(text));
    this.entries.splice(compat < 0 ? this.entries.length : compat, 0, entry);
    this.changed = true;
  }

  remove(record: T): void {
    this.entries = this.entries.filter((entry) => entry.record !== record);
    this.changed = true;
  }

  sortBy(compare: (a: T, b: T) => number): void {
    this.entries.sort((a, b) => (a.record === null || b.record === null ? 0 : compare(a.record, b.record)));
  }

  render(): string {
    return this.entries.map(({ text }) => `${text}\n`).join('');
  }
}

export function isValidName(name: string, allowBadNames: boolean): boolean {
  if (allowBadNames) return true;
  if (name === '' || /^[-~+]/.test(name) || /[:,\s]/.test(name)) return false;
  return !/^\d+$/.test(name) && !/^0x[0-9A-Fa-f]*$/.test(name) && !/^0o[0-7]*$/.test(name);
}

export const NAME_MAX_LENGTH = 32;

export const withMember = (members: readonly string[], name: string): string[] => (members.includes(name) ? [...members] : [...members, name]);
export const withoutMember = (members: readonly string[], name: string): string[] => members.filter((member) => member !== name);
