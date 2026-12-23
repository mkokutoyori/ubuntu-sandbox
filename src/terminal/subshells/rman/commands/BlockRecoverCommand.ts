/**
 * BLOCKRECOVER / RECOVER — recuperation au niveau bloc.
 *
 *   BLOCKRECOVER DATAFILE <n> BLOCK <b>   RECOVER DATAFILE <n> BLOCK <b>
 *   BLOCKRECOVER CORRUPTION LIST          RECOVER CORRUPTION LIST
 *   RECOVER COPY OF DATABASE
 *   RECOVER COPY OF DATAFILE <n>
 */

import { ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';

export type BlockRecoverMode = 'BY_BLOCK' | 'NO_BLOCK' | 'CORRUPTION_LIST' | 'COPY_OF_DATABASE' | 'COPY_OF_DATAFILE';

export class BlockRecoverCommand implements IRmanCommand<void> {
  readonly name = 'BLOCKRECOVER';
  constructor(private readonly mode: BlockRecoverMode) {}

  execute(args: string[], { engine }: RmanCommandContext): Result<void, RmanError> {
    if (this.mode === 'CORRUPTION_LIST') {
      return engine.run(JobBuilder.blockRecover({ scope: 'CORRUPTION_LIST' }));
    }
    if (this.mode === 'NO_BLOCK') {
      return engine.run(JobBuilder.blockRecover({ scope: 'DATAFILE', fileNo: Number(args[0]) }));
    }
    if (this.mode === 'BY_BLOCK') {
      const groups = [...(args[0] ?? '').matchAll(/DATAFILE\s+(\d+)\s+BLOCK\s+(\d+(?:\s*,\s*\d+)*)/gi)];
      const untilClause = args.slice(1).find(arg => /^(?:TIME|SCN|SEQUENCE)\s/i.test(arg));
      const sourceClause = args.slice(1).find(arg => arg !== untilClause);
      const source = sourceClause === undefined ? undefined : /^TAG\s/i.test(sourceClause) ? 'TAG' : sourceClause.toUpperCase();
      const tag = source === 'TAG' ? sourceClause!.replace(/^TAG\s+/i, '').replace(/^['"]|['"]$/g, '').toUpperCase() : undefined;
      return engine.run(JobBuilder.blockRecover({
        scope: 'DATAFILE', fileNo: Number(groups[0][1]), blocks: groups.flatMap(group => group[2].split(',').map(block => ({ fileNo: Number(group[1]), block: Number(block) }))),
        tag, source: source === 'BACKUPSET' || source === 'DATAFILECOPY' ? source : undefined,
        until: untilClause === undefined ? undefined : untilOf(untilClause),
      }));
    }
    if (this.mode === 'COPY_OF_DATABASE') {
      return engine.run(JobBuilder.recoverCopy({ tag: args[0] }));
    }
    const fileNo = Number(args[0]);
    return engine.run(JobBuilder.recoverCopy({
      fileNo: Number.isFinite(fileNo) ? fileNo : undefined,
      tag: args[1],
    }));
  }
}

function untilOf(clause: string): { scn?: number; time?: string; sequence?: number } {
  const scn = /^SCN\s+(\d+)$/i.exec(clause);
  if (scn !== null) return { scn: Number(scn[1]) };
  const sequence = /^SEQUENCE\s+(\d+)/i.exec(clause);
  if (sequence !== null) return { sequence: Number(sequence[1]) };
  return { time: clause.replace(/^TIME\s+/i, '').replace(/^['"]|['"]$/g, '') };
}
