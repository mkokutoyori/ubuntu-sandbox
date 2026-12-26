import type { Streams } from '../coreutils/CoreutilsKit';
import { PROGRAM, helpText, versionText } from './AlternativesUsage';
import {
  AlternativesFailure, BadUsage, checkAbsolute, checkName, parseAlternativesArguments, rootedDefaults, type AlternativesRequest,
} from './AlternativesArguments';
import { CorruptGroup, LinkGroup, type Choice, type GroupStatus, type SlaveLink } from './LinkGroup';

const TEMPORARY = '.dpkg-tmp';

export type PathKind = 'symlink' | 'missing' | 'other';

export interface AlternativesFiles {
  kind(path: string): PathKind;
  exists(path: string): boolean;
  target(path: string): string | null;
  read(path: string): string | null;
  list(directory: string): readonly string[];
  write(path: string, content: string): string | null;
  append(path: string, line: string): void;
  symlink(path: string, target: string): string | null;
  rename(from: string, to: string): string | null;
  remove(path: string): string | null;
  makeDirectory(path: string): string | null;
}

export interface AlternativesHost {
  readonly files: AlternativesFiles;
  readonly environment: Readonly<Record<string, string>>;
  readonly version: string;
  readonly selections: string;
  timestamp(): string;
}

export type AlternativesDialogue = Generator<string, void, string | null>;

type CommitOperation = { readonly remove: string } | { readonly from: string; readonly to: string };
type UpdateReason = 'none' | 'slaves-changed' | 'broken';

const describeStatus = (status: GroupStatus): string => (status === 'auto' ? 'auto mode' : 'manual mode');

export class UpdateAlternatives {
  private request: AlternativesRequest;
  private readonly commits: CommitOperation[] = [];

  constructor(private readonly host: AlternativesHost, private readonly streams: Streams) {
    this.request = {
      action: 'help', name: '', path: '', installed: null, choice: null, verbosity: 0, skipAuto: false, force: false, ...this.defaults(),
    };
  }

  *run(args: readonly string[]): AlternativesDialogue {
    try {
      this.request = parseAlternativesArguments(args, this.defaults());
      yield* this.perform(args);
    } catch (error) {
      if (error instanceof BadUsage) {
        this.streams.stderr(`${PROGRAM}: ${error.message}\n\nUse '${PROGRAM} --help' for program usage information.\n`);
      } else if (error instanceof AlternativesFailure) this.streams.stderr(`${PROGRAM}: error: ${error.message}\n`);
      else throw error;
      this.streams.exitCode = 2;
    }
  }

  private get files(): AlternativesFiles { return this.host.files; }

  private defaults(): ReturnType<typeof rootedDefaults> {
    const { DPKG_ROOT = '', DPKG_ADMINDIR } = this.host.environment;
    const defaults = rootedDefaults(DPKG_ROOT);
    return DPKG_ADMINDIR === undefined ? defaults : { ...defaults, administration: `${DPKG_ADMINDIR}/alternatives` };
  }

  private *perform(args: readonly string[]): AlternativesDialogue {
    const { request } = this;
    switch (request.action) {
      case 'help': this.streams.stdout(helpText(request.alternatives, request.administration)); return;
      case 'version': this.streams.stdout(versionText(this.host.version)); return;
      case 'get-selections': return this.printSelections();
      case 'set-selections': this.log(`run with ${args.join(' ')}`); return this.readSelections();
      case 'all': this.log(`run with ${args.join(' ')}`); return yield* this.configureAll();
      case 'install': return this.install(args);
      case 'remove': {
        const group = this.load(request.name, 'warn');
        if (group === null) return this.verbose(`no alternatives for ${request.name}`);
        return this.modify(args, group, (current) => this.withdraw(group, current, request.path));
      }
    }
    const group = this.load(request.name, 'warn');
    if (group === null) throw new AlternativesFailure(`no alternatives for ${request.name}`);
    switch (request.action) {
      case 'display': return this.display(group);
      case 'query': return this.query(group);
      case 'list': for (const { file } of group.choices) this.print(file); return;
      case 'set': return this.modify(args, group, () => this.chooseManually(group, request.path));
      case 'auto': return this.modify(args, group, (current) => this.chooseAutomatically(group, current));
      case 'remove-all': return this.modify(args, group, () => { group.choices = []; group.modified = true; return null; });
      case 'config': {
        this.log(`run with ${args.join(' ')}`);
        return yield* this.configure(group);
      }
    }
  }

