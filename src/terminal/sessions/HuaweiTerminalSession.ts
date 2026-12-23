/**
 * HuaweiTerminalSession — Huawei VRP terminal model.
 *
 * Defines which Huawei VRP commands require interactive prompts
 * (save configuration, reset saved-configuration, reboot, etc.)
 * via buildInteractiveFlow() → InteractiveFlowEngine.
 */

import { opensStelnetClient } from '@/network/devices/shells/HuaweiVRPShell';
import type { ICLIDevice } from '@/network';
import { VRP_SSH, type SshDialect } from '@/terminal/ssh/sshDialect';
import { CLITerminalSession } from './CLITerminalSession';
import { TerminalTheme, SessionType, withTimeout, DeviceOfflineError } from './TerminalSession';
import type { InteractiveStep } from '@/terminal/core/types';
import { Router } from '@/network/devices/Router';
import { Switch } from '@/network/devices/Switch';
import type { CliLineKind, CliShellSession } from '@/network/devices/shells/vty/CliShellSession';
import { CyclingPolicy, type CompletionPolicy } from '@/terminal/completion';
import type { AsyncJobHandle } from '@/terminal/async';
import type { TerminalDebugSource } from '@/network/devices/diag/DebugBroadcast';
import type { LoggingMonitorSource } from '@/network/devices/inspection/config/LoggingConfig';
import { embeddedCaptureOf } from '@/network/capture/embeddedCaptureOf';
import type { FrameSource } from '@/network/hardware/PortTap';
import { huaweiCaptureHost, parseCapturePacket, captureBanner, captureTrailer, packetBlock } from '@/network/devices/shells/huawei/CapturePacket';
import { VRP_TELNET, type TelnetDialect } from '@/terminal/subshells/telnetDialect';

const HUAWEI_THEME: TerminalTheme = {
  sessionType: 'huawei',
  backgroundColor: '#1a1a2e',
  textColor: '#67e8f9',     // cyan-300
  errorColor: '#f87171',    // red-400
  promptColor: '#67e8f9',
  fontFamily: "monospace",
  infoBarBg: '#0f0f1e',
  infoBarText: '#0891b2',   // cyan-600
  infoBarBorder: 'rgba(8,145,178,0.5)',
  bootColor: '#06b6d4',     // cyan-500
  pagerColor: '#facc15',    // yellow-400
};

const CAPTURE_POLL_MS = 50;

export class HuaweiTerminalSession extends CLITerminalSession {
  /** Per-terminal vty session — same model as CiscoTerminalSession (§5.1). */
  vty: CliShellSession | null = null;

  constructor(id: string, device: ICLIDevice) {
    super(id, device);
    if (device instanceof Router || device instanceof Switch) {
      this.vty = device.openVtySession();
      this.registerTearDown(() => {
        const s = this.vty;
        if (s && (device instanceof Router || device instanceof Switch)) device.closeVtySession(s);
        this.vty = null;
      });
    }
  }

  getSessionType(): SessionType { return 'huawei'; }
  getTheme(): TerminalTheme { return HUAWEI_THEME; }

  /** Real VRP cycles ambiguous candidates on repeated Tab (unlike IOS). */
  protected override completionPolicy(): CompletionPolicy {
    return new CyclingPolicy();
  }

  /**
   * `?` inline help must read the vty's own swapped-in mode, exactly like
   * Tab completion and the prompt already do — otherwise, right after
   * entering `system-view`, `interface ?` falls back to the device's
   * shared (pre-swap) state and wrongly answers "Unrecognized command"
   * even though the vty's own mode is correct and Tab-completion on the
   * exact same input works.
   */
  protected override resolveCliHelp(currentInput: string): string {
    const dev = this.device;
    if (this.vty && (dev instanceof Router || dev instanceof Switch)) {
      return dev.cliHelpForVty(currentInput, this.vty);
    }
    return super.resolveCliHelp(currentInput);
  }

  protected override resolveCliTabCandidates(input: string): string[] {
    const dev = this.device;
    if (this.vty && (dev instanceof Router || dev instanceof Switch)) {
      return dev.cliTabCandidatesForVty(input, this.vty);
    }
    return super.resolveCliTabCandidates(input);
  }

