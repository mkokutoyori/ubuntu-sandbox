import { fnmatch } from '../fs/Glob';
import { commandFor, optionsFor, readKmodConfig, softdepOf, underscored, type KmodConfig, type KmodFiles, type KmodReport } from './KmodConfig';
import type { KernelModuleTable, KernelRefusal } from './KernelModuleTable';

export interface KmodHost {
  readonly files: KmodFiles;
  readonly table: KernelModuleTable;
  readonly privileged: boolean;
  readonly report: KmodReport;
  readonly configurationPaths?: readonly string[];
  readonly directory?: string;
  runCommand(command: string, module: string): number;
}

export interface FoundModule {
  readonly name: string;
  readonly alias: string | null;
}

export type ProbeFailure = KernelRefusal | 'EPERM';
export type ProbeAction = (install: boolean, target: string, options: string) => void;

export interface ProbeFlags {
  readonly ignoreCommands?: boolean;
  readonly ignoreLoaded?: boolean;
  readonly dryRun?: boolean;
  readonly blacklistAliases?: boolean;
  readonly blacklist?: boolean;
  readonly failOnLoaded?: boolean;
  readonly shown?: ProbeAction;
}

const ERRORS: Readonly<Record<ProbeFailure, string>> = {
  EEXIST: 'File exists', ENOENT: 'No such file or directory', EINVAL: 'Invalid argument',
  EWOULDBLOCK: 'Resource temporarily unavailable', EPERM: 'Operation not permitted',
};

export const errorText = (failure: ProbeFailure): string => ERRORS[failure];

const COMMAND_SITE = '../libkmod/libkmod-module.c:990 command_do()';
const REMOVE_SITE = '../libkmod/libkmod-module.c:799 kmod_module_remove_module()';
const MISSING_SITE = '../libkmod/libkmod-module.c:838 kmod_module_insert_module()';

export const withCommandLineOptions = (command: string, options: string): string => command.replaceAll('$CMDLINE_OPTS', options);

interface ProbeStep {
  readonly module: string;
  readonly ignoresCommand: boolean;
}

export class ModuleProbe {
  readonly config: KmodConfig;

  constructor(readonly host: KmodHost) {
    this.config = readKmodConfig(host.files, host.report, host.configurationPaths);
  }

  get directory(): string {
    return this.host.directory ?? this.host.table.directory;
  }

  private onDisk(name: string) {
    return this.directory === this.host.table.directory ? this.host.table.describe(name) : undefined;
  }

  lookup(typed: string): FoundModule[] | null {
    const name = underscored(typed);
    if (name === null) return null;
    const aliased = this.config.aliases.filter(({ key }) => fnmatch(key, name));
    if (aliased.length > 0) return aliased.map(({ key, value }) => ({ name: value, alias: key }));
    const commanded = [...this.config.installCommands, ...this.config.removeCommands].some(({ key }) => key === name);
    return this.onDisk(name) !== undefined || commanded ? [{ name, alias: null }] : [];
  }

  isLoaded(module: string): boolean {
    return this.host.table.has(module);
  }

  insert(found: FoundModule, flags: ProbeFlags, extraOptions = ''): ProbeFailure | 'blacklisted' | null {
    if (flags.ignoreLoaded !== true && this.isLoaded(found.name)) return flags.failOnLoaded === true ? 'EEXIST' : null;
    const obeysBlacklist = flags.blacklist === true || (flags.blacklistAliases === true && found.alias !== null);
    if (obeysBlacklist && this.config.blacklists.includes(found.name)) return 'blacklisted';
    const required = new Set([found.name, ...this.dependenciesOf(found.name)]);
    for (const step of this.steps(found.name, flags.ignoreCommands === true)) {
      if (flags.ignoreLoaded !== true && this.isLoaded(step.module)) continue;
      const failure = this.perform(step, flags, [
        optionsFor(this.config, step.module, step.module === found.name ? found.alias : null), step.module === found.name ? extraOptions : '',
      ]);
      if (failure !== null && failure !== 'EEXIST' && required.has(step.module)) return failure;
    }
    return null;
  }

  private perform({ module, ignoresCommand }: ProbeStep, flags: ProbeFlags, [configured, extra]: readonly [string, string]): ProbeFailure | null {
    const options = configured === '' && extra === '' ? '' : configured === '' ? extra : `${configured} ${extra}`;
    const command = ignoresCommand ? null : commandFor(this.config.installCommands, module);
    if (command !== null) {
      flags.shown?.(true, command, options);
      return flags.dryRun === true ? null : this.runInstallCommand(command, module, options);
    }
    const described = this.onDisk(module);
    if (described !== undefined) flags.shown?.(false, this.host.table.filenameOf(described), options);
    return flags.dryRun === true ? null : this.insertModule(module, options);
  }

  insertModule(module: string, options: string): ProbeFailure | null {
    if (this.onDisk(module) === undefined) {
      this.host.report(MISSING_SITE, `could not find module by name='${module}'`);
      return 'ENOENT';
    }
    return this.host.privileged ? this.host.table.load(module, options) : 'EPERM';
  }

  private runInstallCommand(command: string, module: string, options: string): ProbeFailure | null {
    const text = withCommandLineOptions(command, options);
    const status = this.host.runCommand(text, module);
    if (status === 0) return null;
    this.host.report(COMMAND_SITE, `Error running install command '${text}' for module ${module}: retcode ${status}`);
    return 'EINVAL';
  }

  private steps(module: string, ignoreCommands: boolean): ProbeStep[] {
    const steps: ProbeStep[] = [];
    const visited = new Set<string>();
    const withSoftdeps = (name: string): void => {
      const softdep = softdepOf(this.config, name);
      const probed = (names: readonly string[]) => names.flatMap((typed) => this.lookup(typed) ?? []).forEach((found) => visit(found.name, false));
      probed(softdep?.pre ?? []);
      steps.push({ module: name, ignoresCommand: (softdep?.pre.length ?? 0) + (softdep?.post.length ?? 0) > 0 });
      probed(softdep?.post ?? []);
    };
    const visit = (name: string, ignoresCommand: boolean): void => {
      if (visited.has(name)) return;
      visited.add(name);
      for (const dependency of this.dependenciesOf(name)) withSoftdeps(dependency);
      if (ignoresCommand) steps.push({ module: name, ignoresCommand });
      else withSoftdeps(name);
    };
    visit(module, ignoreCommands);
    return steps;
  }

  dependenciesOf(module: string): string[] {
    const ordered: string[] = [];
    const visit = (name: string): void => {
      for (const dependency of this.onDisk(name)?.depends ?? []) {
        if (ordered.includes(dependency)) continue;
        visit(dependency);
        ordered.push(dependency);
      }
    };
    visit(module);
    return ordered;
  }

  removeFromKernel(module: string): ProbeFailure | null {
    const failure = this.host.privileged ? this.host.table.remove(module) : 'EPERM';
    if (failure !== null) this.host.report(REMOVE_SITE, `could not remove '${module}': ${errorText(failure)}`);
    return failure;
  }
}
