import type { CompletionItem } from '@/terminal/completion/sql/types';
/**
 * SSH channel interfaces — Composite/Template Method base contracts.
 *
 * Reference: DESIGN-SSH-SFTP.md section 7.
 */

import type { EditorKeyInput } from '@/network/devices/linux/editors/EditorKeyInput';
import type { EditorView } from '@/network/devices/linux/editors/EditorView';
import type { SftpWirePacket } from '../sftp/SftpWireCodec';

export type ChannelType = 'shell' | 'exec' | 'sftp';

export interface ISshChannel {
  readonly channelId: number;
  readonly type: ChannelType;
  readonly isOpen: boolean;
  open(): void;
  close(): void;
  /** Returns an unsubscribe handle. */
  onClose(handler: () => void): () => void;
}

export interface ExecWrite {
  readonly fd: 1 | 2;
  readonly text: string;
}

export function execTerminalText(result: ExecResult): string {
  if (result.unshownStdout !== undefined) return result.unshownStdout.replace(/^\n/, '');
  return (result.written ?? [{ fd: 1, text: result.stdout }, { fd: 2, text: result.stderr }]).map(({ text }) => text).join('');
}

export interface ExecResult {
  readonly clientNotices?: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
  readonly unshownStdout?: string;
  readonly written?: readonly ExecWrite[];
  /**
   * The remote's prompt after this line ran, when the server publishes
   * one. Lets a client render the vendor's real prompt (`R1(config)#`,
   * `C:\Users\User>`) instead of guessing
   * (docs/PRD-SSH-Unification.md §3.1).
   */
  readonly prompt?: string;
  /**
   * True while a sub-shell (SQL*Plus, PowerShell, a future psql) owns
   * the channel's input on the server side. A client MUST NOT treat
   * `exit` as "close the SSH session" while this holds — the line
   * belongs to the nested interpreter, which pops itself
   * (docs/PRD-SSH-Unification.md §4bis B2).
   */
  readonly nested?: boolean;
  readonly nestedCompletion?: 'readline' | 'cycling' | null;
  /** The remote asked the client to wipe the screen (`cls`, `clear`). */
  readonly clearScreen?: boolean;
  /**
   * The remote's shell is waiting on one value — typically the password
   * for an `ssh` it started itself. The client collects it and answers
   * with {@link ISshShellChannel.provideInput}.
   */
  readonly pendingInput?: { kind: 'password' | 'text'; promptText: string };
  /**
   * The remote logged the session out on this line, using its own exit
   * word (`quit` at VRP user-view, `exit` on cmd). The client tears the
   * session down instead of matching exit words itself.
   */
  readonly sessionEnded?: boolean;
}

export interface ISshShellChannel extends ISshChannel {
  readonly type: 'shell';
  resize(cols: number, rows: number): void;
  send(data: string): void;
  onData(handler: (data: string) => void): () => void;
  initialMotd?(): string | null;
  untilQuiet?(): Promise<void>;
  takeUnclaimedOutput?(): string;
  loginShellKind?(): string | null;
  remoteExitStatus?(): number | null;
  /**
   * Dispatch a single line of shell input to the server's persistent
   * shell session for this channel. Resolves with the captured output.
   * Server-side state (cwd, env) is preserved between calls. When the
   * line starts a real-time streaming job server-side (e.g. `ping`),
   * interim output arrives via `onData` before this promise resolves —
   * it only resolves once the job completes or is interrupted.
   */
  runLine(line: string): Promise<ExecResult>;
  /**
   * Ask the remote for Tab-completion candidates for a partial line.
   * Answered by the server's own shell, so the candidates reflect the
   * remote's commands, filesystem and CLI mode — never the client's.
   * Resolves to an empty list when the remote offers nothing
   * (docs/PRD-SSH-Unification.md §4bis B1).
   */
  complete(line: string, cursor?: number): Promise<string[]>;
  lastCompletionDetail?(): { readonly items: readonly CompletionItem[]; readonly start: number; readonly end: number } | null;
  /** Answer a challenge the remote raised through `ExecResult.pendingInput`. */
  provideInput(value: string): Promise<ExecResult>;
  /** True when the remote treats `?` as a help key (network CLI). */
  supportsInlineHelp(): boolean;
  /**
   * The remote's prompt as published when the channel opened, before a
   * single line ran — a vendor CLI shows `R1>` from the moment the
   * client lands (docs/PRD-SSH-Unification.md §4bis B4). Null when the
   * remote published none.
   */
  initialPrompt(): string | null;
  /**
   * True when the remote is a POSIX shell, which settles the behaviours
   * a client would otherwise assume: Ctrl+D is EOF, `clear` wipes the
   * screen. A cmd.exe remote ignores Ctrl+D and does not know `clear`;
   * on a vendor CLI `clear` is a real command.
   */
  isPosixShell(): boolean;
  /**
   * Ask the remote to open an editor for `commandLine`. Resolves with
   * the first screen when it did, or null when the line opens none (a
   * different command, or a remote with no editor engines). The engine
   * runs where the file is (docs/PRD-SSH-Unification.md §4bis B3).
   */
  openEditor(commandLine: string): Promise<EditorView | null>;
  /** Feed one keystroke to the open editor and get the fresh screen. */
  sendEditorKey(key: EditorKeyInput): Promise<EditorView | null>;
  /** Clipboard paste into the open editor. */
  pasteIntoEditor(text: string): Promise<EditorView | null>;
  clickEditor(row: number, col: number): Promise<EditorView | null>;
  /** Mouse-wheel scroll inside the open editor. */
  scrollEditor(up: boolean, count: number): Promise<EditorView | null>;
  /** A screen the server pushed on its own, after a window-change reflowed the editor. */
  onEditorView(handler: (view: EditorView) => void): () => void;
  /** Abandon the editor session without waiting for its own exit key. */
  closeEditor(): void;
  /**
   * Send a signal to the channel's currently-running foreground job
   * (Ctrl+C ⇒ 'SIGINT'). No-op server-side if nothing is running.
   */
  sendSignal(signal: 'SIGINT'): void;
}

export interface ExecChannelOptions {
  readonly environment?: ReadonlyMap<string, string>;
  readonly pty?: { readonly term: string; readonly columns: number; readonly rows: number };
  readonly forwardAgent?: boolean;
  readonly stdin?: string;
  readonly loginShell?: boolean;
  readonly answer?: (shown: string) => string | null | Promise<string | null>;
}

export interface ISshExecChannel extends ISshChannel {
  readonly type: 'exec';
  execute(): Promise<ExecResult>;
  run(): ExecResult | null;
  readonly stdout: string;
  readonly exitCode: number;
}

export interface ISshSftpChannel extends ISshChannel {
  readonly type: 'sftp';
  exchange(packet: SftpWirePacket): SftpWirePacket | null;
  readonly protocolVersion: number;
  readonly serverExtensions: ReadonlyMap<string, string>;
  readonly remoteStderr: string;
  readonly oversizedMessage: number | null;
  accepted(): Promise<boolean>;
}
