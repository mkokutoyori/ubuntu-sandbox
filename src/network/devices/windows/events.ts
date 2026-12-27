/**
 * Windows device — reactive event taxonomy.
 *
 * Mirrors the Linux taxonomy: the Windows managers (service controller,
 * account database, process table) publish deviceId-scoped domain events on
 * the central `EventBus` whenever they mutate state. Reactive consumers —
 * the Security / System event-log projections, the socket-table coherence
 * layer — subscribe and keep their derived views coherent.
 *
 * Payloads are plain serialisable records and deliberately carry more
 * context than today's consumers read (`sid`, `displayName`, `logonType`),
 * because an Event Viewer panel, a logon-session tracker or a security
 * dashboard are all natural next consumers of this stream.
 */

// ─── Identity ───────────────────────────────────────────────────────────

export interface WindowsDeviceRef {
  deviceId: string;
}

// ─── Service lifecycle ──────────────────────────────────────────────────

export interface WindowsServiceEventPayload extends WindowsDeviceRef {
  /** Service short name (`sc` key). */
  serviceName: string;
  /** Human-readable display name. */
  displayName: string;
  /** True once the service has entered the running state. */
  running: boolean;
}

export interface WindowsServiceControlSentPayload extends WindowsDeviceRef {
  serviceName: string;
  displayName: string;
  control: 'start' | 'stop' | 'pause' | 'continue';
}

/** A service's hosting process died out from under it (not a graceful stop). */
export interface WindowsServiceStartTypeChangedPayload extends WindowsDeviceRef {
  serviceName: string;
  displayName: string;
  previous: string;
  current: string;
}

export interface WindowsServiceStartFailedPayload extends WindowsDeviceRef {
  serviceName: string;
  displayName: string;
  reason: string;
  logon?: { readonly account: string; readonly cause: WindowsLogonFailureCause };
}

export interface WindowsServiceCrashedPayload extends WindowsDeviceRef {
  serviceName: string;
  displayName: string;
  /** How many times this service has crashed within the current reset window. */
  failureCount: number;
  recovery?: { readonly action: 'restart' | 'run' | 'reboot'; readonly delayMs: number };
}

/** `sc config <name> obj= "<account>"` changed a service's logon account. */
export interface WindowsServiceAccountChangedPayload extends WindowsDeviceRef {
  serviceName: string;
  displayName: string;
  previousAccount: string;
  newAccount: string;
  /** The username that made the change (for 4657 audit attribution). */
  changedBy: string;
}

/** A `run` recovery action (`sc failure ... actions= run/...`) has fired. */
export interface WindowsServiceRecoveryRunPayload extends WindowsDeviceRef {
  serviceName: string;
  command: string;
  /** Failure rank (1 = first failure) that selected this action. */
  rank: number;
}

/** A `reboot` recovery action fired — suppressed in the simulator, logged instead. */
/** A new service was installed (`New-Service` / `sc create`). */
export interface WindowsServiceCreatedPayload extends WindowsDeviceRef {
  serviceName: string;
  displayName: string;
  binaryPath: string;
  account: string;
  startType: string;
  sharedProcess: boolean;
  /** The username that ran the install (for 4697 audit attribution). */
  installedBy: string;
}

// ─── Account lifecycle ──────────────────────────────────────────────────

/** The kind of change applied to a local account. */
export type WindowsAccountChange =
  | 'created' | 'deleted' | 'password-reset' | 'password-changed' | 'enabled' | 'disabled' | 'modified' | 'locked-out' | 'unlocked' | 'renamed';

export interface WindowsAccountChangedPayload extends WindowsDeviceRef {
  account: string;
  change: WindowsAccountChange;
  /** Le compte qui a exécuté la commande (SYSTEM pour un verrouillage). */
  actor?: string;
  previousName?: string;
  /** Les attributs modifiés, pour le 4738. */
  changed?: Record<string, string>;
}

export interface WindowsLogonDetails {
  readonly processId?: string;
  readonly processName?: string;
  readonly logonProcess?: string;
  readonly authenticationPackage?: string;
  readonly lmPackage?: string;
  readonly keyLength?: number;
  readonly workstation?: string;
  readonly ipAddress?: string;
  readonly ipPort?: string;
  readonly validatedElsewhere?: boolean;
}

export const NTLM_NETWORK_LOGON: WindowsLogonDetails = {
  logonProcess: 'NtLmSsp', authenticationPackage: 'NTLM', lmPackage: 'NTLM V2', keyLength: 128,
};

export const KERBEROS_NETWORK_LOGON: WindowsLogonDetails = { logonProcess: 'Kerberos', authenticationPackage: 'Kerberos' };

