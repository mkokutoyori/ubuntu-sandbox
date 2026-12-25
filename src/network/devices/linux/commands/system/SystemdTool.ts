import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { installedVersionIn } from '../../packages/PackageState';
import type { SystemdPalette } from '../../systemd/SystemdColors';
import { systemdVersionText } from '../../systemd/SystemdVersion';
import { getoptDiagnostic, shortOptions, type GetoptFailure, type LongOption, type ShortOption } from '../Getopt';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { commandResultOf, completeLinesResultOf } from '../ToolOutputShape';

export type GivenOption = Extract<ShortOption, { kind: 'option' }>;

export class ToolFailure extends Error {}

export interface SystemdToolRun {
  readonly ctx: LinuxCommandContext;
  readonly palette: SystemdPalette;
  print(text: string): void;
  complain(message: string): void;
}

export interface SystemdToolDescription {
  readonly name: string;
  readonly usage: string;
  readonly summary: string;
  readonly manSection?: number;
  readonly rehearsesForPolkit?: (args: readonly string[]) => boolean;
  helpText(palette: SystemdPalette): string;
  execute(run: SystemdToolRun, args: readonly string[]): number;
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

export function runSystemdTool(tool: SystemdToolDescription, ctx: LinuxCommandContext, args: readonly string[]): ToolOutput {
  const out = outputOf();
  const run: SystemdToolRun = {
    ctx, palette: ctx.executor.systemdPalette(ctx.outputPiped),
    print: (text) => emit(out, 'stdout', text),
    complain: (message) => emit(out, 'stderr', `${message}\n`),
  };
  try {
    out.exitCode = tool.execute(run, args);
  } catch (error) {
    if (!(error instanceof ToolFailure)) throw error;
    run.complain(error.message);
    out.exitCode = 1;
  }
  return out;
}

export function systemdToolCommand(tool: SystemdToolDescription): LinuxCommand {
  const { name, usage, summary, manSection = 1, rehearsesForPolkit } = tool;
  return {
    name, usage, help: summary, package: 'systemd', needsNetworkContext: true, ownsHelpOption: true, manSection,
    rehearseForPolkit: rehearsesForPolkit === undefined ? undefined : (ctx, args) => (rehearsesForPolkit(args) ? runSystemdTool(tool, ctx, args) : undefined),
    run: (ctx, args) => commandResultOf(runSystemdTool(tool, ctx, args)).interleaved,
    runWithStatusSync: (ctx, args) => completeLinesResultOf(runSystemdTool(tool, ctx, args)),
    runWithStatus: async (ctx, args) => completeLinesResultOf(runSystemdTool(tool, ctx, args)),
  };
}
