import { deriveStoredVerifiers } from '../security/storedVerifier';

export type PasswordFileFormat = '12' | '12.2';
export type PasswordFileAuthentication = 'PASSWORD' | 'EXTERNAL' | 'GLOBAL';

export interface PasswordFileEntry {
  readonly username: string;
  readonly privileges: ReadonlySet<string>;
  readonly authentication: PasswordFileAuthentication;
  readonly externalName: string | null;
  readonly verifier: string | null;
  readonly profile: string | null;
  readonly lastLoginMs: number | null;
}

const BLOCK_BYTES = 512;
const HEADER_BYTES = 2 * BLOCK_BYTES;
const TRAILER_BYTES: Readonly<Record<PasswordFileFormat, number>> = { '12': BLOCK_BYTES, '12.2': 0 };
const SLOT_BYTES: Readonly<Record<PasswordFileFormat, number>> = { '12': BLOCK_BYTES, '12.2': 10 * BLOCK_BYTES };
const FORMAT_MARKS: Readonly<Record<PasswordFileFormat, string>> = { '12': '\x06', '12.2': '\x07' };
const FORMAT_MARK_OFFSET = 576;
const MAGIC = 'ORACLE Remote Password file';
const BLOCK_MARK = ']\\[Z';
const FLAGS: readonly string[] = ['SYSDBA', 'SYSOPER', 'SYSASM', 'SYSBACKUP', 'SYSDG', 'SYSKM'];
const AUTHENTICATIONS: readonly PasswordFileAuthentication[] = ['PASSWORD', 'EXTERNAL', 'GLOBAL'];
const FIELD_OFFSETS = { username: 0, flags: 128, authentication: 129, lastLogin: 130, verifier: 146, profile: BLOCK_BYTES, externalName: BLOCK_BYTES + 128 } as const;
const FIELD_END = 4 * BLOCK_BYTES;
const LEGACY_HEADER = '# Oracle password file (binary format simulated)';

export function passwordVerifier(username: string, password: string): string {
  return deriveStoredVerifiers(username.toUpperCase(), password).spare4;
}

export function passwordEntry(username: string, privileges: readonly string[], verifier: string | null): PasswordFileEntry {
  return { username: username.toUpperCase(), privileges: new Set(privileges), authentication: 'PASSWORD', externalName: null, verifier, profile: null, lastLoginMs: null };
}

export function isLegacyPasswordFile(content: string): boolean {
  return content.startsWith(LEGACY_HEADER);
}

export class PasswordFile {
  private constructor(readonly format: PasswordFileFormat, private readonly slots: readonly (PasswordFileEntry | null)[]) {}

  static create(format: PasswordFileFormat, entries: readonly PasswordFileEntry[]): PasswordFile {
    return new PasswordFile(format, entries);
  }

  static parse(content: string): PasswordFile | null {
    if (!content.startsWith(MAGIC, BLOCK_BYTES)) return null;
    const format = (Object.keys(FORMAT_MARKS) as PasswordFileFormat[]).find(candidate => FORMAT_MARKS[candidate] === content[FORMAT_MARK_OFFSET]);
    if (format === undefined) return null;
    const count = Math.floor((content.length - HEADER_BYTES - TRAILER_BYTES[format]) / SLOT_BYTES[format]);
    return new PasswordFile(format, Array.from({ length: count }, (_, index) => parseSlot(content.slice(HEADER_BYTES + index * SLOT_BYTES[format], HEADER_BYTES + (index + 1) * SLOT_BYTES[format]))));
  }

  get members(): readonly PasswordFileEntry[] {
    return this.slots.filter((slot): slot is PasswordFileEntry => slot !== null);
  }

  find(username: string): PasswordFileEntry | undefined {
    return this.members.find(entry => entry.username === username.toUpperCase());
  }

  with(entry: PasswordFileEntry): PasswordFile {
    const occupied = this.slots.findIndex(slot => slot?.username === entry.username);
    const target = occupied >= 0 ? occupied : this.slots.indexOf(null);
    if (target < 0) return new PasswordFile(this.format, [...this.slots, entry]);
    return new PasswordFile(this.format, this.slots.map((slot, index) => (index === target ? entry : slot)));
  }

  without(username: string): PasswordFile {
    return new PasswordFile(this.format, this.slots.map(slot => (slot?.username === username.toUpperCase() ? null : slot)));
  }

  migratedTo(format: PasswordFileFormat, entries: readonly PasswordFileEntry[]): PasswordFile {
    const migrated = new PasswordFile(format, [...this.slots, null]);
    return entries.reduce((file, entry) => file.with(entry), migrated);
  }

  render(): string {
    const size = HEADER_BYTES + this.slots.length * SLOT_BYTES[this.format] + TRAILER_BYTES[this.format];
    const header = placed([[5, '\x02'], [8, String.fromCharCode(Math.min(size / BLOCK_BYTES, 0x7f))], [12, BLOCK_MARK], [BLOCK_BYTES, MAGIC], [FORMAT_MARK_OFFSET, FORMAT_MARKS[this.format]]], HEADER_BYTES);
    return [header, ...this.slots.map(slot => renderSlot(slot, SLOT_BYTES[this.format])), '\0'.repeat(TRAILER_BYTES[this.format])].join('');
  }
}

function placed(fields: readonly (readonly [number, string])[], length: number): string {
  let text = '';
  for (const [offset, value] of fields) if (value !== '') text = text.padEnd(offset, '\0') + value;
  return text.padEnd(length, '\0');
}

function renderSlot(entry: PasswordFileEntry | null, length: number): string {
  if (entry === null) return '\0'.repeat(length);
  const flags = FLAGS.reduce((bits, privilege, index) => (entry.privileges.has(privilege) ? bits | (1 << index) : bits), 0);
  return placed([
    [FIELD_OFFSETS.username, entry.username.slice(0, FIELD_OFFSETS.flags)],
    [FIELD_OFFSETS.flags, String.fromCharCode(flags)],
    [FIELD_OFFSETS.authentication, String.fromCharCode(AUTHENTICATIONS.indexOf(entry.authentication) + 1)],
    [FIELD_OFFSETS.lastLogin, entry.lastLoginMs === null ? '' : String(entry.lastLoginMs)],
    [FIELD_OFFSETS.verifier, entry.verifier ?? ''],
    [FIELD_OFFSETS.profile, entry.profile ?? ''],
    [FIELD_OFFSETS.externalName, (entry.externalName ?? '').slice(0, FIELD_END - FIELD_OFFSETS.externalName)],
  ], length);
}

function parseSlot(slot: string): PasswordFileEntry | null {
  const field = (from: number, to: number): string => slot.slice(from, to).split('\0', 1)[0];
  const username = field(FIELD_OFFSETS.username, FIELD_OFFSETS.flags);
  if (username === '') return null;
  const bits = slot.charCodeAt(FIELD_OFFSETS.flags);
  const lastLogin = field(FIELD_OFFSETS.lastLogin, FIELD_OFFSETS.verifier);
  return {
    username,
    privileges: new Set(FLAGS.filter((_, index) => (bits & (1 << index)) !== 0)),
    authentication: AUTHENTICATIONS[slot.charCodeAt(FIELD_OFFSETS.authentication) - 1] ?? 'PASSWORD',
    externalName: field(FIELD_OFFSETS.externalName, FIELD_END) || null,
    verifier: field(FIELD_OFFSETS.verifier, FIELD_OFFSETS.profile) || null,
    profile: field(FIELD_OFFSETS.profile, FIELD_OFFSETS.externalName) || null,
    lastLoginMs: lastLogin === '' ? null : Number(lastLogin),
  };
}