export type WindowsLogonFailureCause =
  | 'unknown-user' | 'bad-password' | 'disabled' | 'expired' | 'locked'
  | 'logon-hours' | 'workstation' | 'password-expired' | 'logon-type' | 'no-logon-servers';

export interface WindowsLogonEventPayload extends WindowsDeviceRef {
  account: string;
  /** True for a successful authentication, false for a failed one. */
  success: boolean;
  /** Windows logon type (2 = interactive, 3 = network, 8 = network cleartext, 10 = RDP, …). */
  logonType: number;
  details?: WindowsLogonDetails;
  failure?: WindowsLogonFailureCause;
}

export interface WindowsLogoffEventPayload extends WindowsDeviceRef {
  account: string;
  logonId?: string;
  /** Windows logon type of the session that ended (mirrors the 4624 it pairs with). */
  logonType: number;
}

/** `lockWorkstation()`/`unlockWorkstation()` (PRD-Winlogon.md §2.1 P2/P3) — a workstation lock and a password-protected screensaver share this same shape, distinguished only by `origin`. */
export interface WindowsWorkstationLockEventPayload extends WindowsDeviceRef {
  account: string;
  origin: 'user' | 'screensaver';
}

/**
 * A Terminal Services (RDP) session disconnected without an explicit
 * logoff, or reconnected to an existing disconnected session
 * (PRD-Winlogon.md §2.1 P4) — 4779/4778, distinct from 4634 (logoff)
 * because the underlying logon session stays open.
 */
export interface WindowsSessionLinkEventPayload extends WindowsDeviceRef {
  account: string;
  logonType: number;
  sessionName: string | null;
  clientName: string | null;
  clientAddress: string;
}

// ─── Group lifecycle ────────────────────────────────────────────────────

export interface WindowsGroupEventPayload extends WindowsDeviceRef {
  group: string;
  actor?: string;
}

export interface WindowsGroupEnumeratedPayload extends WindowsDeviceRef {
  kind: 'user-groups' | 'group-members';
  target: string;
  actor: string;
  processId: number;
  processName: string;
}

export interface WindowsGroupMemberEventPayload extends WindowsGroupEventPayload {
  member: string;
  /** True when the member was added, false when removed. */
  added: boolean;
}

// ─── Process lifecycle ──────────────────────────────────────────────────

export interface WindowsProcessEventPayload extends WindowsDeviceRef {
  pid: number;
  name: string;
  /** True for a spawn, false for a termination. */
  started: boolean;
  /** PID du parent — le `ProcessId` de 4688, distinct de `NewProcessId`. */
  ppid?: number;
  /** Nom du parent, quand il tourne encore (`ParentProcessName`). */
  parentName?: string;
  /** Compte sous lequel le processus s'exécute (`SubjectUserName`). */
  owner?: string;
  imagePath?: string;
  /**
   * Ligne de commande complète. Windows ne la journalise dans 4688 que
   * si `ProcessCreationIncludeCmdLine_Enabled` vaut 1 — c'est
   * précisément ce réglage qui rend une obfuscation `-EncodedCommand`
   * visible, et sans lui le champ n'existe pas.
   */
  commandLine?: string;
  /** Real UAC elevation context, when the spawner knows it (PRD-Winlogon.md §2.1 P5) — see `WindowsProcess.elevation`. */
  elevation?: 'full' | 'default' | 'limited';
  forced?: boolean;
}

/** `runas` — an explicit-credentials logon (PRD-Winlogon.md §2.1 P5, 4648): `subject` is the *caller's* account, `target` the account impersonated. */
export interface WindowsExplicitCredentialsEventPayload extends WindowsDeviceRef {
  subject: string;
  target: string;
}

// ─── Port-proxy lifecycle (netsh interface portproxy) ───────────────────

export interface WindowsPortProxyEventPayload extends WindowsDeviceRef {
  /** Address family pairing: v4tov4 / v4tov6 / v6tov4 / v6tov6. */
  protocol: string;
  /** Address the proxy listens on. */
  listenAddress: string;
  /** Port the proxy listens on. */
  listenPort: number;
  /** Address connections are forwarded to. */
  connectAddress: string;
  /** Port connections are forwarded to. */
  connectPort: number;
}

// ─── Discriminated union ────────────────────────────────────────────────

