import { md5Hex } from '@/crypto/hash/md5';

const PROFILE_DIRECTORY = '/usr/share/pam-configs';
const TEMPLATE_DIRECTORY = '/usr/share/pam';
const CONFIGURATION_DIRECTORY = '/etc/pam.d';
const STATE_DIRECTORY = '/var/lib/pam';
const INVALID_MODULE = 'pam_tally';

const PRIMARY_MARK = /^# here are the per-package modules \(the "Primary" block\)/;
const FALLBACK_MARK = /^# here's the fallback if no module succeeds/;
const ADDITIONAL_MARK = /^# and here are more per-package modules \(the "Additional" block\)/;
const END_MARK = /^# end of pam-auth-update config/;

const STACKS = ['auth', 'account', 'password', 'session', 'session-noninteractive'] as const;
type Stack = (typeof STACKS)[number];

const PRISTINE_TEMPLATES: Readonly<Record<Stack, readonly string[]>> = {
  auth: ['8d4fe17e66ba25de16a117035d1396aa'],
  account: ['3c0c362eaf3421848b679d63fd48c3fa'],
  password: ['4d5c92d595a46b69cd61f18feb4c0574', '50fce2113dfda83ac8bdd5a6e706caec', '4bd7610f2e85f8ddaef79c7db7cb49eb', '9ba753d0824276b44bcadfee1f87b6bc'],
  session: ['f297c731a467822cbd86e1283263e8a3', '240fb92986c885b327cdb21dd641da8c', '4a25673e8b36f1805219027d3be02cd2', 'd38511a6ce8324742c151eed9fb57ba1'],
  'session-noninteractive': ['ad2b78ce1498dd637ef36469430b6ac6', 'a20e8df3469bfe25c13a3b39161b30f0'],
};

export interface PamAuthUpdateFiles {
  read(path: string): string | null;
  write(path: string, content: string): void;
  list(directory: string): readonly string[];
}

export interface PamAuthUpdateRequest {
  readonly force: boolean;
  readonly remove: ReadonlySet<string>;
  readonly enable: ReadonlySet<string>;
}

type Profile = Readonly<Record<string, string>>;

interface OptionChanges { readonly added: Set<string>; readonly removed: Set<string> }

interface LocalChanges {
  readonly modules: string[];
  readonly options: Map<string, OptionChanges>;
}

const LINE = /^((?:\[[^\]]+\]|\w+)\s+\S+)\s*(.*)/;
const withoutJump = (text: string): string => text.replace(/(\[[^0-9]*)[0-9]+(.*\])/, '$1$2');
const words = (text: string): string[] => text.split(/\s+/).filter(Boolean);
const capitalized = (stack: Stack): string => stack.charAt(0).toUpperCase() + stack.slice(1);
const realType = (stack: Stack): string => stack.replace(/-noninteractive$/, '');

function parseProfile(text: string): Profile | null {
  const profile: Record<string, string> = {};
  let field = '';
  for (const line of text.split('\n')) {
    const header = /^(\S+):\s+(.*?)\s*$/.exec(line);
    if (header !== null) {
      field = header[1].replace(/-Final$/, '');
      profile[field] = header[2];
      continue;
    }
    if (/^\S+:$/.test(line)) { field = line.slice(0, -1).replace(/-Final$/, ''); continue; }
    if (line.trim() === '') continue;
    profile[field] = `${profile[field] ?? ''}\n${line.trim()}`.trimStart();
    if (profile[field].includes(INVALID_MODULE)) return null;
  }
  if (profile['Session-Interactive-Only'] === undefined) {
    for (const suffix of ['-Type', '', '-Initial']) {
      const value = profile[`Session${suffix}`];
      if (value !== undefined) profile[`Session-noninteractive${suffix}`] = value;
    }
  }
  return profile;
}

