import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { profileFileFor, withProfileFlags, type FlagChange } from './ProfileFlags';
import { POLICY_DIRECTORY, ignoredPolicyFile, type PolicyFilesystem } from './PolicyStore';

export type ProfileModeVerb = 'enforce' | 'complain' | 'disable' | 'audit';

export interface ProfileModeHost {
  readonly files: PolicyFilesystem;
  readonly mayWritePolicy: boolean;
  readonly workingDirectory: string;
  which(program: string): string | null;
  realPath(path: string): string | null;
  exists(path: string): boolean;
  write(path: string, text: string): void;
  link(path: string, target: string): void;
  unlink(path: string): void;
  parser(args: readonly string[]): ToolOutput;
}

const DESCRIPTIONS: Readonly<Record<ProfileModeVerb, string>> = {
  enforce: 'Switch the given program to enforce mode', complain: 'Switch the given program to complain mode', disable: 'Disable the profile for the given programs',
  audit: 'Switch the given programs to audit mode',
};
const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false }, { name: 'dir', letter: 'd', takesArgument: true }, { name: 'no-reload', letter: '', takesArgument: false },
  { name: 'remove', letter: 'r', takesArgument: false },
];
const MODES = ['enforce', 'complain', 'kill', 'unconfined', 'prompt'];
export const PROFILE_MODE_CHANGES: Readonly<Record<'enforce' | 'complain', FlagChange>> = {
  enforce: { added: null, removed: MODES.filter((mode) => mode !== 'enforce') }, complain: { added: 'complain', removed: MODES.filter((mode) => mode !== 'complain') },
};
const USAGE_ERROR = 2;

const usage = (verb: ProfileModeVerb): string => `usage: aa-${verb} [-h] [-d DIR]${verb === 'audit' ? ' [-r]' : ''} [--no-reload] program [program ...]\n`;
const help = (verb: ProfileModeVerb): string => `${usage(verb)}
${DESCRIPTIONS[verb]}

positional arguments:
  program            name of program

options:
  -h, --help         show this help message and exit
  -d DIR, --dir DIR  path to profiles
${verb === 'audit' ? '  -r, --remove       remove audit mode\n' : ''}  --no-reload        Do not ${verb === 'disable' ? 'unload' : 'reload'} the profile after modifying it
`;

interface Chosen {
  readonly program: string | null;
  readonly profile: string;
}

class ProfileModeTool {
  private readonly out = outputOf();
  private directory = POLICY_DIRECTORY;
  private reloads = true;
  private removes = false;
  private readonly programs: string[] = [];

  constructor(private readonly host: ProfileModeHost, private readonly verb: ProfileModeVerb) {}

  run(args: readonly string[]): ToolOutput {
    const { host, verb } = this;
    for (const item of shortOptions(args, verb === 'audit' ? 'hd:r' : 'hd:', LONG_OPTIONS)) {
      if (item.kind === 'operand') this.programs.push(item.value);
      else if (item.kind !== 'option') return this.end('stderr', `${usage(verb)}aa-${verb}: error: ${getoptDiagnostic(`aa-${verb}`, item).replace(/^[^:]*: /, '')}\n`, USAGE_ERROR);
      else if (item.letter === 'h') return this.end('stdout', help(verb), 0);
      else if (item.letter === 'd') this.directory = item.argument ?? POLICY_DIRECTORY;
      else if (item.letter === 'r') this.removes = true;
      else this.reloads = false;
    }
    if (this.programs.length === 0) return this.end('stderr', `${usage(verb)}aa-${verb}: error: the following arguments are required: program\n`, USAGE_ERROR);
    if (!host.files.isDirectory(this.directory)) return this.end('stderr', `\nERROR: Can't find AppArmor profiles in ${this.directory}\n`, 1);
    if (!host.mayWritePolicy) return this.end('stderr', `\nERROR: Cannot write to profile directory: ${this.directory}\n`, 1);
    for (const chosen of this.chosen()) {
      const failed = this.change(chosen);
      if (failed !== null) return this.end('stderr', `\nERROR: ${failed}\n`, 1);
    }
    return this.out;
  }

