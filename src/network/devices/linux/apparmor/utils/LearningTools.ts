import { getoptDiagnostic, shortOptions, type LongOption } from '../../commands/Getopt';
import { ProfileLearner, type ProfileLearnerHost } from './ProfileLearner';
import { PromptDialog, RunningDialog, ToolExit, type Dialogue } from './PromptDialog';
import { ProfileToolError } from './ToolRules';

export type LearningTool = 'logprof' | 'genprof' | 'autodep' | 'cleanprof' | 'unconfined';

export interface LearningToolHost extends ProfileLearnerHost {
  readonly appArmorMounted: boolean;
  readonly rateLimit: { get(): string; set(value: string): void };
  logWarning(text: string): void;
  newMark(): string;
  listeners(program: 'ss' | 'netstat'): string;
  processes(): readonly number[];
  executableOf(pid: number): string | null;
  labelOf(pid: number): string | null;
  argumentsOf(pid: number): readonly string[];
}

interface ToolOption extends LongOption {
  readonly value?: string;
  readonly help: string;
}

interface ToolGrammar {
  readonly description: string;
  readonly options: readonly ToolOption[];
  readonly positional: { readonly name: string; readonly help: string; readonly many: boolean } | null;
  readonly usage: string;
}

interface Arguments {
  readonly flags: ReadonlyMap<string, string>;
  readonly programs: readonly string[];
}

const HELP: ToolOption = { name: 'help', letter: 'h', takesArgument: false, help: 'show this help message and exit' };
const DIRECTORY: ToolOption = { name: 'dir', letter: 'd', takesArgument: true, value: 'DIR', help: 'path to profiles' };
const LOG_FILE: ToolOption = { name: 'file', letter: 'f', takesArgument: true, value: 'FILE', help: 'path to logfile' };
const JSON_MODE: ToolOption = { name: 'json', letter: 'j', takesArgument: false, help: 'Input and Output in JSON' };
const NO_RELOAD: ToolOption = { name: 'no-reload', letter: 'N', takesArgument: false, help: 'Do not reload the profile after modifying it' };

const GRAMMARS: Readonly<Record<LearningTool, ToolGrammar>> = {
  logprof: {
    description: 'Process log entries to generate profiles', positional: null, usage: 'usage: aa-logprof [-h] [-d DIR] [-f FILE] [-m MARK] [-j]\n',
    options: [HELP, DIRECTORY, LOG_FILE, { name: 'mark', letter: 'm', takesArgument: true, value: 'MARK', help: 'mark in the log to start processing after' }, JSON_MODE],
  },
  genprof: {
    description: 'Generate profile for the given program', positional: { name: 'program', help: 'name of program to profile', many: false },
    usage: 'usage: aa-genprof [-h] [-d DIR] [-f FILE] [-j] program\n', options: [HELP, DIRECTORY, LOG_FILE, JSON_MODE],
  },
  autodep: {
    description: 'Generate a basic AppArmor profile by guessing requirements', positional: { name: 'program', help: 'name of program', many: true },
    usage: 'usage: aa-autodep [-h] [--force] [-d DIR] [--no-reload] program [program ...]\n',
    options: [HELP, { name: 'force', letter: 'F', takesArgument: false, help: 'overwrite existing profile' }, DIRECTORY, NO_RELOAD],
  },
  cleanprof: {
    description: 'Cleanup the profiles for the given programs', positional: { name: 'program', help: 'name of program', many: true },
    usage: 'usage: aa-cleanprof [-h] [-d DIR] [-s] [--no-reload] program [program ...]\n',
    options: [HELP, DIRECTORY, { name: 'silent', letter: 's', takesArgument: false, help: 'Silently overwrite with a clean profile' }, NO_RELOAD],
  },
  unconfined: {
    description: 'Lists unconfined processes having tcp or udp ports', positional: null, usage: 'usage: aa-unconfined [-h] [--paranoid] [--with-ss | --with-netstat]\n',
    options: [
      HELP, { name: 'paranoid', letter: 'P', takesArgument: false, help: 'scan all processes from /proc' },
      { name: 'with-ss', letter: 'S', takesArgument: false, help: 'use ss(8) to find listening processes (default)' },
      { name: 'with-netstat', letter: 'T', takesArgument: false, help: 'use netstat(8) to find listening processes' },
    ],
  },
};

