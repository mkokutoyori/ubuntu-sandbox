export type GroupStatus = 'auto' | 'manual';

export interface SlaveLink {
  readonly name: string;
  link: string;
  updated: boolean;
}

export interface Choice {
  readonly file: string;
  readonly priority: number;
  readonly slaves: Map<string, string>;
}

export class CorruptGroup extends Error {}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface LoadedGroup {
  readonly group: LinkGroup;
  readonly missing: readonly string[];
}

export class LinkGroup {
  link: string | null = null;
  status: GroupStatus | null = null;
  slaves: SlaveLink[] = [];
  choices: Choice[] = [];
  modified = false;

  constructor(readonly name: string) {}

  choice(file: string): Choice | undefined {
    return this.choices.find((choice) => choice.file === file);
  }

  slave(name: string): SlaveLink | undefined {
    return this.slaves.find((slave) => slave.name === name);
  }

  addChoice(choice: Choice): void {
    const at = this.choices.findIndex((known) => known.file === choice.file);
    if (at < 0) this.choices.push(choice);
    else this.choices[at] = choice;
    this.modified = true;
  }

  removeChoice(file: string): boolean {
    const at = this.choices.findIndex((known) => known.file === file);
    if (at < 0) return false;
    this.choices.splice(at, 1);
    this.modified = true;
    return true;
  }

  addSlave(name: string, link: string): SlaveLink {
    const known = this.slave(name);
    if (known !== undefined) {
      known.link = link;
      return known;
    }
    const added = { name, link, updated: false };
    this.slaves.push(added);
    return added;
  }

  setLink(link: string): void {
    if (this.link !== link) this.modified = true;
    this.link = link;
  }

  best(current: string | null): Choice | undefined {
    const start = (current === null ? undefined : this.choice(current)) ?? this.choices[0];
    return this.choices.reduce((best, choice) => (choice.priority > best.priority ? choice : best), start);
  }

  dropUnusedSlaves(): SlaveLink[] {
    const unused = this.slaves.filter(({ name }) => !this.choices.some((choice) => (choice.slaves.get(name) ?? '') !== ''));
    this.slaves = this.slaves.filter((slave) => !unused.includes(slave));
    return unused;
  }

  render(): string {
    this.slaves.sort((a, b) => byText(a.name, b.name));
    this.choices.sort((a, b) => byText(a.file, b.file));
    return [
      this.status ?? 'auto', this.link ?? '', ...this.slaves.flatMap(({ name, link }) => [name, link]), '',
      ...this.choices.flatMap((choice) => [choice.file, String(choice.priority), ...this.slaves.map(({ name }) => choice.slaves.get(name) ?? '')]),
      '', '',
    ].join('\n');
  }

  static parse(name: string, text: string, isMissing: (path: string) => boolean): LoadedGroup {
    const group = new LinkGroup(name);
    const lines = text.split('\n');
    const next = (what: string): string => {
      if (lines.length > 1) return lines.shift()!;
      throw new CorruptGroup(lines[0] === '' || lines.length === 0
        ? `unexpected end of file while trying to read ${what}` : `line not terminated while trying to read ${what}`);
    };
    const status = next('status');
    if (status !== 'auto' && status !== 'manual') throw new CorruptGroup('invalid status');
    group.status = status;
    group.link = next('master link');
    for (let slave = next('slave name'); slave !== ''; slave = next('slave name')) {
      if (group.slave(slave) !== undefined) throw new CorruptGroup(`duplicate slave name ${slave}`);
      const link = next('slave link');
      if (link === group.link) throw new CorruptGroup(`slave link same as main link ${link}`);
      if (group.slaves.some((known) => known.link === link)) throw new CorruptGroup(`duplicate slave link ${link}`);
      group.addSlave(slave, link);
    }
    const missing: string[] = [];
    for (let file = next('master file'); file !== ''; file = next('master file')) {
      if (group.choice(file) !== undefined) throw new CorruptGroup(`duplicate path ${file}`);
      const priority = next('priority');
      const absent = isMissing(file);
      if (!absent && !/^\s*[+-]?\d+$/.test(priority)) throw new CorruptGroup(`priority of ${file}: ${priority}`);
      if (!absent && Math.abs(Number(priority)) > 0x7fffffff) throw new CorruptGroup(`priority of ${file} is out of range: ${priority}`);
      const slaves = new Map(group.slaves.map((slave): [string, string] => [slave.name, next('slave file')]));
      if (absent) missing.push(file);
      else group.addChoice({ file, priority: Number(priority), slaves });
    }
    group.modified = missing.length > 0;
    return { group, missing };
  }
}
