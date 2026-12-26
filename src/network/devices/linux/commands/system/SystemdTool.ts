import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { installedVersionIn } from '../../packages/PackageState';
import type { SystemdPalette } from '../../systemd/SystemdColors';
import { systemdVersionText } from '../../systemd/SystemdVersion';
import { getoptDiagnostic, shortOptions, type GetoptFailure, type LongOption, type ShortOption } from '../Getopt';
import { whenReady, type Eventual } from '@/events/Eventual';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { commandResultOf, completeLinesResultOf } from '../ToolOutputShape';

export type GivenOption = Extract<ShortOption, { kind: 'option' }>;

export class ToolFailure extends Error {}

export interface SystemdToolRun {
  readonly ctx: LinuxCommandContext;
  readonly palette: SystemdPalette;
  readonly input: string | undefined;
  readonly patient: boolean;
  print(text: string): void;
  complain(message: string): void;
}

export interface SystemdToolDescription {
  readonly name: string;
  readonly usage: string;
  readonly summary: string;
  readonly manSection?: number;
  readonly readsStdin?: boolean;
  readonly rehearsesForPolkit?: (args: readonly string[]) => boolean;
  helpText(palette: SystemdPalette): string;
  execute(run: SystemdToolRun, args: readonly string[]): Eventual<number>;
}

export type Invocation = 'help' | 'version' | null;

const isFailure = (item: ShortOption): item is GetoptFailure => item.kind !== 'option' && item.kind !== 'operand';

export function readOptions(
  program: string, args: readonly string[], letters: string, longOptions: readonly LongOption[],
  read: (option: GivenOption) => void, operand: (value: string, index: number) => boolean | void,
): Invocation {
  for (const item of shortOptions(args, letters, longOptions)) {
    if (isFailure(item)) throw new ToolFailure(getoptDiagnostic(program, item));
    if (item.kind === 'operand') {
      if (operand(item.value, item.index) === false) return null;
    } else if (item.long === 'help' || item.letter === 'h') return 'help';
    else if (item.long === 'version') return 'version';
    else read(item);
  }
  return null;
}

export function answersItself(run: SystemdToolRun, tool: Pick<SystemdToolDescription, 'helpText'>, invocation: Invocation): boolean {
  if (invocation === null) return false;
  run.print(invocation === 'help' ? tool.helpText(run.palette) : `${systemdVersionText(installedVersionIn(run.ctx.executor.vfs, 'systemd'))}\n`);
  return true;
}

function runSystemdTool(tool: SystemdToolDescription, ctx: LinuxCommandContext, args: readonly string[], patient: boolean, input?: string): Eventual<ToolOutput> {
  const out = outputOf();
  const run: SystemdToolRun = {
    ctx, patient, input, palette: ctx.executor.systemdPalette(ctx.outputPiped),
    print: (text) => emit(out, 'stdout', text),
    complain: (message) => emit(out, 'stderr', `${message}\n`),
  };
  const ended = (exitCode: number): ToolOutput => {
    out.exitCode = exitCode;
    return out;
  };
  const failed = (error: unknown): ToolOutput => {
    if (!(error instanceof ToolFailure)) throw error;
    run.complain(error.message);
    return ended(1);
  };
  try {
    const status = tool.execute(run, args);
    return status instanceof Promise ? status.then(ended, failed) : ended(status);
  } catch (error) {
    return failed(error);
  }
}

export function systemdToolCommand(tool: SystemdToolDescription): LinuxCommand {
  const { name, usage, summary, manSection = 1, readsStdin, rehearsesForPolkit } = tool;
  return {
    name, usage, help: summary, package: 'systemd', needsNetworkContext: true, ownsHelpOption: true, manSection, readsStdin,
    rehearseForPolkit: rehearsesForPolkit === undefined ? undefined : (ctx, args) => (rehearsesForPolkit(args) ? runSystemdTool(tool, ctx, args, false) : undefined),
    run: (ctx, args, stdin) => whenReady(runSystemdTool(tool, ctx, args, true, stdin), (out) => commandResultOf(out).interleaved),
    runWithStatusSync: (ctx, args, stdin) => {
      const out = runSystemdTool(tool, ctx, args, false, stdin);
      return completeLinesResultOf(out instanceof Promise ? outputOf() : out);
    },
    runWithStatus: async (ctx, args, stdin) => completeLinesResultOf(await runSystemdTool(tool, ctx, args, true, stdin)),
  };
}