const HELP_COLUMN = 24;
const HELP_WIDTH = 78;
const USAGE_ERROR = 2;
const ONLY_LONG = /[A-Z]/;
const GENPROF_WIKI = 'https://gitlab.com/apparmor/apparmor/wikis/Profiles';
const INTERPRETER = /^(?:\/usr)?\/bin\/(?:python|perl|bash|dash|sh)$/;

function helpEntry(left: string, text: string): string {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line !== '' && line.length + 1 + word.length > HELP_WIDTH - HELP_COLUMN) {
      lines.push(line);
      line = word;
    } else line = line === '' ? word : `${line} ${word}`;
  }
  lines.push(line);
  const margin = ' '.repeat(HELP_COLUMN);
  const head = `  ${left}`;
  return head.length > HELP_COLUMN - 2 ? [head, ...lines.map((part) => margin + part)].join('\n') : [head.padEnd(HELP_COLUMN) + lines[0], ...lines.slice(1).map((part) => margin + part)].join('\n');
}

function helpText({ usage, description, positional, options }: ToolGrammar): string {
  const spelled = ({ name, letter, value }: ToolOption): string => {
    const argument = value === undefined ? '' : ` ${value}`;
    return `${ONLY_LONG.test(letter) ? '' : `-${letter}${argument}, `}--${name}${argument}`;
  };
  const entries = options.map((option) => ({ left: spelled(option), help: option.help }));
  const listed = (items: readonly { readonly left: string; readonly help: string }[]): string => items.map(({ left, help }) => helpEntry(left, help)).join('\n');
  return `${usage}\n${description}\n${positional === null ? '' : `\npositional arguments:\n${listed([{ left: positional.name, help: positional.help }])}\n`}\noptions:\n${listed(entries)}\n`;
}

class UsageError extends Error {}

function argumentsOf(tool: LearningTool, args: readonly string[]): Arguments {
  const { options, positional } = GRAMMARS[tool];
  const flags = new Map<string, string>();
  const programs: string[] = [];
  const short = options.filter(({ letter }) => !ONLY_LONG.test(letter)).map(({ letter, takesArgument }) => letter + (takesArgument ? ':' : '')).join('');
  for (const item of shortOptions(args, short, options)) {
    if (item.kind === 'operand') programs.push(item.value);
    else if (item.kind === 'option') flags.set(item.letter, item.argument ?? '');
    else throw new UsageError(getoptDiagnostic(`aa-${tool}`, item).replace(/^[^:]*: /, ''));
  }
  if (flags.has('h')) return { flags, programs };
  if (positional === null ? programs.length > 0 : !positional.many && programs.length > 1) throw new UsageError(`unrecognized arguments: ${programs.slice(positional === null ? 0 : 1).join(' ')}`);
  if (positional !== null && programs.length === 0) throw new UsageError(`the following arguments are required: ${positional.name}`);
  if (flags.has('S') && flags.has('T')) throw new UsageError('argument --with-netstat: not allowed with argument --with-ss');
  return { flags, programs };
}

class Session {
  constructor(private readonly host: LearningToolHost, private readonly dialog: PromptDialog, private readonly given: Arguments) {}

  private requireAppArmor(): void {
    if (!this.host.appArmorMounted) throw new ProfileToolError('It seems AppArmor was not started. Please enable AppArmor and try again.');
  }

  private learner(): ProfileLearner {
    if (this.given.flags.has('j')) this.dialog.speakJson();
    return new ProfileLearner(this.host, this.dialog, this.given.flags.get('d') ?? null);
  }

  private learnerForLog(): ProfileLearner {
    const learner = this.learner();
    learner.useLog(this.given.flags.get('f') ?? null);
    this.requireAppArmor();
    return learner;
  }

  *logprof(): Dialogue<void> {
    const learner = this.learnerForLog();
    learner.profiles.loadAllIncludes();
    learner.readActive(true);
    yield* learner.learn(this.given.flags.get('m') ?? '');
  }

  private found(asked: string): string | null {
    const { host } = this;
    const local = asked.startsWith('/') ? asked : `${host.workingDirectory === '/' ? '' : host.workingDirectory}/${asked}`;
    if (host.exists(local)) return host.realPath(local) ?? local;
    const located = asked.includes('/') ? null : host.which(asked);
    return located === null ? null : host.realPath(located) ?? located;
  }