  private end(stream: 'stdout' | 'stderr', text: string, exitCode: number): ToolOutput {
    emit(this.out, stream, text);
    this.out.exitCode = exitCode;
    return this.out;
  }

  private say(line: string): void { emit(this.out, 'stdout', `${line}\n`); }

  private profileOf(program: string): string {
    const files = this.host.files.list(this.directory).filter((name) => ignoredPolicyFile(name) === null).map((name) => `${this.directory}/${name}`)
      .filter((path) => !this.host.files.isDirectory(path)).map((path) => ({ path, text: this.host.files.read(path) ?? '' }));
    return profileFileFor(files, program) ?? `${this.directory}/${program.startsWith('/') ? program.slice(1).replace(/\//g, '.') : `profile_${program}`}`;
  }

  private chosen(): Chosen[] {
    const { host } = this;
    return this.programs.flatMap((asked): Chosen[] => {
      const local = asked.startsWith('/') ? asked : `${host.workingDirectory === '/' ? '' : host.workingDirectory}/${asked}`;
      if (host.exists(local) || asked.startsWith('/')) {
        const full = host.realPath(local) ?? local;
        return full.startsWith(`${this.directory}/`) ? [{ program: null, profile: full }] : [{ program: full, profile: this.profileOf(full) }];
      }
      const found = host.which(asked);
      if (found !== null) return [{ program: host.realPath(found) ?? found, profile: this.profileOf(host.realPath(found) ?? found) }];
      if (host.exists(`${this.directory}/${asked}`)) return [{ program: null, profile: `${this.directory}/${asked}` }];
      this.say(asked.includes('/') ? `${asked} does not exist, please double-check the path.`
        : `Can't find ${asked} in the system path list. If the name of the application\nis correct, please run 'which ${asked}' as a user with correct PATH\nenvironment set up in order to find the fully-qualified path and\nuse the full path as parameter.`);
      return [];
    });
  }

  private linkIn(subdirectory: string, profile: string): string { return `${this.directory}/${subdirectory}${profile.slice(this.directory.length)}`; }

  private change({ program, profile }: Chosen): string | null {
    const { host, verb } = this;
    const named = program ?? profile;
    const text = host.files.read(profile);
    if (text === null || ignoredPolicyFile(profile.slice(profile.lastIndexOf('/') + 1)) !== null) {
      this.say(`Profile for ${named} not found, skipping`);
      return null;
    }
    if (verb === 'disable') {
      this.say(`Disabling ${named}.`);
      if (!host.exists(this.linkIn('disable', profile))) host.link(this.linkIn('disable', profile), profile);
      return this.reload('-R', profile);
    }
    if (verb === 'audit') {
      this.say(this.removes ? `Removing audit mode from ${named}.` : `Setting ${named} to audit mode.`);
      this.edit(text, program, profile, this.removes ? { added: null, removed: ['audit'] } : { added: 'audit', removed: [] });
      if (host.exists(this.linkIn('disable', profile))) this.say(`\nWarning: the profile ${profile.slice(profile.lastIndexOf('/') + 1)} is disabled. Use aa-enforce or aa-complain to enable it.`);
      return this.reload('-r', profile);
    }
    this.say(`Setting ${named} to ${verb} mode.`);
    if (verb === 'enforce') host.unlink(this.linkIn('force-complain', profile));
    host.unlink(this.linkIn('disable', profile));
    this.edit(text, program, profile, PROFILE_MODE_CHANGES[verb]);
    return this.reload('-r', profile);
  }

  private edit(text: string, program: string | null, profile: string, change: FlagChange): void {
    const edited = withProfileFlags(text, program, change);
    for (const name of edited.shared) this.say(`Warning: profile ${name} represents multiple programs`);
    if (edited.text !== text) this.host.write(profile, edited.text);
  }

  private reload(option: '-r' | '-R', profile: string): string | null {
    if (!this.reloads) return null;
    const loaded = this.host.parser([`-I${this.directory}`, '--base', this.directory, option, profile]);
    return loaded.exitCode === 0 ? null : loaded.combined;
  }
}

export function runProfileModeTool(host: ProfileModeHost, verb: ProfileModeVerb, args: readonly string[]): ToolOutput {
  return new ProfileModeTool(host, verb).run(args);
}