  protected override sshInteractiveVerbs(): string[] { return ['ssh', 'stelnet']; }

  protected override sshInteractiveModeAllowed(clientLine: string): boolean {
    return (this.vty?.state.mode === 'system' && opensStelnetClient(clientLine)) || super.sshInteractiveModeAllowed(clientLine);
  }

  protected override onLineAssigned(kind: CliLineKind, index: number, recordId: string): void {
    this.vty?.assignLine(kind, index, recordId);
  }

  protected override async executeOnDevice(
    command: string,
    timeoutMs?: number,
  ): Promise<string> {
    const dev = this.device;
    if (!dev.getIsPoweredOn()) throw new DeviceOfflineError(dev.getName());
    if (this.vty && (dev instanceof Router || dev instanceof Switch)) {
      const p = dev.executeCommandInVty(command, this.vty);
      return timeoutMs != null ? withTimeout(p, timeoutMs) : p;
    }
    return super.executeOnDevice(command, timeoutMs);
  }

  override updatePrompt(): void {
    const dev = this.device;
    if (this.vty && (dev instanceof Router || dev instanceof Switch)) {
      this.prompt = dev.getPromptForVty(this.vty);
    } else {
      this.prompt = this.cliDevice.getPrompt();
    }
    this.notify();
  }

  /**
   * Effective `screen-length` of this vty (terminal_gap.md §5.3).
   * `screen-length 0` / `screen-length disable` returns 0 → pager off.
   */
  protected override getPageSize(): number {
    return this.vty?.state.terminalLength ?? 24;
  }

  protected getDefaultPrompt(): string {
    return `<${this.device.getHostname()}>`;
  }

  protected getCtrlZCommand(): string { return 'return'; }
  protected getPagerIndicator(): string { return '  ---- More ----'; }

  protected getTelnetDialect(): TelnetDialect { return VRP_TELNET; }

  protected getSshDialect(): SshDialect { return VRP_SSH; }

  protected isTopLevelExit(line: string): boolean {
    const w = line.trim().toLowerCase();
    if (w === 'logout') return true;
    if (w !== 'quit') return false;
    const mode = this.vty?.state.mode;
    return mode === 'user' || mode === 'user-view';
  }

  getInfoBarContent() {
    const deviceType = this.device.getType();
    const isSwitch = deviceType.includes('switch');
    return {
      left: `${this.device.getHostname()} — ${isSwitch ? 'S5720 Switch' : 'AR2220 Router'}`,
      right: '? = help | Tab = complete',
    };
  }

  protected getFallbackBootLines(): string[] {
    const hostname = this.device.getHostname();
    return [
      '',
      'Huawei Versatile Routing Platform Software',
      `VRP (R) software, Version 8.180 (${hostname} V800R021C10SPC100)`,
      'Copyright (C) 2000-2025 HUAWEI TECH CO., LTD.',
      '',
      `HUAWEI ${hostname} uplink board starts...`,
      'Loading system software...',
      'System software loaded successfully.',
      '',
      `Info: ${hostname} system is ready.`,
      '',
    ];
  }

  // Interactive commands (save / reset saved-configuration / reboot) are
  // declared by the VRP shells themselves (huaweiInteractionPlanFor) —
  // the generic planner-driven buildInteractiveFlow in CLITerminalSession
  // renders them. Nothing vendor-specific remains here.

  private debugJob: AsyncJobHandle | null = null;
  private debugUnsubscribe: (() => void) | null = null;
  private monitorJob: AsyncJobHandle | null = null;
  private monitorUnsubscribe: (() => void) | null = null;

  protected override afterCommandExecuted(_command: string): void {
    this.reconcileDebugSubscription();
    this.reconcileTerminalMonitor();
  }

  private captureSerial = 0;

