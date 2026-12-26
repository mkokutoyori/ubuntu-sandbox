import type { LinuxCommandContext } from '../LinuxCommandContext';
import { getoptDiagnostic, shortOptions } from '../Getopt';
import { ToolExit, type Dialogue } from '../../apparmor/utils/PromptDialog';
import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { partitionUuid } from '@/network/devices/host/hardware/partitionUuid';
import { recordOf, restore, type UndoRecord } from '../../ext4/UndoFile';
import { dialogueCommand } from './DialogueCommand';
import { openVolume, type OpenedVolume } from './Ext4Devices';

const USAGE = 'Usage: e2undo [-f] [-h] [-n] [-o offset] [-v] [-z undo_file] <transaction file> <filesystem>\n';

class E2undo {
  readonly out: ToolOutput = outputOf();

  constructor(private readonly ctx: LinuxCommandContext, private readonly args: readonly string[]) {}

  private fail(text: string): never {
    emit(this.out, 'stderr', text);
    throw new ToolExit(1);
  }

  *run(): Dialogue<void> {
    const chosen = new Set<string>();
    const operands: string[] = [];
    for (const item of shortOptions([...this.args], 'fhno:vz:', [])) {
      if (item.kind === 'operand') operands.push(item.value);
      else if (item.kind === 'option') chosen.add(item.letter);
      else this.fail(`${getoptDiagnostic('e2undo', item)}\n${USAGE}`);
    }
    if (operands.length !== 2) this.fail(USAGE);
    const [file, device] = operands;
    const { vfs } = this.ctx.executor;
    const content = vfs.readFile(vfs.normalizePath(file, this.ctx.executor.getCwd()));
    if (content === null) this.fail(`e2undo: No such file or directory while opening undo file \`${file}'\n\n`);
    else {
      const record = recordOf(content);
      if (record === null) this.fail(`${file}: Not an undo file.\n`);
      else this.replay(record, device, chosen);
    }
  }

  private replay(record: UndoRecord, device: string, chosen: ReadonlySet<string>): void {
    const opened = openVolume(this.ctx, device);
    if ('refusal' in opened) return this.fail(`e2undo: ${opened.refusal} while opening \`${device}'\n`);
    if (opened.facts.isMounted) return this.fail('e2undo: e2undo should only be run on unmounted filesystems\n');
    if (!chosen.has('f') && record.after !== null) this.compare(record.after, opened);
    if (record.after === null) emit(this.out, 'stderr', 'Incomplete undo record; run e2fsck.\n');
    if (chosen.has('n')) return;
    restore(opened.partition, opened.facts.settings, record.before);
    this.ctx.executor.blockDeviceWritten();
    if (chosen.has('f') || record.after === null) opened.facts.settings.needsCheck = true;
  }

  private compare(after: NonNullable<UndoRecord['after']>, { partition, facts }: OpenedVolume): void {
    const sameUuid = after.uuid === partitionUuid(partition);
    const sameMount = after.settings.mountedMs === facts.settings.mountedMs;
    if (sameUuid && sameMount && after.label === partition.label && JSON.stringify(after.settings) === JSON.stringify(facts.settings)) return;
    emit(this.out, 'stdout', `The file system superblock doesn't match the undo file.\n${sameUuid ? '' : 'UUID does not match.\n'}${sameMount ? '' : 'Last mount time does not match.\n'}Last write time does not match.\n`);
    throw new ToolExit(1);
  }
}

export const e2undoCommand = dialogueCommand(
  { name: 'e2undo', package: 'e2fsprogs', usage: 'e2undo [-f] [-h] [-n] [-v] undo_log device', help: 'Replay an undo log for an ext2/ext3/ext4 filesystem' }, (ctx, args) => new E2undo(ctx, args));