  private modify(args: readonly string[], group: LinkGroup, choose: (current: string | null) => string | null): void {
    this.log(`run with ${args.join(' ')}`);
    const current = this.current(group.name);
    this.selectMode(group, current);
    this.update(group, current, choose(current));
  }

  private print(line: string): void { this.streams.stdout(`${line}\n`); }
  private info(message: string): void { if (this.request.verbosity >= 0) this.print(`${PROGRAM}: ${message}`); }
  private verbose(message: string): void { if (this.request.verbosity >= 1) this.print(`${PROGRAM}: ${message}`); }
  private debug(message: string): void { if (this.request.verbosity >= 2) this.streams.stderr(`DEBUG: ${message}\n`); }
  private warning(message: string): void { if (this.request.verbosity >= 0) this.streams.stderr(`${PROGRAM}: warning: ${message}\n`); }
  private log(message: string): void { this.files.append(this.request.log, `${PROGRAM} ${this.host.timestamp()}: ${message}\n`); }

  private rooted(path: string): string { return `${this.request.root}${path}`; }
  private isMissing(path: string): boolean { return !this.files.exists(this.rooted(path)); }
  private kindOf(path: string): PathKind { return this.files.kind(this.rooted(path)); }
  private targetOf(path: string): string | null { return this.files.target(this.rooted(path)); }
  private current(name: string): string | null { return this.targetOf(this.alternative(name)); }
  private alternative(name: string): string { return `${this.request.alternatives}/${name}`; }
  private record(name: string): string { return `${this.request.administration}/${name}`; }

  private demand(refusal: string | null, failure: string): void {
    if (refusal !== null) throw new AlternativesFailure(`${failure}: ${refusal}`);
  }

  private removePath(path: string): void {
    this.demand(this.files.remove(path), `unable to remove '${path}'`);
  }

  private load(name: string, mode: 'warn' | 'lax'): LinkGroup | null {
    const text = this.files.read(this.record(name));
    if (text === null || text === '') return null;
    try {
      const { group, missing } = LinkGroup.parse(name, text, (path) => this.isMissing(path));
      if (mode === 'warn') {
        for (const file of missing) this.warning(`alternative ${file} (part of link group ${name}) doesn't exist; removing from list of alternatives`);
      }
      return group;
    } catch (error) {
      if (!(error instanceof CorruptGroup)) throw error;
      if (mode === 'lax') return null;
      throw new AlternativesFailure(`${this.record(name)} corrupt: ${error.message}`);
    }
  }

  private loadAll(): LinkGroup[] {
    return [...this.files.list(this.request.administration)].filter((name) => !name.endsWith(TEMPORARY)).sort()
      .map((name) => this.load(name, 'lax')).filter((group): group is LinkGroup => group !== null);
  }

  private setStatus(group: LinkGroup, status: GroupStatus): void {
    if (group.status !== status) {
      group.modified = true;
      if (group.status !== null) this.log(`status of link group ${group.link} set to ${status}`);
    }
    group.status = status;
  }

  private selectMode(group: LinkGroup, current: string | null): void {
    if (current === null) {
      this.verbose(`setting up automatic selection of ${group.name}`);
      this.setStatus(group, 'auto');
    } else if (group.choice(current) === undefined) {
      const link = this.rooted(this.alternative(group.name));
      if (this.isMissing(current)) {
        this.warning(`${link} is dangling; it will be updated with best choice`);
        this.setStatus(group, 'auto');
      } else if (group.status !== 'manual') {
        this.warning(`${link} has been changed (manually or by a script); switching to manual updates only`);
        this.setStatus(group, 'manual');
      }
    }
  }

  private chooseManually(group: LinkGroup, path: string): string {
    if (group.choice(path) === undefined) throw new AlternativesFailure(`alternative ${path} for ${group.name} not registered; not setting`);
    this.setStatus(group, 'manual');
    return path;
  }

