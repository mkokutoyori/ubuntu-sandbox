/**
 * Command-pattern types — shared context + interface.
 */

import type { Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { RmanEventBus } from '../reactive/RmanEventBus';
import type { IRmanJobEngine } from '../job/IRmanJobEngine';
import type { IRmanCatalogRepository } from '../catalog/IRmanCatalogRepository';
import type { RecoveryCatalog } from '../catalog/recovery/RecoveryCatalog';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import type { IRetentionPolicy } from '../policy/IRetentionPolicy';
import type { RmanConfig } from '../session/RmanConfig';
import type { IChannelPool } from '../channel/IChannelPool';
import type { ChannelHandle } from '../channel/types';
import type { RmanJob } from '../job/types';
import type { DeletionPreview } from './DeleteCommand';
import type { FailureSessionState } from './FailureCommands';

export interface RmanCommandContext {
  readonly bus:     RmanEventBus;
  readonly engine:  IRmanJobEngine;
  readonly catalog: IRmanCatalogRepository;
  readonly ctx:     IRmanOracleContext;
  readonly policy:  IRetentionPolicy;
  readonly config?: RmanConfig;
  /** Optional channel pool — for explicit ALLOCATE / RELEASE CHANNEL. */
  readonly pool?:        IChannelPool;
  /** Optional map keeping explicit channel handles, keyed by user alias. */
  readonly userChannels?: Map<string, ChannelHandle>;
  /** Optional rename map populated by SET NEWNAME FOR DATAFILE n TO '<path>'. */
  readonly setNewname?:  Map<number, string>;
  /** Optional per-datafile tolerance populated by SET MAXCORRUPT FOR DATAFILE n TO m. */
  readonly setMaxCorrupt?: Map<number, number>;
  /** Optional UNTIL binding populated by SET UNTIL TIME / SET UNTIL SCN. */
  readonly setUntil?:    { untilTime?: string; untilScn?: number; untilRestorePoint?: string };
  /** Session binding populated by SET DBID n; RESTORE ... FROM AUTOBACKUP looks for this database's autobackups. */
  readonly setDbid?:     { value?: number };
  readonly connection?:  { announcedNotStarted: boolean };
  readonly setBackupCopies?: { value?: number };
  readonly setCompressionAlgorithm?: { value?: string };
  readonly setAutobackupFormat?: { value?: string };
  readonly setEcho?: { value: boolean };
  readonly setNumberWidth?: { value: number };
  readonly setCommandId?: (id: string) => void;
  readonly targetConnected?: boolean;
  readonly runBlock?: (lines: string[], scriptName?: string) => Result<string[], RmanError>;
  readonly failures?: FailureSessionState;
  readonly ask?: (question: DeletionPreview) => void;
  readonly owedAutobackup?: { job?: RmanJob };
  readonly recoveryCatalog?: RecoveryCatalog | null;
  readonly auxiliary?: IRmanOracleContext | null;
  readonly auxiliaryConnected?: boolean;
  /** True when the BACKUP statement named its own type (AS BACKUPSET, AS COMPRESSED BACKUPSET, AS COPY). */
  readonly explicitBackupType?: boolean;
}

export interface IRmanCommand<T = void> {
  readonly name: string;
  execute(args: string[], cmdCtx: RmanCommandContext): Result<T, RmanError>;
}
