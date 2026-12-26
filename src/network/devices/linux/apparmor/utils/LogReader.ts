import { ProfileToolError } from './ToolRules';

export type LogMode = 'PERMITTING' | 'REJECTING';

export interface FileEvent {
  readonly path: string;
  readonly owner: boolean;
  readonly permissions: Set<string>;
}

export interface ProfileEvents {
  finalName: string;
  readonly execs: Map<string, Set<string>>;
  readonly files: Map<string, FileEvent>;
  readonly capabilities: Set<string>;
  readonly hats: Set<string>;
  readonly profileChanges: Set<string>;
  readonly sockets: Map<string, { readonly family: string; readonly type: string }>;
  readonly traces: Map<string, { readonly peer: string; readonly access: string }>;
  readonly signals: Map<string, { readonly peer: string; readonly access: string; readonly signal: string }>;
  readonly busMessages: Map<string, BusEvent>;
}

export interface BusEvent {
  readonly access: string;
  readonly bus: string;
  readonly path: string;
  readonly name: string;
  readonly interface: string;
  readonly member: string;
  readonly peer: string;
}

export type LoggedEvents = Readonly<Record<LogMode, Map<string, ProfileEvents>>>;

const RELEVANT = /apparmor=|operation=|type=AVC/;
const MODES: Readonly<Record<string, LogMode>> = { ALLOWED: 'PERMITTING', DENIED: 'REJECTING' };
const FIELD = /(\w+)=(?:"([^"]*)"|(\S+))/g;
const HEXADECIMAL_FIELDS = new Set(['name', 'comm', 'profile', 'target', 'peer', 'name2']);
const DISCONNECTED = 'Failed name lookup - disconnected path';
const FILE_OR_NETWORK = new Set([
  'create', 'post_create', 'bind', 'connect', 'listen', 'accept', 'sendmsg', 'recvmsg', 'getsockname', 'getpeername', 'getsockopt', 'setsockopt', 'socket_create',
  'sock_shutdown', 'open', 'truncate', 'mkdir', 'mknod', 'chmod', 'chown', 'rename_src', 'rename_dest', 'unlink', 'rmdir', 'symlink', 'symlink_create', 'link', 'sysctl',
  'getattr', 'setattr', 'xattr',
]);

function decoded(text: string): string {
  if (text.length % 2 !== 0 || !/^[0-9A-Fa-f]+$/.test(text)) return text;
  return new TextDecoder().decode(Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16)));
}

function fieldsOf(line: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const [, name, quoted, plain] of line.matchAll(FIELD)) fields.set(name, quoted ?? (HEXADECIMAL_FIELDS.has(name) ? decoded(plain) : plain));
  return fields;
}

const eventsOf = (name: string): ProfileEvents => ({
  finalName: name, execs: new Map(), files: new Map(), capabilities: new Set(), hats: new Set(), profileChanges: new Set(), sockets: new Map(), traces: new Map(),
  signals: new Map(), busMessages: new Map(),
});

export function readLog(text: string, mark: string, profileExists: (name: string) => boolean): LoggedEvents {
  const logged: LoggedEvents = { PERMITTING: new Map(), REJECTING: new Map() };
  let started = mark === '';
  for (const line of text.split('\n').map((raw) => raw.trim())) {
    if (!RELEVANT.test(line) && !(mark !== '' && line.includes(mark))) continue;
    if (mark !== '' && line.includes(mark)) started = true;
    if (!started) continue;
    try {
      note(logged, fieldsOf(line), profileExists);
    } catch (error) {
      if (!(error instanceof ProfileToolError)) throw error;
      throw new ProfileToolError(`${error.message}\n\nThis error was caused by the log line:\n${line}`);
    }
  }
  return logged;
}

function note(logged: LoggedEvents, fields: ReadonlyMap<string, string>, profileExists: (name: string) => boolean): void {
  const mode = MODES[fields.get('apparmor') ?? ''];
  const profile = fields.get('profile') ?? '';
  const operation = fields.get('operation') ?? '';
  if (mode === undefined || profile === '' || (fields.get('info') === DISCONNECTED && fields.get('error') === '-13')) return;
  const events = logged[mode].get(profile) ?? eventsOf(profile);
  logged[mode].set(profile, events);
  if (!profile.includes('//null-') && !profileExists(profile.split('//')[0])) return;
  const name = fields.get('name') ?? '';
  const target = fields.get('target') ?? '';
  const denied = fields.get('denied_mask') ?? '';
  const peer = fields.get('peer') ?? '';
  if (operation === 'exec') {
    if (name === '') throw new ProfileToolError('exec without executed binary');
    events.execs.set(name, (events.execs.get(name) ?? new Set()).add(target));
  } else if (operation === 'capable') events.capabilities.add(fields.get('capname') ?? name);
  else if (operation === 'change_hat') events.hats.add(target);
  else if (operation === 'change_profile') events.profileChanges.add(target);
  else if (operation === 'ptrace') {
    if (peer !== '' && denied !== '') events.traces.set(`${peer} ${denied}`, { peer, access: denied });
  } else if (operation === 'signal') {
    const signal = fields.get('signal') ?? '';
    events.signals.set(`${peer} ${denied} ${signal}`, { peer, access: denied, signal });
  } else if (operation.startsWith('dbus_')) {
    const message: BusEvent = {
      access: fields.get('mask') ?? denied, bus: fields.get('bus') ?? '', path: fields.get('path') ?? '', name, interface: fields.get('interface') ?? '',
      member: fields.get('member') ?? '', peer: fields.get('peer_label') ?? fields.get('peer_profile') ?? '',
    };
    events.busMessages.set(JSON.stringify(message), message);
  } else if (operation.startsWith('file_') || operation.startsWith('inode_') || FILE_OR_NETWORK.has(operation)) noteFileOrSocket(events, fields, name, denied);
}

function noteFileOrSocket(events: ProfileEvents, fields: ReadonlyMap<string, string>, path: string, denied: string): void {
  const family = fields.get('family') ?? '';
  const type = fields.get('sock_type') ?? '';
  if (family !== '' && type !== '' && fields.has('protocol')) {
    events.sockets.set(`${family} ${type}`, { family, type });
    return;
  }
  if (denied === '') throw new ProfileToolError('unknown file or network event type');
  const [first, second] = denied.replace(/[cd]/g, 'w').split('::');
  if (second !== undefined && first !== '' && second !== '') throw new ProfileToolError('Found log event with both owner and other permissions. Please open a bugreport!');
  const permissions = second === undefined || first !== '' ? first : second;
  const owned = second === undefined ? false : first !== '';
  const owner = owned || (fields.has('ouid') && fields.get('fsuid') === fields.get('ouid'));
  if (/[^mrwalk]/.test(permissions)) throw new ProfileToolError(`Log contains unknown mode ${permissions}`);
  const key = `${path} ${owner}`;
  const event = events.files.get(key) ?? { path, owner, permissions: new Set<string>() };
  for (const permission of permissions) event.permissions.add(permission);
  events.files.set(key, event);
}