  private chooseAutomatically(group: LinkGroup, current: string | null): string | null {
    this.setStatus(group, 'auto');
    const best = group.best(current);
    if (best === undefined) this.info(`there is no program which provides ${group.name}`);
    return best?.file ?? null;
  }

  private withdraw(group: LinkGroup, current: string | null, path: string): string | null {
    if (!group.removeChoice(path)) this.verbose(`alternative ${path} for ${group.name} not registered; not removing`);
    if (current !== path) return null;
    if (group.status === 'manual') {
      this.info(`removing manually selected alternative - switching ${group.name} to auto mode`);
      this.setStatus(group, 'auto');
    }
    return group.best(current)?.file ?? null;
  }

  private install(args: readonly string[]): void {
    const { installed, choice } = this.request;
    if (installed === null || choice === null) return;
    this.checkInstallation(installed, choice);
    const known = this.load(installed.name, 'warn');
    const group = known ?? installed;
    this.modify(args, group, (current) => {
      if (known !== null) this.evolve(known, installed, current, choice);
      group.addChoice(choice);
      if (group.status === 'auto') return group.best(current)?.file ?? null;
      this.verbose(`automatic updates of ${this.alternative(group.name)} are disabled; leaving it alone`);
      this.verbose(`to return to automatic updates use '${PROGRAM} --auto ${group.name}'`);
      return null;
    });
  }

  private checkInstallation(installed: LinkGroup, choice: Choice): void {
    checkName(installed.name);
    checkAbsolute('link', installed.link ?? '');
    checkAbsolute('path', choice.file);
    const parents = new Map<string, LinkGroup>();
    const links = new Map<string, LinkGroup>();
    const claim = (map: Map<string, LinkGroup>, key: string, group: LinkGroup): void => { if (!map.has(key)) map.set(key, group); };
    for (const group of this.loadAll()) {
      claim(links, group.link ?? '', group);
      claim(parents, group.name, group);
      for (const slave of group.slaves) {
        claim(links, slave.link, group);
        claim(parents, slave.name, group);
      }
    }
    const foreign = (group: LinkGroup | undefined): LinkGroup | null => (group === undefined || group.name === installed.name ? null : group);
    const parent = foreign(parents.get(installed.name));
    if (parent !== null) throw new AlternativesFailure(`alternative ${installed.name} can't be master: it is a slave of ${parent.name}`);
    const owner = foreign(links.get(installed.link ?? ''));
    if (owner !== null) throw new AlternativesFailure(`alternative link ${installed.link} is already managed by ${owner.name}`);
    if (this.isMissing(choice.file)) throw new AlternativesFailure(`alternative path ${this.rooted(choice.file)} doesn't exist`);
    for (const slave of installed.slaves) {
      checkName(slave.name);
      checkAbsolute('link', slave.link);
      checkAbsolute('path', choice.slaves.get(slave.name) ?? '');
      const holder = foreign(parents.get(slave.name));
      if (holder !== null) {
        throw new AlternativesFailure(`alternative ${slave.name} can't be slave of ${installed.name}: it is a ${holder.name === slave.name ? 'master alternative' : `slave of ${holder.name}`}`);
      }
      const manager = links.get(slave.link);
      const outsider = foreign(manager);
      if (outsider !== null) throw new AlternativesFailure(`alternative link ${slave.link} is already managed by ${outsider.name}`);
      const namesake = manager?.slaves.find((known) => known.link === slave.link);
      if (namesake !== undefined && namesake.name !== slave.name) {
        throw new AlternativesFailure(`alternative link ${slave.link} is already managed by ${namesake.name} (slave of ${manager?.name})`);
      }
    }
  }

  private evolve(group: LinkGroup, installed: LinkGroup, current: string | null, choice: Choice): void {
    const [old, wanted] = [group.link ?? '', installed.link ?? ''];
    if (old !== wanted && this.kindOf(old) === 'symlink') {
      this.info(`renaming ${installed.name} link from ${this.rooted(old)} to ${this.rooted(wanted)}`);
      this.move(old, wanted);
    }
    group.setLink(wanted);
    for (const slave of installed.slaves) {
      this.evolveSlave(group, slave, current, choice);
      group.addSlave(slave.name, slave.link).updated = slave.updated;
    }
  }

