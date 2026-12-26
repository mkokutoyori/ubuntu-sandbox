import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import type { ProfileMode } from './PolicyModel';

export interface ProfiledProcess {
  readonly pid: number;
  readonly exe: string;
  readonly profile: string | null;
  readonly mode: string | null;
}

export interface AaStatusHost {
  readonly mayReadPolicy: boolean;
  profiles(): ReadonlyArray<{ readonly name: string; readonly mode: ProfileMode }>;
  processes(): readonly ProfiledProcess[];
}

interface StatusProcess {
  readonly pid: number;
  readonly exe: string;
  readonly profile: string;
  readonly mode: string;
}

const PROFILE_MODES = ['enforce', 'complain', 'kill', 'unconfined'];
const PROCESS_MODES = ['enforce', 'complain', 'unconfined', 'mixed', 'kill'];
const NO_POLICY = 2;
const NO_PERMISSION = 4;
const JSON_VERSION = '2';

const usage = (command: string): string => `Usage: ${command} [OPTIONS]
Displays various information about the currently loaded AppArmor policy.
OPTIONS (one only):
  --enabled       returns error code if AppArmor not enabled
  --profiled      prints the number of loaded policies
  --enforced      prints the number of loaded enforcing policies
  --complaining   prints the number of loaded non-enforcing policies
  --kill          prints the number of loaded enforcing policies that kill tasks on policy violations
  --special-unconfined   prints the number of loaded non-enforcing policies in the special unconfined mode
  --process-mixed prints the number processes with mixed profile modes
  --json          displays multiple data points in machine-readable JSON format
  --pretty-json   same data as --json, formatted for human consumption as well
  --verbose       (default) displays multiple data points about loaded policy set
  --help          this message
`;

const COUNTED: Readonly<Record<string, string | null>> = {
  '--profiled': null, '--enforced': 'enforce', '--complaining': 'complain', '--kill': 'kill', '--special-unconfined': 'unconfined',
};

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

class AaStatus {
  private readonly out = outputOf();

  constructor(private readonly host: AaStatusHost, private readonly command: string) {}

  run(args: readonly string[]): ToolOutput {
    const [option = '--verbose'] = args;
    if (args.length > 1) return this.misused();
    if (option in COUNTED) return this.count(COUNTED[option]);
    switch (option) {
      case '--enabled': return this.out;
      case '--process-mixed': return this.countMixed();
      case '--json': return this.json(false);
      case '--pretty-json': return this.json(true);
      case '--verbose': case '-v': return this.verbose();
      case '--help': case '-h': return this.say(usage(this.command));
      default: return this.misused();
    }
  }

  private say(text: string, exitCode = 0): ToolOutput {
    emit(this.out, 'stdout', text);
    this.out.exitCode = exitCode;
    return this.out;
  }

  private misused(): ToolOutput { return this.say(usage(this.command), 1); }

  private unreadable(): number | null {
    if (!this.host.mayReadPolicy) return NO_PERMISSION;
    return this.host.profiles().length === 0 ? NO_POLICY : null;
  }

  private count(mode: string | null): ToolOutput {
    const refused = this.unreadable();
    if (refused !== null) return this.say('', refused);
    return this.say(`${this.host.profiles().filter((profile) => mode === null || profile.mode === mode).length}\n`);
  }

  private countMixed(): ToolOutput {
    const refused = this.unreadable();
    return refused === null ? this.say(`${this.processes().filter(({ mode }) => mode === 'mixed').length}\n`) : this.say('', refused);
  }

  private processes(): StatusProcess[] {
    const names = new Set(this.host.profiles().map(({ name }) => name));
    return this.host.processes().flatMap(({ pid, exe, profile, mode }): StatusProcess[] => {
      if (profile !== null && mode !== null) return [{ pid, exe, profile, mode }];
      return names.has(exe) ? [{ pid, exe, profile: exe, mode: 'unconfined' }] : [];
    });
  }

