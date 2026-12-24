/**
 * TerminalSshInteractionHandler — Adapter that bridges ISshInteractionHandler
 * to a terminal-style I/O surface.
 *
 * The handler is intentionally decoupled from any concrete TerminalSession.
 * The caller must provide a small ITerminalIO surface (writeLine + a way to
 * collect a single input). This keeps the SSH layer independent from the UI
 * stack while still letting LinuxTerminalSession plug in via a thin wrapper.
 *
 * Reference: DESIGN-SSH-SFTP.md section 6.
 */

import { OPENSSH_PASSWORD_RETRY_NOTICE } from '../auth/ClientUserauth';
import {
  hostKeyFingerprint,
  hostKeyNo,
  hostKeyYes,
  type HostKeyResponse,
  type ISshInteractionHandler,
  type SshConnectionInfo,
} from './ISshInteractionHandler';

/**
 * Minimal terminal contract the handler depends on. A LinuxTerminalSession
 * adapter implements this by forwarding to addLine() and collecting input
 * via its existing inputMode pipeline.
 */
export interface ITerminalIO {
  writeLine(text: string, type?: 'normal' | 'warning' | 'info' | 'prompt'): void;
  /**
   * Display a prompt and resolve with the user's answer.
   * `secret = true` instructs the UI to mask input (password mode).
   */
  readInput(prompt: string, secret: boolean): Promise<string>;
}

export class TerminalSshInteractionHandler implements ISshInteractionHandler {
  constructor(private readonly io: ITerminalIO, private readonly quiet: boolean = false) {}

  async promptHostKeyConfirmation(
    host: string,
    fingerprint: string,
    keyType: string,
  ): Promise<HostKeyResponse> {
    this.io.writeLine(
      `The authenticity of host '${host} (${host})' can't be established.`,
    );
    this.io.writeLine(`${keyType} key fingerprint is ${fingerprint}.`);
    this.io.writeLine(
      `This key is not known by any other names`,
    );
    const answer = (
      await this.io.readInput(
        `Are you sure you want to continue connecting (yes/no/[fingerprint])? `,
        false,
      )
    ).trim();
    const lowered = answer.toLowerCase();
    if (lowered === 'yes' || lowered === 'y') return hostKeyYes();
    if (lowered === 'no' || lowered === 'n' || lowered === '') return hostKeyNo();
    // Anything else is interpreted as a fingerprint to compare against.
    return hostKeyFingerprint(answer);
  }

  async promptPassword(user: string, host: string): Promise<string> {
    return this.io.readInput(`${user}@${host}'s password: `, true);
  }

  promptKeyboardInteractive(prompt: string, echo: boolean): Promise<string> {
    return this.io.readInput(prompt, !echo);
  }

  promptPassphrase(prompt: string): Promise<string> {
    return this.io.readInput(prompt, true);
  }

  showWarning(message: string): void {
    if (this.quiet) return;
    for (const line of message.split('\n')) {
      this.io.writeLine(line, 'warning');
    }
  }

  showInfo(message: string): void {
    if (this.quiet) return;
    this.io.writeLine(message, 'info');
  }

  // Connection details are shown via MOTD and lastlog in the caller;
  // printing a separate "Connected to…" line here would not match real OpenSSH.
  onConnected(_info: SshConnectionInfo): void {}

  /**
   * Mirror OpenSSH between two password prompts. The line is intentionally
   * not styled as an error: real openssh writes it as a regular warning so
   * the terminal pager / scrollback colors stay neutral.
   */
  showAuthFailure(_user: string, _host: string): void {
    this.io.writeLine(OPENSSH_PASSWORD_RETRY_NOTICE, 'warning');
  }
}

/**
 * Convenience factory: build an ITerminalIO surface from an object that
 * already exposes the addLine() / readInput primitives. Callers can also
 * pass any other shim that conforms to ITerminalIO.
 */
export const createTerminalIO = (
  writeLine: ITerminalIO['writeLine'],
  readInput: ITerminalIO['readInput'],
): ITerminalIO => ({ writeLine, readInput });
