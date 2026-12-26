type Mapped = { readonly item: string; readonly next: number } | null;
type Mapper = (field: string, text: string, at: number) => Mapped;

interface FieldMap {
  readonly named: readonly (readonly [audit: string, journal: string, map: Mapper])[];
  readonly prefix: string;
}

const LONGEST_FIELD_NAME = 16;

const plain: Mapper = (field, text, at) => {
  const space = text.indexOf(' ', at);
  const next = space < 0 ? text.length : space;
  return { item: field + text.slice(at, next), next };
};

const escaped = (printable: boolean): Mapper => (field, text, at) => {
  if (text[at] === '"') {
    const end = text.indexOf('"', at + 1);
    return end < 0 ? null : { item: field + text.slice(at + 1, end), next: end + 1 };
  }
  const digits = /^[0-9a-fA-F]+(?= |$)/.exec(text.slice(at))?.[0];
  if (digits === undefined || digits.length % 2 !== 0) return null;
  const bytes = Uint8Array.from(digits.match(/../g) ?? [], (pair) => parseInt(pair, 16)).map((byte) => (printable && byte < 0x20 ? 0x20 : byte));
  return { item: field + new TextDecoder().decode(bytes), next: at + digits.length };
};
const string = escaped(false);

const KERNEL: FieldMap = {
  prefix: '_AUDIT_FIELD_',
  named: [
    ['pid=', '_PID=', plain], ['ppid=', '_PPID=', plain], ['uid=', '_UID=', plain], ['euid=', '_EUID=', plain], ['fsuid=', '_FSUID=', plain], ['gid=', '_GID=', plain],
    ['egid=', '_EGID=', plain], ['fsgid=', '_FSGID=', plain], ['tty=', '_TTY=', plain], ['ses=', '_AUDIT_SESSION=', plain], ['auid=', '_AUDIT_LOGINUID=', plain],
    ['subj=', '_SELINUX_CONTEXT=', plain], ['comm=', '_COMM=', string], ['exe=', '_EXE=', string], ['proctitle=', '_CMDLINE=', escaped(true)],
    ['path=', '_AUDIT_FIELD_PATH=', string], ['dev=', '_AUDIT_FIELD_DEV=', string], ['name=', '_AUDIT_FIELD_NAME=', string],
  ],
};

const USERSPACE: FieldMap = {
  prefix: 'AUDIT_FIELD_',
  named: [
    ['cwd=', 'AUDIT_FIELD_CWD=', string], ['cmd=', 'AUDIT_FIELD_CMD=', string], ['acct=', 'AUDIT_FIELD_ACCT=', string], ['exe=', 'AUDIT_FIELD_EXE=', string],
    ['comm=', 'AUDIT_FIELD_COMM=', string],
  ],
};

function generic(prefix: string, text: string, at: number): Mapped {
  const name = /^([A-Za-z0-9_-]+)=/.exec(text.slice(at, at + LONGEST_FIELD_NAME))?.[1];
  return name === undefined ? null : plain(`${prefix}${name.toUpperCase().replace(/-/g, '_')}=`, text, at + name.length + 1);
}

function fieldsOf(text: string, { named, prefix }: FieldMap, readsMessage: boolean): string[] {
  const items: string[] = [];
  let at = 0;
  for (;;) {
    while (/\s/.test(text[at] ?? '')) at += 1;
    if (at >= text.length) return items;
    if (readsMessage && text.startsWith("msg='", at)) {
      return text.endsWith("'") ? [...items, ...fieldsOf(text.slice(at + "msg='".length, -1), USERSPACE, false)] : items;
    }
    let mapped: Mapped = null;
    for (const [audit, journal, map] of named) {
      if (!text.startsWith(audit, at)) continue;
      mapped = map(journal, text, at + audit.length);
      if (mapped !== null) break;
    }
    mapped ??= generic(prefix, text, at);
    if (mapped === null) {
      const space = text.slice(at).search(/\s/);
      at = space < 0 ? text.length : at + space;
      continue;
    }
    items.push(mapped.item);
    at = mapped.next;
  }
}

export function auditMessageItems(type: number, typeName: string | null, data: string): string[] | null {
  const header = /^audit\((\d+)\.(\d+):(\d+)\):\s*/.exec(data);
  if (header === null) return null;
  const text = data.slice(header[0].length);
  if (text === '') return null;
  const name = typeName ?? `AUDIT${String(type).padStart(4, '0')}`;
  return [
    '_TRANSPORT=audit', `_SOURCE_REALTIME_TIMESTAMP=${Number(header[1]) * 1_000_000 + Number(header[2]) * 1000}`, `_AUDIT_TYPE=${type}`, `_AUDIT_ID=${header[3]}`,
    'SYSLOG_FACILITY=4', 'SYSLOG_IDENTIFIER=audit', `_AUDIT_TYPE_NAME=${name}`, `MESSAGE=${name} ${text}`, ...fieldsOf(text, KERNEL, true),
  ];
}