  protected override tryInterceptAsyncCommand(command: string): boolean {
    const words = command.trim().split(/\s+/);
    if (words[0] !== 'capture-packet' || this.hasForegroundAsyncJob) return false;
    const host = huaweiCaptureHost(() => this.device);
    const parsed = parseCapturePacket(words.slice(1), command.trim(), host);
    if (!parsed.ok) return false;
    const plan = parsed.plan;
    const service = embeddedCaptureOf(this.device as unknown as FrameSource);
    const name = `vrp-capture-${++this.captureSerial}`;
    const buffer = service.defineBuffer(name);
    buffer.circular = true;
    buffer.maxElementBytes = plan.packetLength;
    if (plan.aclRef !== null) buffer.filter = { label: `acl ${plan.aclRef}`, matches: host.filterFor(plan.aclRef) };
    service.definePoint(name, 'ip cef', plan.iface, 'both');
    service.associate(name, name);
    const job = this.startAsyncCommand({
      mode: 'foreground',
      kind: 'streaming',
      command,
      run: async (ctx) => {
        service.start(name);
        ctx.sink.line(captureBanner(plan));
        let shown = 0;
        let elapsed = 0;
        const flush = (): void => {
          while (shown < buffer.frames.length && (plan.packetNumber === null || shown < plan.packetNumber)) {
            for (const line of packetBlock(shown + 1, buffer.frames[shown].frame)) ctx.sink.line(line);
            shown++;
          }
        };
        try {
          while (!ctx.cancelled()
            && (plan.packetNumber === null || shown < plan.packetNumber)
            && (plan.timeoutSeconds === null || elapsed < plan.timeoutSeconds * 1000)) {
            await ctx.delay(CAPTURE_POLL_MS);
            elapsed += CAPTURE_POLL_MS;
            flush();
          }
        } finally {
          if (service.point(name)?.active) service.stop(name);
          service.removePoint(name);
          service.removeBuffer(name);
        }
        ctx.sink.line(captureTrailer(shown));
      },
      onInterrupt: (ctx) => ctx.sink.line(captureTrailer(buffer.frames.length)),
    });
    return job !== null;
  }

  private reconcileTerminalMonitor(): void {
    const on = this.vty?.state.terminalMonitor ?? false;
    if (!on && !this.monitorJob) return;
    const src = (this.device as unknown as { getLoggingConfig?: () => LoggingMonitorSource | null }).getLoggingConfig?.();
    if (on && src && !this.monitorJob) {
      this.startMonitorSubscription(src);
    } else if ((!on || !src) && this.monitorJob) {
      this.monitorJob.cancel();
      this.monitorJob = null;
    }
  }

  private startMonitorSubscription(src: LoggingMonitorSource): void {
    this.monitorJob = this.startAsyncCommand({
      mode: 'background',
      kind: 'subscription',
      command: 'terminal monitor',
      label: 'syslog monitor',
      run: (ctx) => new Promise<void>((resolve) => {
        if (ctx.cancelled()) { resolve(); return; }
        this.monitorUnsubscribe = src.subscribeMonitor((line) => ctx.sink.line(line));
        ctx.onCancel(() => {
          this.monitorUnsubscribe?.();
          this.monitorUnsubscribe = null;
          resolve();
        });
      }),
    });
  }

  private reconcileDebugSubscription(): void {
    const svc = (this.device as unknown as { getHuaweiDebugService?: () => TerminalDebugSource }).getHuaweiDebugService?.();
    if (!svc) return;
    const wantSubscription = svc.hasAnyFlag() && (this.vty?.state.terminalDebugging ?? false);
    if (wantSubscription && !this.debugJob) {
      this.startDebugSubscription(svc);
    } else if (!wantSubscription && this.debugJob) {
      this.debugJob.cancel();
      this.debugJob = null;
    }
  }

  private startDebugSubscription(svc: TerminalDebugSource): void {
    this.debugJob = this.startAsyncCommand({
      mode: 'background',
      kind: 'subscription',
      command: 'terminal debugging',
      label: 'VRP debug output',
      run: (ctx) => new Promise<void>((resolve) => {
        if (ctx.cancelled()) { resolve(); return; }
        this.debugUnsubscribe = svc.subscribe((line) => ctx.sink.line(line));
        ctx.onCancel(() => {
          this.debugUnsubscribe?.();
          this.debugUnsubscribe = null;
          resolve();
        });
      }),
    });
  }
}