function boilerplateSum(text: string): string {
  let state = 0;
  let kept = '';
  for (const line of text.replace(/\n$/, '').split('\n')) {
    if (state === 1 || state === 3) {
      if (!(state === 1 ? FALLBACK_MARK : END_MARK).test(line)) continue;
      state++;
    } else if ((state === 0 && PRIMARY_MARK.test(line)) || (state === 2 && ADDITIONAL_MARK.test(line))) state++;
    kept += `${line}\n`;
  }
  return md5Hex(kept);
}

export class PamAuthUpdate {
  private readonly profiles = new Map<string, Profile>();

  constructor(private readonly files: PamAuthUpdateFiles) {
    for (const name of files.list(PROFILE_DIRECTORY)) {
      if (/~$|^#.+#$/.test(name)) continue;
      const profile = parseProfile(files.read(`${PROFILE_DIRECTORY}/${name}`) ?? '');
      if (profile !== null) this.profiles.set(name, profile);
    }
  }

  run({ force, remove, enable }: PamAuthUpdateRequest): 'updated' | 'locally-modified' {
    const available = this.byPriority([...this.profiles.keys()]).filter((name) => !remove.has(name));
    const changes = this.localChanges();
    let chosen = (changes?.modules ?? []).filter((name) => available.includes(name));
    const seen = new Set(chosen.length === 0 ? [] : (this.files.read(`${STATE_DIRECTORY}/seen`) ?? '').split('\n').filter(Boolean));
    chosen.push(...available.filter((name) => enable.has(name)), ...available.filter((name) => this.profiles.get(name)!.Default === 'yes' && !seen.has(name)));
    chosen = this.withoutConflicts(this.byPriority([...new Set(chosen)]));
    if (changes === null && !force) return 'locally-modified';
    this.files.write(`${STATE_DIRECTORY}/seen`, available.map((name) => `${name}\n`).join(''));
    for (const stack of STACKS) this.writeStack(stack, chosen, changes, force);
    return 'updated';
  }

  private byPriority(names: string[]): string[] {
    const priority = (name: string): number => Number(this.profiles.get(name)?.Priority ?? 0);
    return names.sort((a, b) => priority(b) - priority(a) || (a < b ? 1 : a > b ? -1 : 0));
  }

  private withoutConflicts(names: string[]): string[] {
    const kept: string[] = [];
    const excluded = new Set<string>();
    for (const name of names) {
      if (excluded.has(name)) continue;
      kept.push(name);
      for (const other of (this.profiles.get(name)!.Conflicts ?? '').split(/, /)) excluded.add(other);
    }
    return kept;
  }

  private modulesOf(stack: Stack, chosen: readonly string[], block: 'Primary' | 'Additional'): { name: string; lines: string[] }[] {
    const type = capitalized(stack);
    return chosen.filter((name) => this.profiles.get(name)![`${type}-Type`] === block).map((name, index) => {
      const profile = this.profiles.get(name)!;
      return { name, lines: ((index === 0 ? profile[`${type}-Initial`] : undefined) ?? profile[type] ?? '').split('\n').filter(Boolean) };
    });
  }

  private writeStack(stack: Stack, chosen: readonly string[], changes: LocalChanges | null, force: boolean): void {
    const target = `${CONFIGURATION_DIRECTORY}/common-${stack}`;
    const stock = this.files.read(`${TEMPLATE_DIRECTORY}/common-${stack}`) ?? '';
    const current = this.files.read(target);
    const template = current === null || PRISTINE_TEMPLATES[stack].includes(boilerplateSum(current)) ? stock : current;
    const rendered = this.rendered(stack, template, chosen, changes) ?? this.rendered(stack, stock, chosen, changes);
    if (rendered === null) return;
    if (force && current !== null) this.files.write(`${target}.pam-old`, current);
    this.files.write(target, rendered);
    const primary = this.modulesOf(stack, chosen, 'Primary');
    const saved = [...(primary.length === 0 ? [{ name: 'null', lines: ['[default=1]\t\t\tpam_permit.so'] }] : primary), ...this.modulesOf(stack, chosen, 'Additional')];
    this.files.write(`${STATE_DIRECTORY}/${stack}`, saved.map(({ name, lines }) => `Module: ${name}\n${lines.join('\n')}\n`).join(''));
  }

  private rendered(stack: Stack, template: string, chosen: readonly string[], changes: LocalChanges | null): string | null {
    const marks = [PRIMARY_MARK, FALLBACK_MARK, ADDITIONAL_MARK, END_MARK];
    const out: string[] = [];
    let state = 0;
    for (const line of template.replace(/\n$/, '').split('\n')) {
      const atMark = state < marks.length && marks[state].test(line);
      if ((state === 1 || state === 3) && !atMark) continue;
      out.push(line);
      if (!atMark) continue;
      if (state === 0 || state === 2) out.push(...this.blockLines(stack, chosen, changes, state === 0 ? 'Primary' : 'Additional'));
      state++;
    }
    return state < marks.length ? null : `${out.join('\n')}\n`;
  }

  private blockLines(stack: Stack, chosen: readonly string[], changes: LocalChanges | null, block: 'Primary' | 'Additional'): string[] {
    const lines = this.modulesOf(stack, chosen, block).flatMap((module) => module.lines);
    const type = realType(stack);
    if (lines.length === 0 && block === 'Primary') return [`${type}\t[default=1]\t\t\tpam_permit.so`];
    const last = block === 'Additional' ? lines.length - 1 : lines.length;
    return lines.map((line, index) => `${type}\t${this.merged(stack, line, changes, last - index)}`);
  }

  private merged(stack: Stack, line: string, changes: LocalChanges | null, jump: number): string {
    const [, module, options] = LINE.exec(line) ?? ['', line, ''];
    const located = module.replace(/end/g, String(jump));
    const local = changes?.options.get(`${stack} ${withoutJump(located)}`);
    const kept = words(options).filter((option) => local?.removed.has(option) !== true);
    const added = [...(local?.added ?? [])].filter((option) => !words(options).includes(option)).sort();
    return `${located} ${[...kept, ...added].join(' ')}`;
  }

  private localChanges(): LocalChanges | null {
    const changes: LocalChanges = { modules: [], options: new Map() };
    for (const stack of STACKS) {
      const saved = this.savedLines(stack);
      const managed = this.managedLines(stack);
      if (saved === null || managed === null) return null;
      for (const line of managed) {
        const live = withoutJump(line);
        const at = saved.findIndex(({ module }) => live.startsWith(module) && /^(\s|$)/.test(live.slice(module.length)));
        if (at < 0) return null;
        const { name, module, options } = saved[at];
        saved.splice(0, at + 1);
        if (name !== 'null') changes.modules.push(name);
        const present = words(live.slice(module.length));
        changes.options.set(`${stack} ${module}`, {
          added: new Set(present.filter((option) => !options.includes(option))), removed: new Set(options.filter((option) => !present.includes(option))),
        });
      }
    }
    return changes;
  }

  private savedLines(stack: Stack): { name: string; module: string; options: string[] }[] | null {
    const text = this.files.read(`${STATE_DIRECTORY}/${stack}`);
    if (text === null) return null;
    let name = '';
    return text.split('\n').filter(Boolean).flatMap((line) => {
      const header = /^Module: (.*)/.exec(line);
      if (header !== null) { name = header[1]; return []; }
      const match = LINE.exec(withoutJump(line).replace(/(\[.*)end(.*\])/, '$1$2'));
      return match === null ? [] : [{ name, module: match[1], options: words(match[2]) }];
    });
  }

  private managedLines(stack: Stack): string[] | null {
    const text = this.files.read(`${CONFIGURATION_DIRECTORY}/common-${stack}`);
    if (text === null) return null;
    const marks = [PRIMARY_MARK, FALLBACK_MARK, ADDITIONAL_MARK, END_MARK];
    const prefix = new RegExp(`^${realType(stack)}\\s+`);
    const lines: string[] = [];
    let state = 0;
    for (const line of text.split('\n')) {
      if (state < marks.length && marks[state].test(line)) state++;
      else if ((state === 1 || state === 3) && line !== '') lines.push(line.replace(prefix, '').trimEnd());
    }
    return state < 3 ? null : lines;
  }
}
