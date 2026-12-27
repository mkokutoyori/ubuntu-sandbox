/**
 * WindowsEventLogProjection — reactive bridge from Windows service-lifecycle
 * events to the System event log.
 *
 * `WindowsServiceManager` announces every start/stop on the bus instead of
 * journaling them itself. This projection subscribes and writes the faithful
 * Service Control Manager event 7036 ("The X service entered the running /
 * stopped state.") into the System log — the audit trail `Get-EventLog
 * System` and `wevtutil` show.
 */

import { nanosecondStamp } from './eventlog/NanosecondStamp';
import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import { WIN32_MESSAGES } from './Win32Messages';
import { logonFailureCode } from './LogonFailureCode';
import type { WindowsAuditPolicy } from './WindowsAuditPolicy';
import type {
  WindowsServiceEventPayload, WindowsServiceControlSentPayload, WindowsServiceCrashedPayload, WindowsServiceStartFailedPayload, WindowsSystemTimeChangedPayload,
  WindowsServiceCreatedPayload, WindowsServiceStartTypeChangedPayload, WindowsLogonFailureCause,
} from './events';

/** SCM event ID for a service state transition (System log). */
const SCM_STATE_CHANGE = 7036;
const SCM_CONTROL_SENT = 7035;
const KERNEL_TIME_CHANGED = 1;
/** SCM event ID for an unexpected service termination (System log). */
const SCM_UNEXPECTED_TERMINATION = 7034;
/** SCM event ID announcing the corrective action about to be taken (System log). */
const SCM_RECOVERY_ACTION = 7031;
const RECOVERY_ACTION_TEXT = { restart: 'Restart the service', run: 'Run the configured recovery program', reboot: 'Reboot the computer' } as const;
const SCM_START_FAILED = 7000;
const SCM_LOGON_FAILED = 7038;
const SCM_LOGON_TYPE_REFUSED = 7041;

function serviceLogonFailure(service: string, account: string, cause: WindowsLogonFailureCause): string {
  const opening = `The ${service} service was unable to log on as ${account} with the currently configured password due to the following error: \n`;
  if (cause !== 'logon-type') {
    return `${opening}${WIN32_MESSAGES.get(logonFailureCode(cause))}\n\nTo ensure that the service is configured properly, use the Services snap-in in Microsoft Management Console (MMC).`;
  }
  return `${opening}Logon failure: the user has not been granted the requested logon type at this computer.\n\nService: ${service} \nDomain and account: ${account}\n\n`
    + 'This service account does not have the required user right "Log on as a service."\n\nUser Action\n\n'
    + 'Assign "Log on as a service" to the service account on this computer. You can use Local Security Settings (Secpol.msc) to do this. '
    + 'If this computer is a node in a cluster, check that this user right is assigned to the Cluster service account on all nodes in the cluster.\n\n'
    + 'If you have already assigned this user right to the service account, and the user right appears to be removed, check with your domain administrator '
    + 'to find out if a Group Policy object associated with this node might be removing the right.';
}
const SCM_START_TYPE_CHANGED = 7040;

const START_TYPE_WORDS: Readonly<Record<string, string>> = {
  Automatic: 'auto start', AutomaticDelayedStart: 'auto start', Manual: 'demand start', Disabled: 'disabled',
  Boot: 'boot start', System: 'system start',
};
/** SCM event ID for a new service installed in the system (System log). */
const SCM_SERVICE_INSTALLED = 7045;
/** Windows Filtering Platform — packet blocked (Security log). */
const WFP_PACKET_BLOCKED = 5152;
/** Inbound connection allowed (Security log). */
const WFP_CONNECTION_ALLOWED = 5156;

/** The slice of the event-log provider this projection writes through. */
export interface WindowsEventLogSink {
  writeEventLog(
    logName: string, source: string, eventId: number,
    entryType: 'Information' | 'Warning' | 'Error' | 'SuccessAudit' | 'FailureAudit',
    message: string,
    data?: Record<string, string>,
    userSid?: string,
  ): string;
}

export class WindowsEventLogProjection {
  private readonly subscriptions: Unsubscribe[] = [];

