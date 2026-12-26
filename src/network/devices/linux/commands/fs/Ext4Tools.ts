import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { getoptDiagnostic, shortOptions } from '../Getopt';
import { groupLines, groupTableLines, journalLines, LONGEST_LABEL, superblockLines } from '../../ext4/Superblock';
import { E2FSPROGS_RELEASE as RELEASE, namesOf, NO_SUPERBLOCK, openVolume } from './Ext4Devices';

interface Result { output: string; stderr?: string; exitCode: number }

const DUMPE2FS_USAGE = 'Usage: dumpe2fs [-bfghimxV] [-o superblock=<num>] [-o blocksize=<num>] device\n';

function runDumpe2fs(ctx: LinuxCommandContext, args: string[]): Result {
  const banner = `dumpe2fs ${RELEASE}\n`;
  const chosen = new Set<string>();
  const operands: string[] = [];
  for (const item of shortOptions(args, 'bfghimxVo:', [])) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return { output: '', stderr: `${banner}${getoptDiagnostic('dumpe2fs', item)}\n${DUMPE2FS_USAGE}`, exitCode: 1 };
    if (item.letter === 'V') return { output: '', stderr: `${banner}\tUsing EXT2FS Library version 1.46.5\n`, exitCode: 0 };
    chosen.add(item.letter);
  }
  if (operands.length !== 1) return { output: '', stderr: banner + DUMPE2FS_USAGE, exitCode: 1 };
  const opened = openVolume(ctx, operands[0]);
  if ('refusal' in opened) return { output: NO_SUPERBLOCK, stderr: `${banner}dumpe2fs: ${opened.refusal} while trying to open ${operands[0]}\n`, exitCode: 1 };
  if (chosen.has('m')) return { output: '', stderr: `${banner}dumpe2fs: MMP feature not enabled.\n`, exitCode: 2 };
  const { facts } = opened;
  const lines = chosen.has('b') ? [] : chosen.has('g') ? ['', ...groupTableLines(facts)]
    : [...superblockLines(facts, namesOf(ctx)), ...journalLines(facts), ...(chosen.has('h') ? [''] : ['', ...groupLines(facts)])];
  return { output: lines.length === 0 ? '' : `${lines.join('\n')}\n`, stderr: banner, exitCode: 0 };
}

function runE2label(ctx: LinuxCommandContext, args: string[]): Result {
  if (args.length < 1 || args.length > 2) return { output: '', stderr: 'Usage: e2label device [newlabel]\n', exitCode: 1 };
  const opened = openVolume(ctx, args[0]);
  if ('refusal' in opened) return { output: NO_SUPERBLOCK, stderr: `e2label: ${opened.refusal} while trying to open ${args[0]}\n`, exitCode: 1 };
  if (args.length === 1) return { output: `${opened.partition.label}\n`, exitCode: 0 };
  opened.partition.label = args[1].slice(0, LONGEST_LABEL);
  ctx.executor.blockDeviceWritten();
  return { output: '', exitCode: 0, ...(args[1].length > LONGEST_LABEL ? { stderr: 'Warning: label too long, truncating.\n' } : {}) };
}

const tool = (name: string, usage: string, help: string, run: (ctx: LinuxCommandContext, args: string[]) => Result): LinuxCommand => ({
  name, package: 'e2fsprogs', needsNetworkContext: true, ownsHelpOption: true, manSection: 8, usage, help,
  run: (ctx, args) => run(ctx, args).output, runWithStatusSync: run,
});

export const dumpe2fsCommand = tool('dumpe2fs', 'dumpe2fs [-bfghimxV] device', 'dump ext2/ext3/ext4 filesystem information', runDumpe2fs);
export const e2labelCommand = tool('e2label', 'e2label device [volume-label]', 'Change the label on an ext2/ext3/ext4 filesystem', runE2label);
