import type { FilePermission } from '../PolicyModel';
import type { ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { withProfileFlags, profileHeaderOf, type FlagChange } from '../ProfileFlags';
import { PROFILE_MODE_CHANGES } from '../ProfileModeTool';
import type { PolicyFilesystem } from '../PolicyStore';
import { readLog, type LogMode, type LoggedEvents, type ProfileEvents } from './LogReader';
import type { Dialogue, PromptCommand, PromptDialog } from './PromptDialog';
import { SeverityDatabase } from './Severity';
import { toolConfigurationOf, type ToolConfiguration } from './ToolConfiguration';
import { ProfileStorage, ToolProfiles, combinedName, type ProfileFamily } from './ToolProfiles';
import {
  CapabilityToolRule, ChangeProfileToolRule, FileToolRule, Glob, IncludeToolRule, NetworkToolRule, ProfileToolError, PtraceToolRule, RULE_TYPES, SignalToolRule, VerbatimToolRule,
  includeRuleOf, ruleOf, type Heading, type RuleType, type ToolRule,
} from './ToolRules';
import { LOGPROF_CONFIGURATION_PATH, SEVERITY_DATABASE_PATH } from './UtilsPackageFiles';

export interface ProfileLearnerHost {
  readonly files: PolicyFilesystem;
  readonly mayWritePolicy: boolean;
  readonly workingDirectory: string;
  exists(path: string): boolean;
  isExecutable(path: string): boolean;
  which(program: string): string | null;
  realPath(path: string): string | null;
  librariesOf(program: string): readonly string[];
  write(path: string, text: string): void;
  unlink(path: string): void;
  parser(args: readonly string[]): ToolOutput;
  diff(from: { readonly name: string; readonly text: string }, to: { readonly name: string; readonly text: string }): string;
  dateText(): string;
}

const EXTRA_PROFILES = '/usr/share/apparmor/extra-profiles';
const PARSERS = ['/sbin/apparmor_parser', '/sbin/subdomain_parser'];
const LARGEST_SEARCHED_PROGRAM = 100_000;
const EVERY_EXEC = 'ipcnu';
const EXEC_COMMANDS: ReadonlySet<PromptCommand> = new Set(['CMD_ix', 'CMD_px', 'CMD_cx', 'CMD_nx', 'CMD_pix', 'CMD_cix', 'CMD_nix', 'CMD_ux', 'CMD_DENY']);
const SHELL_ABSTRACTIONS: readonly (readonly [RegExp, string])[] = [
  [/^(?:bash|dash|sh)$/, 'abstractions/bash'], [/^perl$/, 'abstractions/perl'], [/^python(?:[23]|[23]\.[0-9]+)?$/, 'abstractions/python'], [/^ruby(?:[0-9]+(?:\.[0-9]+)*)?$/, 'abstractions/ruby'],
];
const MODE_TITLES: Readonly<Record<LogMode, string>> = { PERMITTING: 'Complain-mode changes:', REJECTING: 'Enforce-mode changes:' };
const sorted = (values: Iterable<string>): string[] => [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const capitalized = (text: string): string => text[0].toUpperCase() + text.slice(1);
const fullPath = (path: string, directory: string): string => (path.startsWith('/') ? path : `${directory === '/' ? '' : directory}/${path}`);

type LearntRules = Map<LogMode, Map<string, Map<string, ProfileStorage>>>;

export class ProfileLearner {
  readonly directory: string;
  readonly profiles: ToolProfiles;
  readonly configuration: ToolConfiguration;
  readonly changed = new Set<string>();
  readonly modeAfterwards = new Map<string, 'enforce' | string>();
  private readonly userGlobs = new Map<string, Glob>();
  private readonly chosenHats = new Map<string, PromptCommand>();
  private severities: SeverityDatabase | null = null;
  private inactiveRead = false;
  private logFile = '';

  constructor(private readonly host: ProfileLearnerHost, private readonly dialog: PromptDialog, directory: string | null) {
    this.configuration = toolConfigurationOf(host.files.read(LOGPROF_CONFIGURATION_PATH) ?? '');
    this.directory = (directory === null ? this.firstOf('profiledir', (path) => host.files.isDirectory(path)) ?? '/etc/apparmor.d' : fullPath(directory, host.workingDirectory)).replace(/(.)\/$/, '$1');
    if (!host.files.isDirectory(this.directory)) throw new ProfileToolError(`Can't find AppArmor profiles in ${this.directory}`);
    if ((this.firstOf('parser', (path) => host.exists(path)) ?? PARSERS.find((path) => host.exists(path))) === undefined) throw new ProfileToolError(`Can't find apparmor_parser at ${PARSERS[0]}`);
    this.profiles = new ToolProfiles(host.files, this.directory, this.configuration.entries('required_hats'), (text) => dialog.important(text));
  }

  private firstOf(key: string, accepted: (path: string) => boolean): string | undefined {
    return (this.configuration.value('settings', key) ?? '').split(/\s+/).find((path) => path !== '' && accepted(path));
  }

  get log(): string { return this.logFile; }

  useLog(asked: string | null): void {
    const { host } = this;
    this.logFile = asked === null ? this.firstOf('logfiles', (path) => host.exists(path)) ?? '/var/log/syslog' : asked;
    const path = fullPath(this.logFile, host.workingDirectory);
    if (!host.exists(path)) {
      throw new ProfileToolError(asked === null ? `Can't find system log "${this.logFile}". Please check permissions.` : `The logfile ${this.logFile} does not exist. Please check the path.`);
    }
    if (host.files.isDirectory(path)) throw new ProfileToolError(`${this.logFile} is a directory. Please specify a file as logfile`);
  }

  readActive(aloud: boolean): void {
    if (aloud) this.dialog.info(`Updating AppArmor profiles in ${this.directory}.`);
    this.profiles.readActive();
  }

  checkQualifiers(program: string): void {
    const qualifier = this.configuration.value('qualifiers', program);
    if (qualifier === null || qualifier === 'p') return;
    throw new ProfileToolError(`${program} is currently marked as a program that should not have its own\nprofile.  Usually, programs are marked this way if creating a profile for \nthem is likely to break the rest of the system.  If you know what you're\ndoing and are certain you want to create a profile for this program, edit\nthe corresponding entry in the [qualifiers] section in /etc/apparmor/logprof.conf.`);
  }

  logText(): string { return this.host.files.read(fullPath(this.logFile, this.host.workingDirectory)) ?? ''; }

  *learn(mark: string): Dialogue<void> {
    this.dialog.info(`Reading log entries from ${this.logFile}.`);
    this.severities ??= this.severityDatabase();
    const logged = readLog(this.logText(), mark, (name) => this.profiles.knows(name));
    if (yield* this.askExecs(logged)) return;
    if (yield* this.askHats(logged)) return;
    yield* this.askRules(this.collapsed(logged));
    yield* this.save();
  }

  private severityDatabase(): SeverityDatabase {
    const text = this.host.files.read(SEVERITY_DATABASE_PATH);
    if (text === null) throw new ProfileToolError(`[Errno 2] No such file or directory: '${SEVERITY_DATABASE_PATH}'`);
    return new SeverityDatabase(text);
  }

  private severityOf(rule: ToolRule, profile: string): readonly Heading[] {
    const database = this.severities as SeverityDatabase;
    database.useVariables(this.profiles.variablesFor(profile));
    const rank = rule.severity(database);
    return rank === null ? [] : [['Severity', String(rank)]];
  }

  private *askExecs(logged: LoggedEvents): Dialogue<boolean> {
    for (const events of Object.values(logged)) {
      for (const [profile, noted] of events) {
        if (noted.finalName.includes('//') && noted.execs.size > 0) {
          this.dialog.important(`WARNING: Ignoring exec event in ${noted.finalName}, nested profiles are not supported yet.`);
          continue;
        }
        for (const [program, targets] of noted.execs) {
          for (const target of targets) {
            const storage = this.profiles.active.get(profile)?.get(profile);
            if (storage === undefined) continue;
            const wanted = new FileToolRule({ path: Glob.fromLog(program), permissions: new Set(), exec: 'any' });
            if (this.profiles.knowsRule(storage, 'file', wanted)) continue;
            if (yield* this.askExec(storage, profile, program, events.get(target))) return true;
          }
        }
      }
    }
    return false;
  }

  private execFunctions(options: string, inheriting: boolean): PromptCommand[] {
    const named = (letters: string, suffix: string): PromptCommand[] => [...letters].filter((letter) => options.includes(letter)).map((letter) => `CMD_${letter}${suffix}` as PromptCommand);
    const chosen: PromptCommand[] = options.includes('i') ? ['CMD_ix'] : [];
    const fallbacks = inheriting ? (options.includes('i') ? named('pcn', 'ix') : []) : named('cpn', 'x');
    const unconfined: PromptCommand[] = options.includes('u') ? ['CMD_ux'] : [];
    if (inheriting) chosen.push(...fallbacks, ...(fallbacks.length > 0 ? ['CMD_EXEC_IX_OFF' as const] : []), ...unconfined);
    else chosen.push(...fallbacks, ...unconfined, ...(fallbacks.length > 0 ? ['CMD_EXEC_IX_ON' as const] : []));
    return [...chosen, 'CMD_DENY', 'CMD_ABORT', 'CMD_FINISHED'];
  }

  private *askExec(storage: ProfileStorage, profile: string, program: string, targetEvents: ProfileEvents | undefined): Dialogue<boolean> {
    const { dialog, profiles } = this;
    const options = this.configuration.value('qualifiers', program) ?? EVERY_EXEC;
    const existing = profiles.fileAttachedTo(program);
    const hasProfile = options.includes('p') && this.host.exists(existing);
    if (hasProfile) dialog.plain(`Target profile exists: ${existing}\n`);
    const fallback: PromptCommand = hasProfile ? 'CMD_px' : options.includes('i') ? 'CMD_ix' : options.includes('c') ? 'CMD_cx' : options.includes('n') ? 'CMD_nx' : 'CMD_DENY';
    const probe = new FileToolRule({ path: Glob.fromLog(program), permissions: new Set(), exec: 'x' });
    const headers: readonly Heading[] = [['Profile', profile], ['Execute', program], ...this.severityOf(probe, profile)];
    let inheriting = false;
    let chosen: PromptCommand | null = null;
    let target: string | null = null;
    let mode = '';
    while (chosen === null) {
      const functions = this.execFunctions(options, inheriting);
      const { command } = yield* dialog.prompt({ headers, functions, fallback: functions.includes(fallback) ? fallback : 'CMD_ix' });
      if (command === 'CMD_EXEC_IX_ON' || command === 'CMD_EXEC_IX_OFF') {
        inheriting = !inheriting;
        continue;
      }
      if (command === 'CMD_FINISHED') {
        yield* this.save();
        return true;
      }
      if (!EXEC_COMMANDS.has(command)) continue;
      let kind: PromptCommand = command;
      if (command === 'CMD_nx' || command === 'CMD_nix') {
        const local = yield* dialog.yesNo('Are you specifying a transition to a local profile?', 'n');
        kind = `CMD_${local ? 'c' : 'p'}${command === 'CMD_nx' ? 'x' : 'ix'}` as PromptCommand;
        target = yield* dialog.string('Enter profile name to transition to: ', program);
        if (target === '') target = null;
      }
      if (kind === 'CMD_DENY') chosen = kind;
      else if (kind === 'CMD_ix') {
        chosen = kind;
        mode = 'ix';
      } else if (kind === 'CMD_ux') {
        mode = yield* this.unconfinedMode(program);
        if (mode !== '') chosen = kind;
      } else {
        const sanitises = yield* dialog.yesNo(this.usesLoaderVariables(profile)
          ? 'Should AppArmor sanitise the environment when\nswitching profiles?\n\nSanitising environment is more secure,\nbut this application appears to be using LD_PRELOAD\nor LD_LIBRARY_PATH and sanitising the environment\ncould cause functionality problems.'
          : 'Should AppArmor sanitise the environment when\nswitching profiles?\n\nSanitising environment is more secure,\nbut some applications depend on the presence\nof LD_PRELOAD or LD_LIBRARY_PATH.', 'y');
        mode = kind.slice('CMD_'.length);
        if (sanitises) mode = capitalized(mode);
        chosen = kind;
      }
    }
    this.changed.add(profile);
    if (chosen === 'CMD_DENY') {
      storage.rules.file.add(new FileToolRule({ path: Glob.fromLog(program), permissions: new Set(), exec: 'x', deny: true }));
      if (targetEvents !== undefined) targetEvents.finalName = '';
      return false;
    }
    const inherits = mode.includes('i');
    storage.rules.file.add(new FileToolRule({
      path: Glob.fromLog(program), permissions: new Set<FilePermission>(inherits ? ['m', 'r'] : []), exec: mode, target: target === null ? null : Glob.fromLog(target),
    }));
    if (inherits) this.allowInterpreter(storage, program);
    yield* this.followTransition(chosen, profile, target ?? program, inherits, targetEvents, target !== null);
    return false;
  }

  private *unconfinedMode(program: string): Dialogue<string> {
    const { dialog } = this;
    const certain = yield* dialog.yesNo(`Launching processes in an unconfined state is a very\ndangerous operation and can cause serious security holes.\n\nAre you absolutely certain you wish to remove all\nAppArmor protection when executing ${program} ?`, 'n');
    if (!certain) return '';
    const sanitises = yield* dialog.yesNo('Should AppArmor sanitise the environment when\nrunning this program unconfined?\n\nNot sanitising the environment when unconfining\na program opens up significant security holes\nand should be avoided if at all possible.', 'y');
    return sanitises ? 'Ux' : 'ux';
  }

  private *followTransition(chosen: PromptCommand, profile: string, target: string, inherits: boolean, events: ProfileEvents | undefined, named: boolean): Dialogue<void> {
    const { dialog, profiles } = this;
    const follow = (name: string): void => { if (events !== undefined) events.finalName = name; };
    if (chosen === 'CMD_ix') return follow(profile);
    if (chosen === 'CMD_ux') return;
    const wantsProfile = function* wantsProfile(): Dialogue<boolean> {
      return !inherits || (yield* dialog.yesNo(`A profile for ${target} does not exist.\nDo you want to create one?`, 'n'));
    };
    if (chosen === 'CMD_px' || chosen === 'CMD_pix') {
      follow(target);
      if (this.host.exists(target.startsWith('/') ? profiles.fileAttachedTo(target) : profiles.fileNamed(target))) return;
      if (yield* wantsProfile()) {
        this.modeAfterwards.set(target, 'enforce');
        yield* this.autodep(target, named);
        this.reload(target);
      } else follow(profile);
      return;
    }
    const family = profiles.active.get(profile) as ProfileFamily;
    if (family.has(target)) return;
    if (!(yield* wantsProfile())) return follow(profile);
    const child = this.newProfile(target).get(target) as ProfileStorage;
    child.isChildProfile = true;
    family.set(target, child);
    follow(`${profile}//${target}`);
  }

  private usesLoaderVariables(program: string): boolean {
    const text = this.host.files.read(program);
    return text !== null && text.length <= LARGEST_SEARCHED_PROGRAM && /LD_PRELOAD|LD_LIBRARY_PATH/.test(text);
  }

  private interpreterOf(program: string): { readonly path: string | null; readonly abstraction: string | null } {
    const none = { path: null, abstraction: null };
    if (!this.host.exists(program)) {
      this.dialog.important(`Execute target ${program} does not exist!`);
      return none;
    }
    const text = this.host.files.read(program);
    if (text === null) {
      this.dialog.important(`Execute target ${program} is not a file!`);
      return none;
    }
    const [first] = text.split('\n');
    if (!first.startsWith('#!')) return none;
    const [interpreter] = first.slice(2).trim().split(/\s+/);
    const path = this.host.realPath(interpreter) ?? interpreter;
    return { path, abstraction: SHELL_ABSTRACTIONS.find(([pattern]) => pattern.test(path.replace(/^(\/usr)?\/bin\//, '')))?.[1] ?? null };
  }

  private allowInterpreter(storage: ProfileStorage, program: string): void {
    const { path, abstraction } = this.interpreterOf(program);
    if (path === null) return;
    const addMissing = (rule: ToolRule): void => { if (!this.profiles.knowsRule(storage, 'file', rule)) storage.rules.file.add(rule); };
    addMissing(new FileToolRule({ path: Glob.path(program), permissions: new Set(['r']) }));
    addMissing(new FileToolRule({ path: Glob.path(path), permissions: new Set(), exec: 'ix' }));
    const include = abstraction === null ? null : new IncludeToolRule('inc_ie', abstraction, false, true);
    if (include !== null && !storage.rules.inc_ie.covers(include)) storage.rules.inc_ie.add(include);
    this.allowLibraries(storage, path);
  }

  private allowLibraries(storage: ProfileStorage, program: string): void {
    for (const library of this.host.librariesOf(program)) {
      const loads = (path: string): FileToolRule => new FileToolRule({ path: Glob.path(path), permissions: new Set(['m', 'r']) });
      if (!this.profiles.knowsRule(storage, 'file', loads(library))) storage.rules.file.add(loads(this.commonGlobs(library)[0] ?? library));
    }
  }

  newProfile(program: string): ProfileFamily {
    const storage = new ProfileStorage(program);
    storage.flags = ['complain'];
    const include = (name: string): void => {
      if (this.profiles.includeNamed(name) !== null) storage.rules.inc_ie.add(new IncludeToolRule('inc_ie', name, false, true));
      else this.dialog.important(`WARNING: Can't find ${name}, therefore not adding it to the new profile.`);
    };
    include('abstractions/base');
    if (this.host.files.read(program) !== null) {
      const { path, abstraction } = this.interpreterOf(program);
      const own = new FileToolRule({ path: Glob.path(program), permissions: new Set<FilePermission>(path === null ? ['m', 'r'] : ['r']) });
      storage.rules.file.add(own);
      if (path !== null) {
        storage.rules.file.add(new FileToolRule({ path: Glob.path(path), permissions: new Set(), exec: 'ix' }));
        if (abstraction !== null) include(abstraction);
      }
      this.allowLibraries(storage, path ?? program);
    }
    const family: ProfileFamily = new Map([[program, storage]]);
    for (const hat of this.profiles.hatsRequiredBy(program)) {
      const required = new ProfileStorage(hat);
      required.flags = ['complain'];
      family.set(hat, required);
    }
    return family;
  }

  *autodep(asked: string, named = false): Dialogue<void> {
    const { profiles, host } = this;
    const program = named ? asked : host.realPath(asked) ?? asked;
    if (!named && !host.exists(program)) return;
    if (!this.inactiveRead) {
      this.inactiveRead = true;
      const extras = this.firstOf('inactive_profiledir', (path) => host.files.isDirectory(path)) ?? EXTRA_PROFILES;
      if (host.files.isDirectory(extras)) profiles.readInactive(extras);
    }
    const family = (yield* this.inactiveProfileFor(program)) ?? this.newProfile(program);
    const file = profiles.fileNamed(program);
    const storage = family.get(program) as ProfileStorage;
    storage.filename = file;
    profiles.attach(program, family);
    profiles.register(file, program, storage.attachment ?? (program.startsWith('/') ? program : null));
    const preamble = profiles.preambleOf(file);
    if (host.files.read(`${this.directory}/abi/3.0`) !== null) preamble.abi.add(new IncludeToolRule('abi', 'abi/3.0', false, true));
    if (host.files.read(`${this.directory}/tunables/global`) !== null) preamble.includes.add(new IncludeToolRule('inc_ie', 'tunables/global', false, true));
    this.writeAloud(program);
  }

  private *inactiveProfileFor(name: string): Dialogue<ProfileFamily | null> {
    const family = this.profiles.inactive.get(name);
    if (family === undefined) return null;
    const storage = family.get(name) as ProfileStorage;
    const original = storage.filename;
    storage.flags = ['complain'];
    const title = `Inactive local profile for ${name}`;
    for (;;) {
      const { command } = yield* this.dialog.prompt({
        headers: [['Profile', name]], functions: ['CMD_VIEW_PROFILE', 'CMD_USE_PROFILE', 'CMD_CREATE_PROFILE', 'CMD_ABORT'], fallback: 'CMD_VIEW_PROFILE', options: [title],
      });
      if (command === 'CMD_VIEW_PROFILE') yield* this.dialog.show(title, original, this.host.files.read(original) ?? '');
      if (command === 'CMD_USE_PROFILE') return family;
      if (command === 'CMD_CREATE_PROFILE') return null;
    }
  }

  private *askHats(logged: LoggedEvents): Dialogue<boolean> {
    for (const [mode, events] of Object.entries(logged)) {
      for (const [profile, noted] of events) {
        if (noted.finalName.includes('//') && noted.hats.size > 0) {
          this.dialog.important(`Ignoring change_hat event for ${profile}, nested profiles are not supported yet.`);
          continue;
        }
        const family = this.profiles.active.get(profile);
        for (const full of family === undefined ? [] : noted.hats) {
          if (yield* this.askHat(profile, family as ProfileFamily, full.split('//').pop() as string, mode === 'PERMITTING')) return true;
        }
      }
    }
    return false;
  }

  private *askHat(profile: string, family: ProfileFamily, hat: string, learning: boolean): Dialogue<boolean> {
    if (family.has(hat)) return false;
    const fallbackHat = this.configuration.entries('defaulthat').find(([pattern]) => new RegExp(pattern).test(profile))?.[1] ?? null;
    const context = `${profile} -> ^${hat}`;
    let chosen = this.chosenHats.get(context) ?? null;
    if (chosen === null) {
      const functions: PromptCommand[] = ['CMD_ADDHAT', ...(fallbackHat === null ? [] : ['CMD_USEDEFAULT' as const]), 'CMD_DENY', 'CMD_ABORT', 'CMD_FINISHED'];
      const headers: Heading[] = [['Profile', profile], ...(fallbackHat === null ? [] : [['Default Hat', fallbackHat] as const]), ['Requested Hat', hat]];
      chosen = (yield* this.dialog.prompt({ headers, functions, fallback: learning ? 'CMD_ADDHAT' : 'CMD_DENY' })).command;
      if (chosen === 'CMD_FINISHED') {
        yield* this.save();
        return true;
      }
      this.chosenHats.set(context, chosen);
    }
    const added = chosen === 'CMD_ADDHAT' ? hat : chosen === 'CMD_USEDEFAULT' ? fallbackHat as string : null;
    if (added !== null && !family.has(added)) {
      const storage = new ProfileStorage(added);
      storage.flags = [...(family.get(profile)?.flags ?? [])];
      family.set(added, storage);
      this.changed.add(profile);
    }
    return false;
  }

  private collapsed(logged: LoggedEvents): LearntRules {
    const learnt: LearntRules = new Map();
    for (const [mode, events] of Object.entries(logged) as [LogMode, ReadonlyMap<string, ProfileEvents>][]) {
      for (const { finalName, ...noted } of events.values()) {
        if (finalName === '' || finalName.includes('//null-')) continue;
        const [profile, hat = profile] = finalName.split('//');
        const existing = this.profiles.active.get(profile)?.get(hat);
        const byProfile = learnt.get(mode) ?? new Map<string, Map<string, ProfileStorage>>();
        learnt.set(mode, byProfile);
        const hats = byProfile.get(profile) ?? new Map<string, ProfileStorage>();
        byProfile.set(profile, hats);
        const storage = hats.get(hat) ?? new ProfileStorage(hat);
        hats.set(hat, storage);
        for (const rule of this.rulesFrom(noted)) {
          const type = rule.type as RuleType;
          if (existing === undefined || !this.profiles.knowsRule(existing, type, rule)) storage.rules[type].add(rule);
        }
      }
    }
    return learnt;
  }

  private rulesFrom(noted: Omit<ProfileEvents, 'finalName'>): ToolRule[] {
    const always = new Set(['send', 'receive']);
    return [
      ...[...noted.files.values()].map(({ path, owner, permissions }) => new FileToolRule({
        path: Glob.fromLog(path), owner, permissions: new Set([...permissions].filter((permission) => permission !== 'a' || !permissions.has('w')) as FilePermission[]),
      })),
      ...[...noted.capabilities].map((name) => new CapabilityToolRule(new Set([name]))),
      ...[...noted.profileChanges].map((target) => new ChangeProfileToolRule(null, null, target)),
      ...[...noted.busMessages.values()].map(({ access, bus, path, name, interface: member, member: method, peer }) => new VerbatimToolRule('dbus', always.has(access)
        ? `dbus ${access} bus=${bus} path=${path} interface=${member} member=${method} peer=(label=${peer})`
        : access === 'bind' ? `dbus bind bus=${bus} name=${name}` : `dbus ${access} bus=${bus}`)),
      ...[...noted.sockets.values()].map(({ family, type }) => new NetworkToolRule(family, type)),
      ...[...noted.traces.values()].map(({ access, peer }) => new PtraceToolRule(new Set([access]), Glob.fromLog(peer))),
      ...[...noted.signals.values()].map(({ access, signal, peer }) => new SignalToolRule(new Set([access]), new Set([signal]), Glob.fromLog(peer))),
    ];
  }

  private *askRules(learnt: LearntRules): Dialogue<void> {
    for (const mode of ['PERMITTING', 'REJECTING'] as const) {
      const byProfile = learnt.get(mode);
      if (byProfile === undefined) continue;
      this.dialog.info(MODE_TITLES[mode]);
      for (const profile of sorted(byProfile.keys())) {
        const hats = byProfile.get(profile) as Map<string, ProfileStorage>;
        for (const hat of [...(hats.has(profile) ? [profile] : []), ...sorted(hats.keys()).filter((name) => name !== profile)]) {
          const storage = this.profiles.active.get(profile)?.get(hat);
          if (storage === undefined) continue;
          for (const type of RULE_TYPES) {
            for (const rule of (hats.get(hat) as ProfileStorage).rules[type].rules) {
              if (this.profiles.knowsRule(storage, type, rule)) continue;
              if (yield* this.askRule(storage, profile, combinedName(profile, hat), type, rule)) return;
            }
          }
        }
      }
    }
  }

  private buttonsFor(rule: ToolRule): PromptCommand[] {
    const path = rule instanceof FileToolRule && rule.path !== null;
    return [
      'CMD_ALLOW', 'CMD_DENY', 'CMD_IGNORE_ENTRY', ...(path ? ['CMD_GLOB', 'CMD_GLOBEXT', 'CMD_NEW'] as const : []), rule.audit ? 'CMD_AUDIT_OFF' : 'CMD_AUDIT_NEW',
      ...(rule instanceof FileToolRule && rule.mayBeOwned ? [rule.owner ? 'CMD_USER_OFF' as const : 'CMD_USER_ON' as const] : []), 'CMD_ABORT', 'CMD_FINISHED',
    ];
  }

  private *askRule(storage: ProfileStorage, profile: string, shownName: string, type: RuleType, rule: ToolRule): Dialogue<boolean> {
    const { dialog } = this;
    const includes = this.profiles.includesCovering(storage, type, rule).map((name) => `include <${name}>`);
    let options = [...includes, ...(rule instanceof FileToolRule ? this.proposedFileRules(storage, rule) : [rule.clean()])];
    let selected = 0;
    const offer = (option: string): void => {
      if (!options.includes(option)) options = [...options, option];
      selected = options.indexOf(option);
    };
    const rewritten = (change: (rule: ToolRule) => void): void => {
      options = options.map((option) => {
        if (includeRuleOf(option) !== null) return option;
        const written = ruleOf(option);
        change(written);
        return written.clean();
      });
    };
    for (;;) {
      const headers: readonly Heading[] = [['Profile', shownName], ...rule.headings(), ...this.severityOf(rule, profile)];
      const answer = yield* dialog.prompt({ headers, options, selected, functions: this.buttonsFor(rule), fallback: 'CMD_DENY' });
      const selection = options[answer.selected];
      const include = includeRuleOf(selection);
      switch (answer.command) {
        case 'CMD_IGNORE_ENTRY': return false;
        case 'CMD_FINISHED': return true;
        case 'CMD_AUDIT_NEW': case 'CMD_AUDIT_OFF':
          rule.audit = answer.command === 'CMD_AUDIT_NEW';
          rewritten((written) => { written.audit = rule.audit; });
          break;
        case 'CMD_USER_ON': case 'CMD_USER_OFF':
          (rule as FileToolRule).owner = answer.command === 'CMD_USER_ON';
          rewritten((written) => { (written as FileToolRule).owner = (rule as FileToolRule).owner; });
          break;
        case 'CMD_ALLOW': case 'CMD_DENY': {
          if (include !== null && answer.command === 'CMD_DENY') {
            dialog.important("Denying via an include file isn't supported by the AppArmor tools");
            break;
          }
          this.changed.add(profile);
          let deleted: number;
          if (include !== null) {
            deleted = this.profiles.removeCoveredBy(storage, include.path);
            storage.rules.inc_ie.add(include);
            dialog.info(`Adding ${selection} to profile.`);
          } else {
            const added = ruleOf(selection);
            if (answer.command === 'CMD_DENY') added.deny = true;
            deleted = storage.rules[type].addReplacing(added);
            dialog.info(`Adding ${added.clean()} to profile.`);
          }
          if (deleted > 0) dialog.info(`Deleted ${deleted} previous matching profile entries.`);
          return false;
        }
        case 'CMD_GLOB': case 'CMD_GLOBEXT': {
          if (include !== null) break;
          const globbed = ruleOf(selection) as FileToolRule;
          globbed.path = (answer.command === 'CMD_GLOB' ? globbed.path?.globbed() : globbed.path?.globbedKeepingExtension()) ?? null;
          offer(globbed.clean());
          break;
        }
        case 'CMD_NEW': {
          if (include !== null) break;
          const option = yield* this.editedPath(rule as FileToolRule, ruleOf(selection) as FileToolRule);
          if (option !== null) offer(option);
          break;
        }
        default: break;
      }
    }
  }

  private *editedPath(logged: FileToolRule, edited: FileToolRule): Dialogue<string | null> {
    const before = edited.path?.text ?? '';
    const typed = yield* this.dialog.string('Enter new path: ', before);
    if (typed === '') return null;
    if (!/^(?:\/|@\{)/.test(typed)) {
      this.dialog.important('The path you entered is invalid (not starting with / or a variable)!');
      return null;
    }
    const path = Glob.path(typed);
    if (logged.path !== null && !path.matches(logged.path)
      && !(yield* this.dialog.yesNo(`The specified path does not match this log entry:\n\n  Log Entry: ${before}\n  Entered Path:  ${typed}\nDo you really want to use this path?`, 'n'))) return null;
    edited.path = path;
    this.userGlobs.set(typed, path);
    return edited.clean();
  }

  private commonGlobs(path: string): string[] {
    const library = path.replace(/[\d.]+\.so$/, '*.so').replace(/\.so\.[\d.]+$/, '.so.*');
    const globs = this.configuration.entries('globs').map(([pattern, replacement]) => path.replace(new RegExp(pattern), replacement.replace(/\$/g, '$$$$')));
    return sorted(new Set([library, ...globs].filter((glob) => glob !== path)));
  }

  private proposedFileRules(storage: ProfileStorage, rule: FileToolRule): string[] {
    const path = rule.path as Glob;
    const present = this.profiles.permissionsFor(storage, path);
    const merged = rule.copied();
    merged.permissions = new Set([...rule.permissions ?? [], ...present.all]);
    const paths = new Set([...present.paths, ...this.commonGlobs(path.text), ...[...this.userGlobs].filter(([, glob]) => glob.matches(path)).map(([text]) => text)]);
    paths.delete(path.text);
    const options = [...sorted(paths), path.text].map((candidate) => {
      merged.path = Glob.path(candidate);
      return merged.clean();
    });
    rule.before = present;
    rule.permissions = merged.permissions;
    return options;
  }

  *save(): Dialogue<void> {
    const { profiles, dialog, changed } = this;
    let selected = 0;
    while (changed.size > 0) {
      const options = sorted(changed);
      const answer = yield* dialog.prompt({
        title: 'Changed Local Profiles', explanation: 'The following local profiles were changed. Would you like to save them?', options, selected, fallback: 'CMD_VIEW_CHANGES',
        functions: ['CMD_SAVE_CHANGES', 'CMD_SAVE_SELECTED', 'CMD_VIEW_CHANGES', 'CMD_VIEW_CHANGES_CLEAN', 'CMD_ABORT'],
      });
      ({ selected } = answer);
      const name = options[selected];
      if (answer.command === 'CMD_SAVE_CHANGES') {
        for (const profile of options) this.saveOne(profile);
        return;
      }
      if (answer.command === 'CMD_SAVE_SELECTED') {
        this.saveOne(name);
        selected = 0;
      } else if (answer.command === 'CMD_VIEW_CHANGES') yield* this.showChanges(name, profiles.fileNamed(name));
      else if (answer.command === 'CMD_VIEW_CHANGES_CLEAN') {
        const text = (from: ReadonlyMap<string, ProfileFamily>): string => profiles.serialized(name, from.get(name) as ProfileFamily, profiles.fileNamed(name));
        yield* dialog.show('View Changes', '/tmp/tmpchanges', this.host.diff({ name: '/tmp/tmpoldprofile', text: text(profiles.original) }, { name: '/tmp/tmpnewprofile', text: text(profiles.active) }));
      }
    }
  }

  *showChanges(name: string, file: string): Dialogue<void> {
    const before = this.host.files.read(file);
    if (before === null) throw new ProfileToolError(`Can't find existing profile ${file} to compare changes.`);
    yield* this.dialog.show('View Changes with comments', '/tmp/tmpchanges', this.host.diff({ name: file, text: before }, { name: '/tmp/tmpnewprofile', text: this.textOf(name, file) }));
  }

  private textOf(name: string, file: string): string {
    return `# Last Modified: ${this.host.dateText()}\n${this.profiles.serialized(name, this.profiles.active.get(name) as ProfileFamily, file)}`;
  }

  private saveOne(name: string): void {
    this.writeAloud(name);
    this.reload(name);
  }

  removeDuplicates(name: string, file: string): number {
    let deleted = this.profiles.removePreambleDuplicates(file);
    for (const storage of (this.profiles.active.get(name) ?? new Map<string, ProfileStorage>()).values()) {
      for (const include of this.profiles.directIncludes(storage)) deleted += this.profiles.removeCoveredBy(storage, include);
      for (const type of RULE_TYPES) deleted += storage.rules[type].removeDuplicates(null);
    }
    return deleted;
  }

  writeAloud(name: string, file = this.profiles.fileNamed(name), shown = name): void {
    this.dialog.info(`Writing updated profile for ${shown}.`);
    this.host.write(file, this.textOf(name, file));
    this.changed.delete(name);
    this.profiles.remember(name);
  }

  reload(name: string): void { this.host.parser([`-I${this.directory}`, '-r', this.profiles.fileNamed(name)]); }

  reloadFile(file: string): void {
    const loaded = this.host.parser([`-I${this.directory}`, '--base', this.directory, '-r', file]);
    if (loaded.exitCode !== 0) throw new ProfileToolError(loaded.combined);
  }

  flagsIn(file: string, program: string): readonly string[] {
    const header = (this.host.files.read(file) ?? '').split('\n').map(profileHeaderOf).find((found) => found !== null
      && (found.name === program || Glob.written(found.attachment ?? found.name).matchesText(program)));
    if (header === undefined || header === null) throw new ProfileToolError(`${file} contains no profile`);
    return header.flags;
  }

  setMode(program: string, mode: 'enforce' | 'complain'): void {
    const file = this.profiles.fileAttachedTo(program);
    const text = this.host.files.read(file);
    if (text === null) throw new ProfileToolError(`Can't find ${program}`);
    this.dialog.info(`Setting ${program} to ${mode} mode.`);
    for (const subdirectory of mode === 'enforce' ? ['force-complain', 'disable'] : ['disable']) this.host.unlink(`${this.directory}/${subdirectory}${file.slice(this.directory.length)}`);
    this.edit(file, text, program, PROFILE_MODE_CHANGES[mode]);
  }

  private edit(file: string, text: string, program: string, change: FlagChange): void {
    const edited = withProfileFlags(text, program, change);
    for (const name of edited.shared) this.dialog.info(`Warning: profile ${name} represents multiple programs`);
    if (edited.text !== text) this.host.write(file, edited.text);
  }
}