  constructor(
    bus: IEventBus,
    private readonly sink: WindowsEventLogSink,
    private readonly deviceId: string,
    private readonly auditPolicy?: WindowsAuditPolicy,
    private readonly requesterSid?: () => string | undefined,
  ) {
    this.subscriptions.push(
      bus.subscribe('windows.service.control-sent', (e) => this.onControlSent(e.payload)),
      bus.subscribe('windows.service.paused', (e) => this.onServiceState(e.payload, 'paused')),
      bus.subscribe('windows.service.resumed', (e) => this.onServiceState(e.payload, 'running')),
      bus.subscribe('windows.system.time-changed', (e) => this.onSystemTimeChanged(e.payload)),
      bus.subscribe('windows.service.started', (e) => this.onService(e.payload)),
      bus.subscribe('windows.service.stopped', (e) => this.onService(e.payload)),
      bus.subscribe('windows.service.start-failed', (e) => this.onServiceStartFailed(e.payload)),
      bus.subscribe('windows.service.crashed', (e) => this.onServiceCrashed(e.payload)),
      bus.subscribe('windows.service.created', (e) => this.onServiceCreated(e.payload)),
      bus.subscribe('windows.service.start-type-changed', (e) => this.onStartTypeChanged(e.payload)),
      bus.subscribe('tcp.connection.opened', (e) => this.onTcpAccepted(e.payload)),
      bus.subscribe('windows.firewall.drop', (e) => this.onFirewallDrop(e.payload)),
      bus.subscribe('dhcp.lease.granted', (e) => this.onDhcpGranted(e.payload)),
    );
  }

  private gated(subcategory: string, kind: 'success' | 'failure'): boolean {
    return this.auditPolicy ? this.auditPolicy.isEnabled(subcategory, kind) : true;
  }

  private onDhcpGranted(p: {
    deviceId: string; iface?: string; ip?: string; leaseTimeSec?: number;
  }): void {
    if (p.deviceId !== this.deviceId) return;
    this.sink.writeEventLog(
      'System', 'Dhcp-Client', 50036, 'Information',
      `Your computer was successfully assigned an address from the DHCP server, and the address is ${p.ip ?? '?'}. Lease time: ${p.leaseTimeSec ?? 0}s.`,
    );
  }

  private onTcpAccepted(p: {
    deviceId: string; remoteIp: string; remotePort: number;
    localIp: string; localPort: number; passive: boolean;
  }): void {
    if (p.deviceId !== this.deviceId) return;
    if (!p.passive) return;
    if (!this.gated('Filtering Platform Connection', 'success')) return;
    this.sink.writeEventLog(
      'Security', 'Microsoft-Windows-Security-Auditing',
      WFP_CONNECTION_ALLOWED, 'SuccessAudit',
      `The Windows Filtering Platform has permitted a connection. ` +
      `Source: ${p.remoteIp}:${p.remotePort}, Destination: ${p.localIp}:${p.localPort}.`,
    );
  }

