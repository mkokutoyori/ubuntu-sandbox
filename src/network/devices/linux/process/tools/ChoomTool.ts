import { helpTail, HELP_AND_VERSION, ProcessTool, valuedOption, type ProcessToolHost, type ToolOutcome } from './ProcessTool';
import { oomScoreOf, setOomScoreAdjust } from './SchedulingCalls';
import { residentPagesOf } from '../ProcessTaskBuilder';

const LONG_OPTIONS = [valuedOption('adjust', 'n'), valuedOption('pid', 'p'), ...HELP_AND_VERSION];

const USAGE = `
Usage:
 choom [options] -p pid
 choom [options] -n number -p pid
 choom [options] -n number [--] command [args...]]

Display and adjust OOM-killer score.

Options:
 -n, --adjust <num>     specify the adjust score value
 -p, --pid <num>        process ID

${helpTail(24, 'choom(1)')}`;

export function runChoom(args: readonly string[], host: ProcessToolHost): ToolOutcome {
  return ProcessTool.run('choom', (tool) => {
    const { options, operands } = tool.options(args, 'hn:p:V', LONG_OPTIONS, USAGE);
    let pid = 0;
    let adjust: number | null = null;
    for (const { letter, argument } of options) {
      if (letter === 'p') pid = tool.int32(argument, 'invalid PID argument');
      else adjust = tool.int32(argument, 'invalid adjust argument');
    }
    const complaint = operands.length > 0 && pid !== 0 ? `invalid argument: ${operands[0]}`
      : operands.length === 0 && pid === 0 ? 'no PID or COMMAND specified'
        : operands.length > 0 && adjust === null ? 'no OOM score adjust value specified' : null;
    if (complaint !== null) {
      tool.warnx(complaint);
      return tool.tryHelp();
    }
    const process = pid === 0 ? host.own() : host.find(pid);
    if (adjust === null) {
      if (process === undefined) return tool.err('failed to read OOM score value', 'ENOENT');
      tool.print(`pid ${pid}'s current OOM score: ${oomScoreOf(process.oomScoreAdj, residentPagesOf(process), host.totalPages)}\n`);
      tool.print(`pid ${pid}'s current OOM score adjust value: ${process.oomScoreAdj}\n`);
      return;
    }
    if (process === undefined) return tool.err('failed to read OOM score adjust value', 'ENOENT');
    const before = process.oomScoreAdj;
    const errno = setOomScoreAdjust(host.uid, process, adjust);
    if (errno !== null) tool.err('failed to set score adjust value', errno);
    if (pid === 0) return operands;
    tool.print(`pid ${pid}'s OOM score adjust value changed from ${before} to ${adjust}\n`);
  });
}
