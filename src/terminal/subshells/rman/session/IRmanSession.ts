/**
 * IRmanSession — public façade contract.
 */

import type { ChannelSessions } from '../core/channelSessions';
import type { Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { RmanObservable } from '../reactive/RmanSubject';
import type { RmanEvent } from '../core/types';
import type { RmanSessionState } from './types';
import type { RmanCompletionSources } from '../completion/RmanCompleter';
import type { DeletionPreview } from '../commands/DeleteCommand';

export interface IRmanSession {
  readonly events$: RmanObservable<RmanEvent>;
  readonly state:   RmanSessionState;
  readonly usesRecoveryCatalog?: boolean;
  isTargetConnected?(): boolean;
  connect(target?: string): Result<void, RmanError>;
  processLine(line: string): Result<string[], RmanError>;
  parseError?(line: string): RmanError | null;
  deletionPreview?(line: string): Result<DeletionPreview | null, RmanError>;
  recordPrinted?(lines: readonly string[]): void;
  readonly channelSessions?: ChannelSessions;
  blockStatements?(): readonly string[] | null;
  recordTyped?(statement: string | null): void;
  recordPrompt?(blankLines: number): void;
  recordCommandFile?(lines: readonly string[], readToTheEnd: boolean): void;
  launchTarget?(target: string): string;
  takeResyncNotice?(): readonly string[];
  takeSuspendedDeletion?(): DeletionPreview | null;
  getBanner(): string[];
  dispose(): void;
  ownsPendingShutdown?(): boolean;
  wallNow?(atMs?: number): Date;
  completionSources?(): RmanCompletionSources;
  echoesCommands?(): boolean;
  userChannelNames?(): ReadonlyArray<string>;
  automaticChannelCount?(): number;
  continuing?(): boolean;
}