  private evolveSlave(group: LinkGroup, slave: SlaveLink, current: string | null, choice: Choice): void {
    const known = group.slave(slave.name);
    if (known === undefined) { slave.updated = true; return; }
    if (known.link === slave.link || this.kindOf(known.link) !== 'symlink') return;
    const file = current === choice.file ? choice.slaves.get(slave.name) ?? null : this.current(slave.name);
    if (file !== null && !this.isMissing(file)) {
      this.info(`renaming ${slave.name} slave link from ${this.rooted(known.link)} to ${this.rooted(slave.link)}`);
      this.move(known.link, slave.link);
    } else this.removePath(this.rooted(known.link));
    slave.updated = true;
  }

  private move(from: string, to: string): void {
    this.demand(this.files.rename(this.rooted(from), this.rooted(to)), `unable to install '${this.rooted(from)}' as '${this.rooted(to)}'`);
  }

  private update(group: LinkGroup, before: string | null, chosen: string | null): void {
    let current = before;
    if (group.choices.length === 0) {
      this.log(`link group ${group.name} fully removed`);
      return this.removeFiles(group);
    }
    if (chosen !== null && chosen !== current) {
      this.log(`link group ${group.name} updated to point to ${chosen}`);
      this.info(`using ${chosen} to provide ${group.link} (${group.name}) in ${describeStatus(group.status ?? 'auto')}`);
      this.debug(`prepare_install(${chosen})`);
      this.prepare(group, chosen);
    } else {
      const reason = this.updateReason(group);
      if (reason !== 'none') {
        if (reason === 'slaves-changed') {
          this.log(`link group ${group.name} updated with changed slaves`);
          this.info(`updating alternative ${current} because link group ${group.name} has changed slave links`);
        } else {
          this.log(`auto-repair link group ${group.name}`);
          this.warning(`forcing reinstallation of alternative ${current ?? '(null)'} because link group ${group.name} is broken`);
        }
        if (current !== null && group.choice(current) === undefined) {
          const best = group.best(current)!;
          this.warning(`current alternative ${current} is unknown, switching to ${best.file} for link group ${group.name}`);
          current = best.file;
          this.setStatus(group, 'auto');
        }
        if (current !== null) this.prepare(group, current);
      }
    }
    if (group.modified) {
      this.debug(`${group.name} is modified and will be saved`);
      this.save(group);
    }
    this.commit();
  }

  private updateReason(group: LinkGroup): UpdateReason {
    if (this.targetOf(group.link ?? '') !== this.alternative(group.name)) return 'broken';
    const current = this.current(group.name);
    if (current === null) return 'broken';
    const choice = group.choice(current);
    if (choice === undefined) return 'none';
    let reason: UpdateReason = 'none';
    for (const slave of group.slaves) {
      if (!this.hasBrokenSlave(slave, choice)) continue;
      if (!slave.updated) return 'broken';
      reason = 'slaves-changed';
    }
    return reason;
  }

  private canInstallSlave(choice: Choice, name: string): boolean {
    const file = choice.slaves.get(name) ?? '';
    return file !== '' && !this.isMissing(file);
  }

  private hasBrokenSlave(slave: SlaveLink, choice: Choice): boolean {
    const link = this.alternative(slave.name);
    if (this.canInstallSlave(choice, slave.name)) return this.targetOf(slave.link) !== link || this.targetOf(link) !== choice.slaves.get(slave.name);
    return this.kindOf(slave.link) !== 'missing' || this.kindOf(link) !== 'missing';
  }

  private prepare(group: LinkGroup, file: string): void {
    const choice = group.choice(file);
    if (choice === undefined) throw new AlternativesFailure(`can't install unknown choice ${file}`);
    this.prepareLink(group.name, group.link ?? '', file);
    for (const slave of group.slaves) {
      const target = choice.slaves.get(slave.name) ?? '';
      if (this.canInstallSlave(choice, slave.name)) { this.prepareLink(slave.name, slave.link, target); continue; }
      if (target !== '') this.warning(`skip creation of ${slave.link} because associated file ${target} (of link group ${group.name}) doesn't exist`);
      if (this.canRemove(slave.link)) this.commits.push({ remove: slave.link });
      else this.warning(`not removing ${slave.link} since it's not a symlink`);
      this.commits.push({ remove: this.alternative(slave.name) });
    }
  }

