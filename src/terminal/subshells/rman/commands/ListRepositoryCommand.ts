import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import type { BackupSet } from '../catalog/types';
import { chosenBackups, outsideQuotes } from '../core/backupChoice';
import { backupPieceListing } from '../core/backupPieceListing';
import { listedPieces } from '../core/backupSetCopies';
import { archivedLogLines } from '../core/backupSetReport';
import { chosenCopyLines } from '../core/chosenCopyLines';
import { ANY_COPY, chosenCopies, EXPIRED_COPY } from '../core/copyChoice';
import { dbUniqueNameOf } from '../core/databaseRole';
import { NO_BACKUP } from '../core/datafileCopyListing';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { RMAN_ERRORS, rmanMessage, rmanStack } from '../core/RmanMessages';
import { ListBackupCommand, type ListVariant } from './ListBackupCommand';

export type ListedKind = 'BACKUP' | 'COPY';

export class ListRepositoryCommand implements IRmanCommand<string[]> {
  readonly name = 'LIST';
  constructor(private readonly kind: ListedKind, private readonly expiredOnly: boolean) {}

  execute(args: string[], context: RmanCommandContext): Result<string[], RmanError> {
    const { catalog, ctx } = context;
    const recorded = catalog.listAll();
    if (recorded.ok === false) return recorded;
    const failure = (lines: readonly string[]): Result<string[], RmanError> =>
      err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(ctx))), ...lines));
    const view = args.find(arg => /^(?:SUMMARY|BY FILE)$/i.test(arg.trim()));
    const target = args.filter(arg => arg !== view).join('');

    if (this.kind === 'COPY') {
      if (/\sDEVICE TYPE\s/i.test(outsideQuotes(target))) return failure([RMAN_ERRORS.RMAN_06142]);
      const choice = chosenCopies(target, recorded.value.sets, ctx, this.expiredOnly ? EXPIRED_COPY : ANY_COPY);
      if ('refusal' in choice) return failure(choice.refusal);
      const lines = chosenCopyLines(choice, ctx);
      const [, ...logs] = choice.archivedLogs.length === 0 ? [] : archivedLogLines(choice.archivedLogs, dbUniqueNameOf(ctx), ctx);
      const listsNothing = choice.copies.length + choice.archivedLogs.length === 0;
      return ok([...lines, ...logs, ...(listsNothing ? [''] : [])]);
    }

    const choice = chosenBackups(target, recorded.value.sets, ctx, piece => !this.expiredOnly || piece.status === 'EXPIRED');
    if ('refusal' in choice) return failure(choice.refusal);
    if (choice.sets.length === 0) return ok([NO_BACKUP, '']);
    if (/^BACKUPPIECE\b/i.test(target)) return ok([...backupPieceListing(listedPieces(recorded.value.sets, choice.sets)), '']);
    return this._backupSets(choice.sets, view, context);
  }

  private _backupSets(sets: readonly BackupSet[], view: string | undefined, context: RmanCommandContext): Result<string[], RmanError> {
    const variant: ListVariant = view === undefined ? 'DETAIL' : /^SUMMARY$/i.test(view.trim()) ? 'SUMMARY' : 'BY_FILE';
    const listAll = context.catalog.listAll();
    if (listAll.ok === false) return listAll;
    const chosen = Object.create(context.catalog, {
      listAll: { value: () => ok({ ...listAll.value, sets: [...sets], pieces: sets.flatMap(set => set.pieces) }) },
    }) as RmanCommandContext['catalog'];
    return new ListBackupCommand(variant).execute([], { ...context, catalog: chosen });
  }
}
