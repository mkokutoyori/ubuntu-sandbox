import type { ICLIDevice } from '@/network';
import { IOS_SSH, type SshDialect } from '@/terminal/ssh/sshDialect';
import type { CommandInteractionPlan } from '@/shell/interaction/CommandInteraction';
import { toInteractiveSteps } from '../flows/planAdapter';
import { CLITerminalSession } from './CLITerminalSession';
import { TerminalTheme, SessionType } from './TerminalSession';
import { IOS_TELNET, type TelnetDialect } from '@/terminal/subshells/telnetDialect';

interface SerialLoginShell {
  serialLoginPlan(): CommandInteractionPlan | null;
  closesSession(line: string): boolean;
  consoleIdleMs(): number;
  consoleIdled(): boolean;
}

const ASA_THEME: TerminalTheme = {
  sessionType: 'cisco',
  backgroundColor: '#1e1e1e',
  textColor: '#4ade80',
  errorColor: '#f87171',
  promptColor: '#4ade80',
  fontFamily: 'monospace',
  infoBarBg: '#111827',
  infoBarText: '#22c55e',
  infoBarBorder: 'rgba(34,197,94,0.5)',
  bootColor: '#16a34a',
  pagerColor: '#facc15',
};

export class AsaTerminalSession extends CLITerminalSession {
  constructor(id: string, device: ICLIDevice) {
    super(id, device);
  }

  override platformLabel(): string { return 'Cisco ASA'; }

  getSessionType(): SessionType { return 'cisco'; }
  getTheme(): TerminalTheme { return ASA_THEME; }

  protected getDefaultPrompt(): string {
    return `${this.device.getHostname()}>`;
  }

  protected override getPageSize(): number { return (this.asaShell() as { pageLines?: () => number } | undefined)?.pageLines?.() ?? 24; }

  protected getCtrlZCommand(): string { return 'end'; }
  protected getPagerIndicator(): string { return '<--- More --->'; }

  protected getTelnetDialect(): TelnetDialect { return IOS_TELNET; }

  protected getSshDialect(): SshDialect { return IOS_SSH; }

  protected isTopLevelExit(line: string): boolean {
    const word = line.trim().toLowerCase();
    return word === 'logout' || word === 'quit';
  }

  private serialGatePassed = true;

  override async init(): Promise<void> {
    await super.init();
    this.startConsoleLogging();
    this.askForSerialLogin();
  }

  private asaShell(): SerialLoginShell | undefined {
    return (this.device as { getShell?: () => SerialLoginShell }).getShell?.();
  }

  private askForSerialLogin(): void {
    const plan = this.asaShell()?.serialLoginPlan() ?? null;
    this.serialGatePassed = plan === null;
    if (plan !== null) this.startFlowFromSteps(toInteractiveSteps(plan), '', undefined, { authGate: true });
  }

  protected override restartAuthGate(): void { this.askForSerialLogin(); }

  protected override onFlowComplete(): void {
    super.onFlowComplete();
    if (this.lastFlowWasAuthGate) this.serialGatePassed = true;
    this.watchIdleness();
    this.updatePrompt();
  }

  protected override async executeOnDevice(...args: Parameters<CLITerminalSession['executeOnDevice']>): Promise<string> {
    const leaves = this.serialGatePassed && this.asaShell()?.closesSession(args[0]) === true;
    const output = await super.executeOnDevice(...args);
    if (leaves) this.askForSerialLogin();
    this.watchIdleness();
    return output;
  }

  private watchIdleness(): void {
    const shell = this.asaShell();
    if (shell?.consoleIdleMs === undefined) return;
    this.armIdleTimer(shell.consoleIdleMs(), () => {
      if (shell.consoleIdled()) this.askForSerialLogin();
      this.updatePrompt();
    });
  }

  getInfoBarContent() {
    return {
      left: `${this.device.getHostname()} — Cisco ASA 5506-X`,
      right: '? = help | Tab = complete',
    };
  }

  protected getFallbackBootLines(): string[] {
    return [
      '',
      'Cisco Adaptive Security Appliance Software',
      'Booting system, please wait...',
      '',
      'Type help or \'?\' for a list of available commands.',
      '',
    ];
  }
}