  private onFirewallDrop(p: {
    deviceId: string; ruleName: string;
    sourceIp: string; sourcePort: number;
    destinationIp: string; destinationPort: number;
    protocol: string; direction: 'Inbound' | 'Outbound';
  }): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Filtering Platform Packet Drop', 'failure')) return;
    this.sink.writeEventLog(
      'Security', 'Microsoft-Windows-Security-Auditing',
      WFP_PACKET_BLOCKED, 'FailureAudit',
      `The Windows Filtering Platform has blocked a packet. ` +
      `Direction: ${p.direction}, Protocol: ${p.protocol}, ` +
      `Source: ${p.sourceIp}:${p.sourcePort}, Destination: ${p.destinationIp}:${p.destinationPort}, ` +
      `Filter: ${p.ruleName}.`,
    );
  }

  /** Detach every subscription — call before discarding the projection. */
  dispose(): void {
    for (const off of this.subscriptions) off();
    this.subscriptions.length = 0;
  }

  private onSystemTimeChanged(p: WindowsSystemTimeChangedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.sink.writeEventLog(
      'System', 'Microsoft-Windows-Kernel-General', KERNEL_TIME_CHANGED, 'Information',
      `The system time has changed to ${nanosecondStamp(p.newMs)} from ${nanosecondStamp(p.previousMs)}.\n\n`
      + `Change Reason: An application or system component changed the time.\nProcess: '${p.processName}' (PID ${p.processId}).`,
      {
        NewTime: nanosecondStamp(p.newMs), OldTime: nanosecondStamp(p.previousMs),
        Reason: 'An application or system component changed the time.', ProcessName: p.processName, ProcessID: String(p.processId),
      },
    );
  }

  private onControlSent(p: WindowsServiceControlSentPayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.sink.writeEventLog(
      'System', 'Service Control Manager', SCM_CONTROL_SENT, 'Information',
      `The ${p.displayName} service was successfully sent a ${p.control} control.`,
      undefined, this.requesterSid?.(),
    );
  }

  private onServiceState(p: WindowsServiceEventPayload, state: 'paused' | 'running'): void {
    if (p.deviceId !== this.deviceId) return;
    this.sink.writeEventLog('System', 'Service Control Manager', SCM_STATE_CHANGE, 'Information',
      `The ${p.displayName} service entered the ${state} state.`);
  }

  private onService(p: WindowsServiceEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.sink.writeEventLog(
      'System',
      'Service Control Manager',
      SCM_STATE_CHANGE,
      'Information',
      `The ${p.displayName} service entered the ${p.running ? 'running' : 'stopped'} state.`,
    );
  }

  private onStartTypeChanged(p: WindowsServiceStartTypeChangedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const from = START_TYPE_WORDS[p.previous] ?? p.previous;
    const to = START_TYPE_WORDS[p.current] ?? p.current;
    if (from === to) return;
    this.sink.writeEventLog(
      'System', 'Service Control Manager', SCM_START_TYPE_CHANGED, 'Information',
      `The start type of the ${p.displayName} service was changed from ${from} to ${to}.`,
      { param1: p.displayName, param2: from, param3: to },
      this.requesterSid?.(),
    );
  }

  private onServiceStartFailed(p: WindowsServiceStartFailedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (p.logon !== undefined) {
      this.sink.writeEventLog(
        'System', 'Service Control Manager', p.logon.cause === 'logon-type' ? SCM_LOGON_TYPE_REFUSED : SCM_LOGON_FAILED, 'Error',
        serviceLogonFailure(p.serviceName, p.logon.account, p.logon.cause),
      );
    }
    this.sink.writeEventLog(
      'System', 'Service Control Manager', SCM_START_FAILED, 'Error',
      `The ${p.displayName} service failed to start due to the following error: \n${p.reason}`,
    );
  }

  private onServiceCrashed(p: WindowsServiceCrashedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.sink.writeEventLog(
      'System',
      'Service Control Manager',
      p.recovery === undefined ? SCM_UNEXPECTED_TERMINATION : SCM_RECOVERY_ACTION,
      'Error',
      p.recovery === undefined
        ? `The ${p.displayName} service terminated unexpectedly.  It has done this ${p.failureCount} time(s).`
        : `The ${p.displayName} service terminated unexpectedly.  It has done this ${p.failureCount} time(s).  `
          + `The following corrective action will be taken in ${p.recovery.delayMs} milliseconds: ${RECOVERY_ACTION_TEXT[p.recovery.action]}.`,
    );
  }

  private onServiceCreated(p: WindowsServiceCreatedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.sink.writeEventLog(
      'System',
      'Service Control Manager',
      SCM_SERVICE_INSTALLED,
      'Information',
      `A service was installed in the system.\n\n` +
      `Service Name:  ${p.serviceName}\n` +
      `Service File Name:  ${p.binaryPath}\n` +
      `Service Type:  user mode service\n` +
      `Service Start Type:  ${START_TYPE_WORDS[p.startType] ?? p.startType}\n` +
      `Service Account:  ${p.account}`,
      // L'ordre compte : un script lit `Data[0]` pour le nom du service,
      // `Data[1]` pour le binaire. 7045 est le premier événement qu'on
      // regarde quand un service inconnu apparaît, et un message en
      // texte libre ne se dépouille pas.
      {
        ServiceName: p.serviceName,
        ImagePath: p.binaryPath,
        ServiceType: 'user mode service',
        StartType: START_TYPE_WORDS[p.startType] ?? p.startType,
        AccountName: p.account,
      },
      this.requesterSid?.(),
    );
  }
}
