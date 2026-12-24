import type { Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import type { CatalogSnapshot } from '../catalog/types';
import { backsUp, ListBackupCommand, tablespaceNamesOf, type ListVariant } from './ListBackupCommand';
import { completedWithin, parseCompletedClause } from '../core/completedTime';
import { rmanNowMs } from '../core/pureUtils';

export class ListBackupFilteredCommand implements IRmanCommand<string[]> {
  readonly name = 'LIST BACKUP';
  constructor(private readonly view: Extract<ListVariant, 'SUMMARY' | 'DETAIL' | 'BY_FILE'>) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const scope = args.find(arg => /^OF\s/i.test(arg))?.replace(/^OF\s+/i, '').toUpperCase();
    const completed = args.find(arg => /^COMPLETED\s/i.test(arg));
    const recoverable = args.some(arg => arg.toUpperCase() === 'RECOVERABLE');
    const device = args.find(arg => /^DEVICE\s+TYPE\s/i.test(arg))?.replace(/^DEVICE\s+TYPE\s+/i, '').replace(/^['"]|['"]$/g, '').toUpperCase();
    const tag = args.find(arg => !/^OF\s/i.test(arg) && !/^COMPLETED\s/i.test(arg) && !/^DEVICE\s+TYPE\s/i.test(arg) && arg.toUpperCase() !== 'RECOVERABLE')?.toUpperCase();
    const { ctx } = cmdCtx;
    const window = completed === undefined ? null : parseCompletedClause(completed, rmanNowMs(ctx), ctx.hostZoneName?.());
    const ranged = scope !== undefined && /^ARCHIVELOG\s+(?!ALL$)/i.test(scope);
    const tablespaces = tablespaceNamesOf(scope ?? '');
    const tablespaceFiles = new Set(ctx.getDatafiles().filter(file => tablespaces.includes(file.tablespace.toUpperCase())).map(file => file.fileNo));
    const base = cmdCtx.catalog;
    const filtered = Object.create(base, {
      listAll: {
        value: (): Result<CatalogSnapshot, RmanError> => {
          const all = base.listAll();
          if (all.ok === false) return all;
          const available = new Set(all.value.sets.filter(set => all.value.pieces.filter(piece => piece.bsKey === set.bsKey).every(piece => piece.status === 'AVAILABLE')).map(set => set.bsKey));
          const sets = all.value.sets.filter(set => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY'
            && (!recoverable || available.has(set.bsKey))
            && (tag === undefined || set.tag.label.toUpperCase() === tag)
            && (device === undefined || all.value.pieces.some(piece => piece.bsKey === set.bsKey && piece.deviceType === device))
            && (scope === undefined || ranged || backsUp(set, scope, tablespaceFiles))
            && (window === null || completedWithin(window, set.completionTime)));
          const keys = new Set(sets.map(set => set.bsKey));
          return { ok: true, value: { ...all.value, sets, pieces: all.value.pieces.filter(piece => keys.has(piece.bsKey)) } };
        },
      },
    }) as RmanCommandContext['catalog'];
    return ranged ? new ListBackupCommand('OF').execute([scope], { ...cmdCtx, catalog: filtered }) : new ListBackupCommand(this.view).execute([], { ...cmdCtx, catalog: filtered });
  }
}