export type WindowsDomainEvent =
  | { topic: 'windows.service.control-sent'; payload: WindowsServiceControlSentPayload }
  | { topic: 'windows.service.paused'; payload: WindowsServiceEventPayload }
  | { topic: 'windows.service.resumed'; payload: WindowsServiceEventPayload }
  | { topic: 'windows.service.started'; payload: WindowsServiceEventPayload }
  | { topic: 'windows.service.stopped'; payload: WindowsServiceEventPayload }
  | { topic: 'windows.service.start-failed'; payload: WindowsServiceStartFailedPayload }
  | { topic: 'windows.service.crashed'; payload: WindowsServiceCrashedPayload }
  | { topic: 'windows.service.created'; payload: WindowsServiceCreatedPayload }
  | { topic: 'windows.service.account-changed'; payload: WindowsServiceAccountChangedPayload }
  | { topic: 'windows.filesystem.acl-changed'; payload: WindowsFileAclChangedPayload }
  | { topic: 'windows.service.recovery-run'; payload: WindowsServiceRecoveryRunPayload }
  | { topic: 'windows.account.changed'; payload: WindowsAccountChangedPayload }
  | { topic: 'windows.account.logon'; payload: WindowsLogonEventPayload }
  | { topic: 'windows.account.logoff'; payload: WindowsLogoffEventPayload }
  | { topic: 'windows.workstation.locked'; payload: WindowsWorkstationLockEventPayload }
  | { topic: 'windows.workstation.unlocked'; payload: WindowsWorkstationLockEventPayload }
  | { topic: 'windows.session.disconnected'; payload: WindowsSessionLinkEventPayload }
  | { topic: 'windows.session.reconnected'; payload: WindowsSessionLinkEventPayload }
  | { topic: 'windows.account.explicit-credentials'; payload: WindowsExplicitCredentialsEventPayload }
  | { topic: 'windows.group.created'; payload: WindowsGroupEventPayload }
  | { topic: 'windows.group.deleted'; payload: WindowsGroupEventPayload }
  | { topic: 'windows.group.changed'; payload: WindowsGroupEventPayload }
  | { topic: 'windows.group.membership-changed'; payload: WindowsGroupMemberEventPayload }
  | { topic: 'windows.group.enumerated'; payload: WindowsGroupEnumeratedPayload }
  | { topic: 'windows.process.started'; payload: WindowsProcessEventPayload }
  | { topic: 'windows.process.stopped'; payload: WindowsProcessEventPayload }
  | { topic: 'windows.portproxy.added'; payload: WindowsPortProxyEventPayload }
  | { topic: 'windows.portproxy.removed'; payload: WindowsPortProxyEventPayload }
  | { topic: 'windows.firewall.drop'; payload: WindowsFirewallDropPayload }
  | { topic: 'windows.privilege.used'; payload: WindowsPrivilegeUsedPayload }
  | { topic: 'windows.system.time-changed'; payload: WindowsSystemTimeChangedPayload }
  | { topic: 'windows.service.start-type-changed'; payload: WindowsServiceStartTypeChangedPayload }
  | { topic: 'windows.firewall.rule-changed'; payload: WindowsFirewallRuleChangedPayload }
  | { topic: 'windows.firewall.setting-changed'; payload: WindowsFirewallSettingChangedPayload }
  | { topic: 'windows.firewall.reset'; payload: WindowsDeviceRef }
  | { topic: 'windows.firewall.rule-not-applied'; payload: WindowsFirewallRuleNotAppliedPayload };

/** `Set-Acl`/`icacls` changed the discretionary ACL on a filesystem object. */
export interface WindowsFileAclChangedPayload extends WindowsDeviceRef {
  path: string;
  previousSddl: string;
  currentSddl: string;
  process: { pid: number; name: string };
  /** The username that made the change (for 4670 audit attribution). */
  changedBy: string;
}

export interface WindowsPrivilegeUsedPayload extends WindowsDeviceRef {
  privilege: string;
  server: string;
  actor: string;
  processId: number;
  processName: string;
  granted: boolean;
}

export interface WindowsSystemTimeChangedPayload {
  deviceId: string;
  previousMs: number;
  newMs: number;
  actor: string;
  processId: number;
  processName: string;
}

export interface WindowsFirewallRuleChangedPayload {
  deviceId: string;
  change: 'added' | 'modified' | 'deleted';
  ruleId: string;
  ruleName: string;
  profile: string;
}

export interface WindowsFirewallRuleNotAppliedPayload {
  deviceId: string;
  ruleId: string;
  ruleName: string;
  attribute: string;
}

export interface WindowsFirewallSettingChangedPayload {
  deviceId: string;
  profile: string;
  setting: string;
  value: string;
}

export interface WindowsFirewallDropPayload {
  deviceId: string;
  hostname: string;
  ruleName: string;
  sourceIp: string;
  destinationIp: string;
  sourcePort: number;
  destinationPort: number;
  protocol: string;
  direction: 'Inbound' | 'Outbound';
}