  private prepareLink(name: string, link: string, file: string): void {
    const directory = this.rooted(this.request.alternatives);
    if (!this.files.exists(directory)) this.demand(this.files.makeDirectory(directory), `cannot create alternatives directory '${directory}'`);
    this.stage(this.alternative(name), file);
    if (this.needsUpdate(link, this.alternative(name))) this.stage(link, this.alternative(name));
  }

  private stage(link: string, target: string): void {
    const temporary = `${link}${TEMPORARY}`;
    this.removePath(this.rooted(temporary));
    this.demand(this.files.symlink(this.rooted(temporary), target), `error creating symbolic link '${this.rooted(temporary)}'`);
    this.commits.push({ from: temporary, to: link });
  }

  private canRemove(link: string): boolean {
    return this.request.force || this.kindOf(link) !== 'other';
  }

  private needsUpdate(link: string, target: string): boolean {
    if (this.request.force) return true;
    switch (this.kindOf(link)) {
      case 'symlink': return this.targetOf(link) !== target;
      case 'other': this.warning(`not replacing ${link} with a link`); return false;
      default: return true;
    }
  }

  private commit(): void {
    for (const operation of this.commits.splice(0)) {
      if ('remove' in operation) this.removePath(this.rooted(operation.remove));
      else this.move(operation.from, operation.to);
    }
  }

  private save(group: LinkGroup): void {
    for (const { name, link } of group.dropUnusedSlaves()) this.verbose(`discarding obsolete slave link ${name} (${link})`);
    const { administration } = this.request;
    if (!this.files.exists(administration)) {
      this.demand(this.files.makeDirectory(administration), `cannot create administrative directory '${administration}'`);
    }
    const temporary = `${this.record(group.name)}${TEMPORARY}`;
    this.demand(this.files.write(temporary, group.render()), `unable to create file '${temporary}'`);
    this.demand(this.files.rename(temporary, this.record(group.name)), `unable to install '${temporary}' as '${this.record(group.name)}'`);
  }

  private removeFiles(group: LinkGroup): void {
    for (const { name, link } of [{ name: group.name, link: group.link ?? '' }, ...group.slaves]) {
      this.removePath(this.rooted(`${link}${TEMPORARY}`));
      if (this.canRemove(link)) this.removePath(this.rooted(link));
      this.removePath(this.rooted(`${this.alternative(name)}${TEMPORARY}`));
      this.removePath(this.rooted(this.alternative(name)));
    }
    this.removePath(this.record(group.name));
  }

  private display(group: LinkGroup): void {
    const current = this.current(group.name);
    const best = group.best(current);
    this.print(`${group.name} - ${describeStatus(group.status ?? 'auto')}`);
    this.print(best === undefined ? '  link best version not available' : `  link best version is ${best.file}`);
    this.print(current === null ? '  link currently absent' : `  link currently points to ${current}`);
    this.print(`  link ${group.name} is ${group.link}`);
    for (const slave of group.slaves) this.print(`  slave ${slave.name} is ${slave.link}`);
    for (const choice of group.choices) {
      this.print(`${choice.file} - priority ${choice.priority}`);
      for (const [name, file] of choice.slaves) if (file !== '') this.print(`  slave ${name}: ${file}`);
    }
  }

  private query(group: LinkGroup): void {
    const current = this.current(group.name);
    const best = group.best(current);
    this.print(`Name: ${group.name}`);
    this.print(`Link: ${group.link}`);
    if (group.slaves.length > 0) this.print('Slaves:');
    for (const { name, link } of group.slaves) this.print(` ${name} ${link}`);
    this.print(`Status: ${group.status}`);
    if (best !== undefined) this.print(`Best: ${best.file}`);
    this.print(`Value: ${current ?? 'none'}`);
    for (const choice of group.choices) {
      this.print(`\nAlternative: ${choice.file}`);
      this.print(`Priority: ${choice.priority}`);
      if (group.slaves.length === 0) continue;
      this.print('Slaves:');
      for (const [name, file] of choice.slaves) if (file !== '') this.print(` ${name} ${file}`);
    }
  }