  *genprof(): Dialogue<void> {
    const { host, dialog } = this;
    const learner = this.learnerForLog();
    const [asked] = this.given.programs;
    const program = this.found(asked);
    if (program === null) {
      throw new ProfileToolError(asked.includes('/') ? `${asked} does not exists, please double-check the path.`
        : `Can't find ${asked} in the system path list. If the name of the application\nis correct, please run 'which ${asked}' as a user with correct PATH\nenvironment set up in order to find the fully-qualified path and\nuse the full path as parameter.`);
    }
    learner.checkQualifiers(program);
    learner.profiles.loadAllIncludes();
    learner.readActive(true);
    const file = learner.profiles.fileAttachedTo(program);
    if (host.exists(file)) learner.modeAfterwards.set(program, learner.flagsIn(file, program).join(', '));
    else {
      yield* learner.autodep(program);
      learner.modeAfterwards.set(program, 'enforce');
    }
    if (learner.modeAfterwards.get(program) === 'enforce') {
      learner.setMode(program, 'complain');
      learner.reload(program);
    }
    const limit = host.rateLimit.get();
    host.rateLimit.set('0');
    try {
      dialog.info(`\nBefore you begin, you may wish to check if a\nprofile already exists for the application you\nwish to confine. See the following wiki page for\nmore information:${GENPROF_WIKI_LINE}`);
      const audited = host.exists('/var/log/audit/audit.log');
      for (;;) {
        const mark = audited ? /msg=audit\((\d+\.\d+:\d+)/.exec(learner.logText().trimEnd().split('\n').pop() ?? '')?.[1] ?? '' : host.newMark();
        if (!audited) host.logWarning(`GenProf: ${mark}`);
        const { command } = yield* dialog.prompt({
          headers: [['Profiling', program]], functions: ['CMD_SCAN', 'CMD_FINISHED'], fallback: 'CMD_SCAN',
          explanation: 'Please start the application to be profiled in\nanother window and exercise its functionality now.\n\nOnce completed, select the "Scan" option below in \norder to scan the system logs for AppArmor events. \n\nFor each AppArmor event, you will be given the \nopportunity to choose whether the access should be \nallowed or denied.',
        });
        if (command !== 'CMD_SCAN') break;
        yield* learner.learn(mark);
      }
      for (const name of [...learner.modeAfterwards.keys()].sort()) {
        if (learner.modeAfterwards.get(name) !== 'enforce') continue;
        learner.setMode(name, 'enforce');
        learner.reload(name);
      }
      dialog.info('\nReloaded AppArmor profiles in enforce mode.');
      dialog.info(`\nPlease consider contributing your new profile!\nSee the following wiki page for more information:${GENPROF_WIKI_LINE}\n`);
      dialog.info(`Finished generating profile for ${program}.`);
    } finally {
      host.rateLimit.set(limit);
    }
  }

  private *chosen(learner: ProfileLearner): Generator<{ readonly program: string | null; readonly profile: string }, void, unknown> {
    const { host, dialog } = this;
    for (const asked of this.given.programs) {
      const program = asked.startsWith('/') ? host.realPath(asked) ?? asked : this.found(asked);
      if (program !== null) {
        yield program.startsWith(`${learner.directory}/`) ? { program: null, profile: program } : { program, profile: learner.profiles.fileAttachedTo(program) };
      } else if (host.exists(`${learner.directory}/${asked}`)) yield { program: null, profile: `${learner.directory}/${asked}` };
      else if (asked.includes('/')) dialog.info(`${asked} does not exist, please double-check the path.`);
      else dialog.info(`Can't find ${asked} in the system path list. If the name of the application\nis correct, please run 'which ${asked}' as a user with correct PATH\nenvironment set up in order to find the fully-qualified path and\nuse the full path as parameter.`);
    }
  }

  private writingLearner(): ProfileLearner {
    const learner = this.learner();
    if (!this.host.mayWritePolicy) {
      this.dialog.plain('Cannot write to profile directory.\nPlease run as a user with appropriate permissions.\n');
      throw new ProfileToolError(`Cannot write to profile directory: ${learner.directory}`);
    }
    return learner;
  }

  *autodep(): Dialogue<void> {
    const learner = this.writingLearner();
    learner.readActive(false);
    learner.profiles.loadAllIncludes();
    for (const { program, profile } of this.chosen(learner)) {
      if (program === null) {
        this.dialog.info(`Please pass an application to generate a profile for, not a profile itself - skipping ${profile}.`);
        continue;
      }
      learner.checkQualifiers(program);
      if (this.host.exists(profile) && !this.given.flags.has('F')) {
        this.dialog.info(`Profile for ${program} already exists - skipping.`);
        continue;
      }
      yield* learner.autodep(program);
      if (this.host.appArmorMounted) learner.reload(program);
    }
  }

  *cleanprof(): Dialogue<void> {
    const { dialog, given } = this;
    const learner = this.writingLearner();
    learner.readActive(false);
    for (const { program: named, profile } of this.chosen(learner)) {
      const program = named ?? profile;
      const file = learner.profiles.attachedFile(program);
      const name = file === null ? undefined : learner.profiles.namesIn(file).find((candidate) => learner.profiles.attachesTo(candidate, program));
      if (file === null || name === undefined) {
        dialog.info(`${program} does not exist, please double-check the path.`);
        throw new ToolExit(1);
      }
      dialog.info(`\nDeleted ${learner.removeDuplicates(name, file)} rules.`);
      let saves = given.flags.has('s');
      while (!saves) {
        const { command } = yield* dialog.prompt({
          title: 'Changed Local Profiles', explanation: `The local profile for ${program} in file ${file} was changed. Would you like to save it?`,
          functions: ['CMD_SAVE_CHANGES', 'CMD_VIEW_CHANGES', 'CMD_ABORT'], fallback: 'CMD_VIEW_CHANGES',
        });
        saves = command === 'CMD_SAVE_CHANGES';
        if (command === 'CMD_VIEW_CHANGES') yield* learner.showChanges(name, file);
      }
      learner.writeAloud(name, file, program);
      if (!given.flags.has('N')) learner.reloadFile(file);
    }
  }

  private listeningPids(): number[] {
    const { host, given } = this;
    if (given.flags.has('P')) return [...host.processes()];
    const pids = new Set<number>();
    if (given.flags.has('T') || !(host.exists('/bin/ss') || host.exists('/usr/bin/ss'))) {
      const row = /^(?:tcp|udp|raw)6?\s+\d+\s+\d+\s+\S+:\d+\s+\S+:(?:\*|\d+)\s+(?:LISTEN|\d+|\s+)\s+(\d+)\/\S+/;
      for (const line of host.listeners('netstat').split('\n')) {
        const pid = row.exec(line)?.[1];
        if (pid !== undefined) pids.add(Number(pid));
      }
      return [...pids];
    }
    for (const line of host.listeners('ss').split('\n')) {
      const users = /^(?:tcp|udp|raw|p_dgr)\s.+\s+users:(\(\(.*\)\))$/.exec(line.trim())?.[1] ?? '';
      for (const [, pid] of users.matchAll(/\("[^"]+",(?:pid=)?(\d+),[^)]+\)/g)) pids.add(Number(pid));
    }
    return [...pids];
  }

  *unconfined(): Dialogue<void> {
    const { host, dialog } = this;
    this.learner();
    this.requireAppArmor();
    for (const pid of this.listeningPids().sort((a, b) => a - b)) {
      const program = host.executableOf(pid);
      if (program === null) continue;
      const label = host.labelOf(pid);
      const words = host.argumentsOf(pid);
      const named = (words[0] ?? '').includes('/') && words[0] !== program ? ` (${words[0]})` : '';
      const shown = INTERPRETER.test(program) ? ` (${words.join(' ').trim()})` : named;
      const confined = label !== null && / \((?:complain|enforce|kill)\)$/.test(label);
      dialog.info(`${pid} ${program}${shown} ${confined ? `confined by '${label}'` : 'not confined'}`);
    }
  }
}

const GENPROF_WIKI_LINE = `\n${GENPROF_WIKI}`;

export function learningSession(host: LearningToolHost, tool: LearningTool, args: readonly string[]): RunningDialog {
  const dialog = new PromptDialog();
  const finishedWith = (stream: 'stdout' | 'stderr', text: string, status: number): RunningDialog => new RunningDialog(dialog, (function* finished(): Dialogue<void> {
    if (stream === 'stdout') dialog.plain(text);
    else dialog.complain(text);
    throw new ToolExit(status);
  })());
  try {
    const given = argumentsOf(tool, args);
    if (given.flags.has('h')) return finishedWith('stdout', helpText(GRAMMARS[tool]), 0);
    return new RunningDialog(dialog, new Session(host, dialog, given)[tool]());
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    return finishedWith('stderr', `${GRAMMARS[tool].usage}aa-${tool}: error: ${error.message}\n`, USAGE_ERROR);
  }
}
