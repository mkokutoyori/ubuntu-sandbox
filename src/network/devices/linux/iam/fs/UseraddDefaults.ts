export interface UseraddDefaults {
  group: string;
  home: string;
  inactive: string;
  expire: string;
  shell: string;
  skel: string;
  createMailSpool: string;
}

type DefaultName = keyof UseraddDefaults;

export const USERADD_DEFAULT_KEYS: ReadonlyArray<readonly [key: string, name: DefaultName]> = [
  ['GROUP', 'group'], ['HOME', 'home'], ['INACTIVE', 'inactive'], ['EXPIRE', 'expire'], ['SHELL', 'shell'], ['SKEL', 'skel'],
  ['CREATE_MAIL_SPOOL', 'createMailSpool'],
];

const COMPILED: UseraddDefaults = {
  group: '100', home: '/home', inactive: '-1', expire: '', shell: '', skel: '/etc/skel', createMailSpool: 'no',
};

const WHEN_EMPTY: Partial<UseraddDefaults> = { skel: COMPILED.skel, createMailSpool: COMPILED.createMailSpool };

function settingOf(line: string): readonly [DefaultName, string] | null {
  const found = USERADD_DEFAULT_KEYS.find(([key]) => line.startsWith(`${key}=`));
  return found === undefined ? null : [found[1], line.slice(found[0].length + 1)];
}

export function readUseraddDefaults(
  text: string | null, accept: (key: DefaultName, value: string) => string | null = (_, value) => value,
): UseraddDefaults {
  const defaults = { ...COMPILED };
  for (const line of (text ?? '').split('\n')) {
    const setting = settingOf(line);
    if (setting === null) continue;
    const [name, raw] = setting;
    const value = accept(name, raw === '' ? WHEN_EMPTY[name] ?? raw : raw);
    if (value !== null) defaults[name] = value;
  }
  return defaults;
}

export function renderUseraddDefaults(defaults: UseraddDefaults): string {
  return USERADD_DEFAULT_KEYS.map(([key, name]) => `${key}=${defaults[name]}\n`).join('');
}

export function withUseraddDefaults(text: string | null, defaults: UseraddDefaults): string {
  const pending = new Map(USERADD_DEFAULT_KEYS.map(([key, name]) => [name, key]));
  const lines = (text ?? '').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const kept = lines.map((line) => {
    const name = settingOf(line)?.[0];
    const key = name === undefined ? undefined : pending.get(name);
    if (name === undefined || key === undefined) return line;
    pending.delete(name);
    return `${key}=${defaults[name]}`;
  });
  return [...kept, ...[...pending].map(([name, key]) => `${key}=${defaults[name]}`)].map((line) => `${line}\n`).join('');
}
