import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { RunningDialog, type Dialogue } from '../../apparmor/utils/PromptDialog';
import type { ToolOutput } from '../../kerberos/Krb5ToolOutput';

export interface DialogueProgram {
  readonly out: ToolOutput;
  run(): Dialogue<void>;
}

const withoutLastNewline = (text: string): string => text.replace(/\n$/, '');

export function dialogueCommand(
  described: { readonly name: string; readonly package: string; readonly usage: string; readonly help: string; readonly manSection?: LinuxCommand['manSection'] },
  start: (ctx: LinuxCommandContext, args: string[], stdin: string | undefined) => DialogueProgram,
): LinuxCommand {
  const answer = (ctx: LinuxCommandContext, args: string[], stdin?: string): ToolOutput => {
    const program = start(ctx, args, stdin);
    return ctx.executor.converse(new RunningDialog(program, program.run()), stdin);
  };
  return {
    ...described, needsNetworkContext: true, readsStdin: true, ownsHelpOption: true, manSection: described.manSection ?? 8,
    run: (ctx, args) => withoutLastNewline(answer(ctx, args).combined),
    runWithStatusSync: (ctx, args, stdin) => {
      const { stdout, stderr, combined, chunks, exitCode } = answer(ctx, args, stdin);
      return { output: withoutLastNewline(stdout), stderr: withoutLastNewline(stderr), interleaved: withoutLastNewline(combined), chunks, exitCode };
    },
  };
}
