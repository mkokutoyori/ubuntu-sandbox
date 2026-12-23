import type { WindowsPC } from '@/network/devices/WindowsPC';
import type { ITerminalIO } from '@/network/protocols/ssh/session/TerminalSshInteractionHandler';
import { QueuedTerminalIOCancelled } from '@/network/protocols/ssh/session/QueuedTerminalIO';
import type { SshKeygenTerminal } from '@/network/protocols/ssh/keygen/KeygenTypes';
import { parseSftpCommandLine } from '@/network/protocols/ssh/sftp/client/SftpCommandLine';
import type { IShell, PendingInputDirective } from '@/shell/IShell';
import type { InputBroker } from '@/shell/input';
import { NestedSshLogin } from '@/shell/NestedSshLogin';
import { installDefaultShells } from '@/shell/registerDefaults';
import { ShellFactory } from '@/shell/ShellFactory';

export interface ConsoleProgramOutcome {
  readonly output: readonly string[];
  readonly exitCode: number;
  readonly childShell?: IShell;
  readonly pendingInput?: PendingInputDirective;
}

export interface ConsoleProgramCall {
  readonly program: string;
  readonly argv: readonly string[];
  readonly commandLine: string;
  readonly directory: string | undefined;
}

const INTERRUPTED = 130;
const CONSOLE_PROGRAMS: ReadonlySet<string> = new Set(['ssh', 'ssh-add', 'ssh-keygen', 'sftp']);

function programStem(program: string): string {
  return program.toLowerCase().replace(/\.exe$/, '');
}

function terminalOf(broker: InputBroker): ITerminalIO {
  return {
    writeLine: (text) => { broker.emit(text); },
    readInput: async (prompt, secret) => {
      const typed = await (secret ? broker.password(prompt, { trim: false }) : broker.ask(prompt, { trim: false }));
      if (typed === null) throw new QueuedTerminalIOCancelled();
      return typed;
    },
  };
}

function interactive(broker: InputBroker | null): broker is InputBroker {
  return broker !== null && broker.capabilities().interactive;
}

export class PowerShellConsolePrograms {
  private readonly login = new NestedSshLogin();

  constructor(private readonly device: WindowsPC) {}

  handles(program: string): boolean {
    return CONSOLE_PROGRAMS.has(programStem(program));
  }

  async run(call: ConsoleProgramCall, broker: InputBroker | null): Promise<ConsoleProgramOutcome | null> {
    switch (programStem(call.program)) {
      case 'ssh': return this.runSsh(call, broker);
      case 'ssh-add': return interactive(broker) ? this.runOnTerminal(broker, (terminal) => this.device.runSshAddInteractive(call.argv, terminal)) : null;
      case 'ssh-keygen': return interactive(broker) ? this.runOnTerminal(broker, (terminal) => this.device.runSshKeygenInteractive(call.argv, terminal)) : null;
      case 'sftp': return interactive(broker) ? this.runSftp(call, broker) : null;
      default: return null;
    }
  }

  async answer(value: string): Promise<ConsoleProgramOutcome> {
    return { ...await this.login.answer(value), exitCode: 0 };
  }

  private async runSsh(call: ConsoleProgramCall, broker: InputBroker | null): Promise<ConsoleProgramOutcome | null> {
    const launched = await this.login.launch(call.commandLine, {
      defaultUser: this.device.getUserManager().currentUser,
      sourceDevice: this.device,
      sourceHostname: this.device.getHostname(),
    }, broker ?? undefined);
    return launched === null ? null : { ...launched, exitCode: 0 };
  }

  private async runOnTerminal(
    broker: InputBroker, program: (terminal: SshKeygenTerminal) => Promise<number>,
  ): Promise<ConsoleProgramOutcome> {
    const exitCode = await program({
      print: (line) => { broker.emit(line); },
      ask: (question, hidden) => (hidden ? broker.password(question, { trim: false }) : broker.ask(question, { trim: false })),
    });
    return { output: [], exitCode };
  }

  private async runSftp(call: ConsoleProgramCall, broker: InputBroker): Promise<ConsoleProgramOutcome | null> {
    const parsed = parseSftpCommandLine([...call.argv]);
    if (parsed.kind !== 'parsed' || parsed.line.destination === null || parsed.line.batchFile !== null) return null;
    const opened = await this.device.openSftpClientSession([...call.argv], '', terminalOf(broker), call.directory)
      .catch((stopped: unknown) => {
        if (stopped instanceof QueuedTerminalIOCancelled) return null;
        throw stopped;
      });
    if (opened === null) return { output: [], exitCode: INTERRUPTED };
    if (opened.kind === 'ended') return { output: opened.outcome.output.split('\n'), exitCode: opened.outcome.exitCode };
    const { session } = opened;
    const greeting = session.drain().replace(/\n$/, '').split('\n').filter((line) => line !== '');
    if (session.finished) {
      session.close();
      return { output: greeting, exitCode: 0 };
    }
    installDefaultShells();
    const childShell = ShellFactory.create('sftp', {
      device: this.device, user: this.device.getUserManager().currentUser, extras: { sftpSession: session },
    });
    return { output: greeting, exitCode: 0, childShell };
  }
}