  private verbose(): ToolOutput {
    this.say('apparmor module is loaded.\n');
    const refused = this.unreadable();
    if (refused === NO_PERMISSION) {
      emit(this.out, 'stderr', 'You do not have enough privilege to read the profile set.\n');
      return this.say('', refused);
    }
    if (refused !== null) return this.say('', refused);
    const profiles = this.host.profiles();
    const processes = this.processes();
    this.say(`${profiles.length} profiles are loaded.\n`);
    for (const wanted of PROFILE_MODES) {
      const chosen = profiles.filter(({ mode }) => mode === wanted).map(({ name }) => name).sort(byName);
      this.say(`${chosen.length} profiles are in ${wanted} mode.\n${chosen.map((name) => `   ${name}\n`).join('')}`);
    }
    this.say(`${processes.length} processes have profiles defined.\n`);
    for (const wanted of PROCESS_MODES) {
      const chosen = processes.filter(({ mode }) => mode === wanted).sort((a, b) => byName(a.profile, b.profile));
      this.say(wanted === 'unconfined' ? `${chosen.length} processes are unconfined but have a profile defined.\n` : `${chosen.length} processes are in ${wanted} mode.\n`);
      this.say(chosen.map(({ exe, pid, profile }) => `   ${exe} (${pid}) ${profile === exe ? '' : profile}\n`).join(''));
    }
    return this.out;
  }

  private json(pretty: boolean): ToolOutput {
    if (this.unreadable() !== null) return this.out;
    const profiles = this.host.profiles();
    const listed = PROFILE_MODES.flatMap((wanted) => profiles.filter(({ mode }) => mode === wanted).map(({ name }) => name).sort(byName).map((name) => [name, wanted] as const));
    const processes = PROCESS_MODES.flatMap((wanted) => this.processes().filter(({ mode }) => mode === wanted).sort((a, b) => byName(a.exe, b.exe)));
    const executables = [...new Set(processes.map(({ exe }) => exe))].map((exe) => [
      exe, processes.filter((process) => process.exe === exe).map(({ profile, pid, mode }) => ({ profile, pid: String(pid), status: mode })),
    ] as const);
    if (pretty) return this.say(`${this.prettied(listed, executables)}\n`);
    const spaced = (value: unknown): string => JSON.stringify(value).replace(/","/g, '", "').replace(/":/g, '": ').replace(/},{/g, '}, {');
    return this.say(`{"version": "${JSON_VERSION}", "profiles": {${listed.map(([name, mode]) => `"${name}": "${mode}"`).join(', ')}}, "processes": {${
      executables.map(([exe, entries]) => `"${exe}": ${spaced(entries)}`).join(', ')}}}\n`);
  }

  private prettied(
    profiles: ReadonlyArray<readonly [string, string]>, executables: ReadonlyArray<readonly [string, ReadonlyArray<{ profile: string; pid: string; status: string }>]>,
  ): string {
    const entry = (depth: number, name: string, value: string): string => `${'\t'.repeat(depth)}"${name}":\t${value}`;
    const object = (depth: number, entries: readonly string[]): string => (entries.length === 0 ? `{\n${'\t'.repeat(depth)}}` : `{\n${entries.join(',\n')}\n${'\t'.repeat(depth)}}`);
    return object(0, [
      entry(1, 'version', `"${JSON_VERSION}"`),
      entry(1, 'profiles', object(1, profiles.map(([name, mode]) => entry(2, name, `"${mode}"`)))),
      entry(1, 'processes', object(1, executables.map(([exe, entries]) => entry(2, exe, `[${
        entries.map((process) => object(3, Object.entries(process).map(([name, value]) => entry(4, name, `"${value}"`)))).join(', ')}]`)))),
    ]);
  }
}

export function runAaStatus(host: AaStatusHost, command: string, args: readonly string[]): ToolOutput {
  return new AaStatus(host, command).run(args);
}