  private printSelections(): void {
    for (const group of this.loadAll()) {
      this.print(`${group.name.padEnd(30)} ${(group.status ?? 'auto').padEnd(8)} ${this.current(group.name) ?? ''}`);
    }
  }

  private readSelections(): void {
    const groups = this.loadAll();
    const { selections } = this.host;
    if (selections === '') return;
    if (!selections.endsWith('\n')) throw new AlternativesFailure('line too long or not terminated while trying to read <standard input>');
    for (const line of selections.slice(0, -1).split('\n')) {
      const parts = /^([^ \t]*)[ \t]+([^ \t]*)[ \t]+(.+)$/.exec(line);
      if (parts === null) { this.info(`skip invalid selection line: ${line.split(/[ \t]/)[0]}`); continue; }
      const [, name, status, choice] = parts;
      const group = groups.find((known) => known.name === name);
      if (group === undefined) this.info(`skip unknown alternative ${name}`);
      else this.applySelection(group, status, choice);
    }
  }

  private applySelection(group: LinkGroup, status: string, choice: string): void {
    this.debug(`set_selection(${group.name}, ${status}, ${choice})`);
    let chosen: string | null = null;
    if (status === 'auto') {
      this.info(`selecting alternative ${group.name} as auto`);
      chosen = this.chooseAutomatically(group, this.current(group.name));
    } else if (group.choice(choice) !== undefined) {
      this.info(`selecting alternative ${group.name} as choice ${choice}`);
      chosen = this.chooseManually(group, choice);
    } else this.info(`alternative ${group.name} unchanged because choice ${choice} is not available`);
    if (chosen === null) return;
    const current = this.current(group.name);
    this.selectMode(group, current);
    this.update(group, current, chosen);
  }

  private *configureAll(): AlternativesDialogue {
    for (const group of this.loadAll()) yield* this.configure(group);
  }

  private *configure(group: LinkGroup): AlternativesDialogue {
    const current = this.current(group.name);
    this.selectMode(group, current);
    let chosen: string | null = null;
    if (group.choices.length === 0) {
      this.print(`There is no program which provides ${group.name}.`);
      this.print('Nothing to configure.');
    } else if (this.request.skipAuto && group.status === 'auto') {
      this.display(group);
    } else if (group.choices.length === 1 && group.status === 'auto' && current !== null) {
      this.print(`There is only one alternative in link group ${group.name} (providing ${group.link}): ${current}`);
      this.print('Nothing to configure.');
    } else chosen = yield* this.ask(group, current);
    this.update(group, current, chosen);
  }

  private *ask(group: LinkGroup, current: string | null): Generator<string, string | null, string | null> {
    const best = group.best(current)!;
    const width = Math.max(15, ...group.choices.map(({ file }) => file.length + 1));
    const row = (status: GroupStatus, choice: Choice, index: number): string => {
      const mark = group.status === status && current === choice.file ? '*' : ' ';
      const priority = `${choice.priority < 0 ? '' : ' '}${choice.priority}`.padEnd(10);
      return `${mark} ${String(index).padEnd(12)} ${choice.file.padEnd(width)} ${priority} ${describeStatus(status)}`;
    };
    for (;;) {
      const count = group.choices.length;
      this.print(count === 1
        ? `There is ${count} choice for the alternative ${group.name} (providing ${group.link}).`
        : `There are ${count} choices for the alternative ${group.name} (providing ${group.link}).`);
      this.print('');
      this.print(`  ${'Selection'.padEnd(12)} ${'Path'.padEnd(width)} ${'Priority'.padEnd(10)} Status`);
      this.print('------------------------------------------------------------');
      this.print(row('auto', best, 0));
      group.choices.forEach((choice, index) => this.print(row('manual', choice, index + 1)));
      this.print('');
      const answer = yield 'Press <enter> to keep the current choice[*], or type selection number: ';
      if (answer === null) return null;
      if (answer === '') return current;
      if (/^\s*\+?\d+$/.test(answer)) {
        const index = Number(answer);
        if (index === 0) { this.setStatus(group, 'auto'); return best.file; }
        const picked = group.choices[index - 1];
        if (picked !== undefined) { this.setStatus(group, 'manual'); return picked.file; }
      } else if (group.choice(answer) !== undefined) {
        this.setStatus(group, 'manual');
        return answer;
      }
    }
  }
}
