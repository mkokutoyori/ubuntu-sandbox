/**
 * Help / man-page rendering for `LinuxCommand`.
 *
 * Given a command with a declarative `options` array (plus optional
 * `usage`, `help`, `manSection`), produce:
 *
 *   - `renderHelp(cmd)`   — compact text shown by `--help`
 *   - `renderManPage(cmd)` — full man page shown by `man <cmd>`
 *
 * Keeping the rendering here (rather than in `LinuxMachine`) means every
 * command benefits from the same help format, and tests can exercise
 * the rendering in isolation without spinning up an `EndHost`.
 */

import type { LinuxCommand, LinuxCommandOption } from './LinuxCommand';
import { pageOfCommand, type CommandManual } from '../manual/ManualDatabase';
import { renderManual } from '../manual/ManualRenderer';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

/** Format a single option line: `-c count      Stop after ...` */
function formatOptionLine(opt: LinuxCommandOption): string {
  const flagAndArg = opt.takesArg && opt.argName ? `${opt.flag} ${opt.argName}` : opt.flag;
  // Pad to a stable column width so descriptions line up.
  const padded = padToWidth(flagAndArg, 16);
  return `  ${padded}${opt.description}`;
}

/** Text shown by `<cmd> --help`. */
export function renderHelp(cmd: LinuxCommand): string {
  if (cmd.helpText !== undefined) return cmd.helpText;
  const lines: string[] = [];
  const usage = cmd.usage ?? cmd.name;
  lines.push(`Usage: ${usage}`);

  if (cmd.options && cmd.options.length > 0) {
    lines.push('');
    lines.push('Options:');
    for (const opt of cmd.options) {
      lines.push(formatOptionLine(opt));
    }
  }

  return lines.join('\n');
}

export function commandManual(cmd: LinuxCommand): CommandManual {
  const helpText = cmd.help ?? '';
  const summary = (helpText.split('\n')[0] || cmd.name).replace(/\.$/, '');
  const lines = ['DESCRIPTION'];
  if (cmd.options && cmd.options.length > 0) {
    const described = helpText.split(/\n\s*\n/)[0] || cmd.name;
    lines.push(...described.split('\n').map((line) => `       ${line}`), '', 'OPTIONS');
    for (const opt of cmd.options) {
      const flagAndArg = opt.takesArg && opt.argName ? `${opt.flag} ${opt.argName}` : opt.flag;
      lines.push(`       ${flagAndArg}`, `              ${opt.description}`);
    }
  } else lines.push(...helpText.split('\n').map((line) => `       ${line}`));
  return { name: cmd.name, section: String(cmd.manSection ?? 8), synopsis: cmd.usage ?? cmd.name, summary, body: lines.join('\n') };
}

export function renderManPage(cmd: LinuxCommand, columns = 80): string {
  const manual = commandManual(cmd);
  return renderManual(pageOfCommand(manual), manual.body, columns);
}
