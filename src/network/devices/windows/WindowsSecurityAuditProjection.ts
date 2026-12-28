/**
 * WindowsSecurityAuditProjection — reactive bridge from the Windows domain
 * event stream to the Security event log.
 *
 * `WindowsUserManager` no longer writes the audit log itself: it announces
 * account / group / logon changes on the bus. This projection subscribes to
 * that stream and turns each event into the faithful Security-log entry via
 * {@link WindowsSecurityAudit} — the manager mutates and announces, the
 * projection keeps the audit trail coherent as a pure side-effect.
 */

import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { WindowsSecurityAudit, FirewallStartProfile } from './WindowsSecurityAudit';
import { nextLogonId } from './WindowsSecurityAudit';
import type { WindowsAuditPolicy } from './WindowsAuditPolicy';
import { privilegeUseSubcategory } from './security/UserRights';
import type {
  WindowsDeviceRef,
  WindowsPrivilegeUsedPayload,
  WindowsAccountChangedPayload,
  WindowsServiceEventPayload,
  WindowsLogonEventPayload,
  WindowsLogoffEventPayload,
  WindowsGroupEventPayload,
  WindowsGroupMemberEventPayload,
  WindowsProcessEventPayload,
  WindowsServiceAccountChangedPayload,
  WindowsFileAclChangedPayload,
  WindowsServiceCreatedPayload,
  WindowsWorkstationLockEventPayload,
  WindowsSessionLinkEventPayload,
  WindowsExplicitCredentialsEventPayload,
  WindowsFirewallRuleChangedPayload,
  WindowsSystemTimeChangedPayload,
  WindowsFirewallSettingChangedPayload,
  WindowsFirewallRuleNotAppliedPayload,
  WindowsGroupEnumeratedPayload,
} from './events';

export interface LogonTokenReader {
  tokenOf(logon: Pick<WindowsLogonEventPayload, 'account' | 'logonType' | 'details'>): { readonly elevated: boolean; readonly specialPrivileges: readonly string[] };
  isElevated(account: string): boolean;
}

export interface FirewallStartState {
  profiles: ReadonlyArray<FirewallStartProfile>;
  rules: ReadonlyArray<{ ruleId: string; ruleName: string }>;
  unappliedRules: ReadonlyArray<{ ruleId: string; ruleName: string; attribute: string }>;
}

interface OpenLogon {
  readonly account: string;
  readonly logonId: string;
  readonly logonType: number;
}

const openLogonKey = (account: string, logonType: number): string => `${account.toLowerCase()}|${logonType}`;

export class WindowsSecurityAuditProjection {
  private readonly subscriptions: Unsubscribe[] = [];

  constructor(
    bus: IEventBus,
    private readonly audit: WindowsSecurityAudit,
    private readonly deviceId: string,
    private readonly auditPolicy?: WindowsAuditPolicy,
    /** Vrai quand `ProcessCreationIncludeCmdLine_Enabled` est posé. */
    private readonly commandLineAudited?: () => boolean,
    private readonly tokens?: LogonTokenReader,
    private readonly firewallStartState?: () => FirewallStartState,
  ) {
    this.subscriptions.push(
      bus.subscribe('windows.account.changed', (e) => this.onAccountChanged(e.payload)),
      bus.subscribe('windows.account.logon', (e) => this.onLogon(e.payload)),
      bus.subscribe('windows.account.logoff', (e) => this.onLogoff(e.payload)),
      bus.subscribe('windows.workstation.locked', (e) => this.onWorkstationLocked(e.payload)),
      bus.subscribe('windows.workstation.unlocked', (e) => this.onWorkstationUnlocked(e.payload)),
      bus.subscribe('windows.session.disconnected', (e) => this.onSessionDisconnected(e.payload)),
      bus.subscribe('windows.session.reconnected', (e) => this.onSessionReconnected(e.payload)),
      bus.subscribe('windows.account.explicit-credentials', (e) => this.onExplicitCredentials(e.payload)),
      bus.subscribe('windows.group.created', (e) => this.onGroupCreated(e.payload)),
      bus.subscribe('windows.group.deleted', (e) => this.onGroupDeleted(e.payload)),
      bus.subscribe('windows.group.changed', (e) => this.onGroupChanged(e.payload)),
      bus.subscribe('windows.group.membership-changed', (e) => this.onMembership(e.payload)),
      bus.subscribe('windows.group.enumerated', (e) => this.onGroupEnumerated(e.payload)),
      bus.subscribe('windows.process.started', (e) => this.onProcess(e.payload)),
      bus.subscribe('windows.process.stopped', (e) => this.onProcess(e.payload)),
      bus.subscribe('windows.service.account-changed', (e) => this.onServiceAccountChanged(e.payload)),
      bus.subscribe('windows.filesystem.acl-changed', (e) => this.onAclChanged(e.payload)),
      bus.subscribe('windows.service.created', (e) => this.onServiceCreated(e.payload)),
      bus.subscribe('windows.privilege.used', (e) => this.onPrivilegeUsed(e.payload)),
      bus.subscribe('windows.system.time-changed', (e) => this.onSystemTimeChanged(e.payload)),
      bus.subscribe('windows.service.started', (e) => this.onServiceStarted(e.payload)),
      bus.subscribe('windows.firewall.rule-changed', (e) => this.onFirewallRuleChanged(e.payload)),
      bus.subscribe('windows.firewall.setting-changed', (e) => this.onFirewallSettingChanged(e.payload)),
      bus.subscribe('windows.firewall.reset', (e) => this.onFirewallReset(e.payload)),
      bus.subscribe('windows.firewall.rule-not-applied', (e) => this.onFirewallRuleNotApplied(e.payload)),
    );
  }

  private gated(subcategory: string, kind: 'success' | 'failure'): boolean {
    return this.auditPolicy ? this.auditPolicy.isEnabled(subcategory, kind) : true;
  }

  private onPrivilegeUsed(p: WindowsPrivilegeUsedPayload): void {
    if (p.deviceId !== this.deviceId || !this.gated(privilegeUseSubcategory(p.privilege), p.granted ? 'success' : 'failure')) return;
    this.audit.privilegedServiceCalled(p);
  }

  private onSystemTimeChanged(p: WindowsSystemTimeChangedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.audit.systemTimeChanged(p.actor, p.previousMs, p.newMs, p.processId, p.processName);
  }

  private onServiceStarted(p: WindowsServiceEventPayload): void {
    if (p.deviceId !== this.deviceId || p.serviceName.toLowerCase() !== 'mpssvc' || !this.firewallStartState) return;
    const succeeded = this.gated('MPSSVC Rule-Level Policy Change', 'success');
    const failed = this.gated('MPSSVC Rule-Level Policy Change', 'failure');
    if (!succeeded && !failed) return;
    const state = this.firewallStartState();
    this.audit.firewallStarted(succeeded ? state.profiles : [], succeeded ? state.rules : [], failed ? state.unappliedRules : []);
  }

  private onFirewallRuleChanged(p: WindowsFirewallRuleChangedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('MPSSVC Rule-Level Policy Change', 'success')) return;
    this.audit.firewallRuleChanged(p.change, p.ruleId, p.ruleName, p.profile);
  }

  private onFirewallRuleNotApplied(p: WindowsFirewallRuleNotAppliedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('MPSSVC Rule-Level Policy Change', 'failure')) return;
    this.audit.firewallRuleNotApplied(p.ruleId, p.ruleName, p.attribute);
  }

  private onFirewallReset(p: WindowsDeviceRef): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('MPSSVC Rule-Level Policy Change', 'success')) return;
    this.audit.firewallReset();
  }

  private onFirewallSettingChanged(p: WindowsFirewallSettingChangedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('MPSSVC Rule-Level Policy Change', 'success')) return;
    this.audit.firewallSettingChanged(p.profile, p.setting, p.value);
  }

  private onServiceCreated(p: WindowsServiceCreatedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Security System Extension', 'success')) return;
    this.audit.serviceInstalled(p.serviceName, p.binaryPath, p.account, p.installedBy, p.startType, p.sharedProcess);
  }

  private onServiceAccountChanged(p: WindowsServiceAccountChangedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('registry', 'success')) return;
    this.audit.registryValueModified(
      `HKLM\\SYSTEM\\CurrentControlSet\\Services\\${p.serviceName}\\ObjectName`,
      p.previousAccount, p.newAccount, p.changedBy,
    );
  }

  private onAclChanged(p: WindowsFileAclChangedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('file system', 'success')) return;
    this.audit.permissionChanged(p.path, p.previousSddl, p.currentSddl, p.changedBy, p.process);
  }

  /** Detach every subscription — call before discarding the projection. */
  dispose(): void {
    for (const off of this.subscriptions) off();
    this.subscriptions.length = 0;
  }

  // ─── Handlers ──────────────────────────────────────────────────────────

  private onAccountChanged(p: WindowsAccountChangedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('User Account Management', 'success')) return;
    const actor = p.actor ?? 'Administrator';
    switch (p.change) {
      case 'created': this.audit.accountCreated(p.account, actor); break;
      case 'deleted': this.audit.accountDeleted(p.account, actor); break;
      case 'password-reset': this.audit.passwordReset(p.account, actor); break;
      case 'password-changed': this.audit.passwordChanged(p.account, actor); break;
      case 'enabled': this.audit.accountEnabled(p.account, actor); break;
      case 'disabled': this.audit.accountDisabled(p.account, actor); break;
      case 'modified': this.audit.accountChanged(p.account, actor, p.changed); break;
      case 'locked-out': this.audit.accountLockedOut(p.account, p.changed?.TargetDomainName); break;
      case 'unlocked': this.audit.accountUnlocked(p.account, actor); break;
      case 'renamed': this.audit.accountRenamed(p.previousName ?? p.account, p.account, actor); break;
    }
  }

  /**
   * L'identifiant de session en cours pour chaque compte connecté.
   *
   * C'est ce qui rend la corrélation possible : le 4634 doit porter le
   * même `TargetLogonId` que le 4624 qui l'a ouverte, sinon on voit des
   * connexions et des déconnexions sans savoir lesquelles vont ensemble.
   */
  private readonly openSessions = new Map<string, OpenLogon>();

  private openLogon(account: string, logonType: number): OpenLogon | undefined {
    return this.openSessions.get(openLogonKey(account, logonType))
      ?? [...this.openSessions.values()].reverse().find((logon) => logon.account === account.toLowerCase());
  }

  private onLogon(p: WindowsLogonEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (p.details?.authenticationPackage === 'NTLM' && p.details.validatedElsewhere !== true
      && this.gated('Credential Validation', p.success ? 'success' : 'failure')) {
      this.audit.credentialValidation(p.account, p.details.workstation ?? '-', p.success ? undefined : p.failure ?? 'bad-password');
    }
    if (p.success) {
      if (!this.gated('Logon', 'success')) return;
      const logonId = nextLogonId();
      this.openSessions.delete(openLogonKey(p.account, p.logonType));
      this.openSessions.set(openLogonKey(p.account, p.logonType), { account: p.account.toLowerCase(), logonId, logonType: p.logonType });
      const token = this.tokens?.tokenOf(p) ?? { elevated: false, specialPrivileges: [] };
      this.audit.logonSuccess(p.account, p.logonType, logonId, p.details, token.elevated);
      // 4672 — un compte privilégié reçoit ses privilèges à l'ouverture
      // de session, et Windows le journalise séparément du 4624. C'est
      // l'événement qu'on surveille pour repérer une session à pouvoirs.
      if (token.specialPrivileges.length > 0 && this.gated('Special Logon', 'success')) {
        this.audit.specialPrivileges(p.account, token.specialPrivileges, logonId);
      }
    } else {
      if (!this.gated('Logon', 'failure')) return;
      this.audit.logonFailure(p.account, p.logonType, p.failure ?? 'bad-password', p.details);
    }
  }

  private onLogoff(p: WindowsLogoffEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Logoff', 'success')) return;
    const session = this.openLogon(p.account, p.logonType);
    if (session !== undefined) this.openSessions.delete(openLogonKey(session.account, session.logonType));
    this.audit.logoff(p.account, session?.logonType ?? p.logonType, session?.logonId);
  }

  /**
   * 4779 — session RDP déconnectée sans logoff explicite. La session
   * logique reste ouverte côté serveur (contrairement à 4634), donc on
   * *lit* le `TargetLogonId` déjà attribué par le 4624 d'origine sans le
   * retirer de `openSessions` — un `logoff`/`rwinsta` ultérieur pourra
   * encore le corréler.
   */
  private onSessionDisconnected(p: WindowsSessionLinkEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Other Logon/Logoff Events', 'success')) return;
    const logonId = this.openLogon(p.account, p.logonType)?.logonId;
    this.audit.sessionDisconnected(p, logonId);
  }

  private onSessionReconnected(p: WindowsSessionLinkEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Other Logon/Logoff Events', 'success')) return;
    const logonId = this.openLogon(p.account, p.logonType)?.logonId;
    this.audit.sessionReconnected(p, logonId);
  }

  /** 4648 — `runas` (ou tout logon à identifiants explicites) ; jamais gaté par 'Other Logon/Logoff Events' comme 4778/4779, gouverné par 'Logon' comme 4624/4625. */
  private onExplicitCredentials(p: WindowsExplicitCredentialsEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Logon', 'success')) return;
    this.audit.explicitCredentialsLogon(p.subject, p.target);
  }

  private onWorkstationLocked(p: WindowsWorkstationLockEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Other Logon/Logoff Events', 'success')) return;
    this.audit.workstationLocked(p.account, p.origin);
  }

  private onWorkstationUnlocked(p: WindowsWorkstationLockEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Other Logon/Logoff Events', 'success')) return;
    this.audit.workstationUnlocked(p.account, p.origin);
  }

  private onGroupCreated(p: WindowsGroupEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Security Group Management', 'success')) return;
    this.audit.groupCreated(p.group, p.actor);
  }

  private onGroupDeleted(p: WindowsGroupEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Security Group Management', 'success')) return;
    this.audit.groupDeleted(p.group, p.actor);
  }

  private onGroupChanged(p: WindowsGroupEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Security Group Management', 'success')) return;
    this.audit.groupChanged(p.group, p.actor);
  }

  private onGroupEnumerated(p: WindowsGroupEnumeratedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated(p.kind === 'user-groups' ? 'User Account Management' : 'Security Group Management', 'success')) return;
    this.audit.groupEnumerated(p.kind, p.target, p.actor, p.processId, p.processName);
  }

  private onMembership(p: WindowsGroupMemberEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (!this.gated('Security Group Management', 'success')) return;
    if (p.added) this.audit.groupMemberAdded(p.group, p.member, 'Local', p.actor);
    else this.audit.groupMemberRemoved(p.group, p.member, 'Local', p.actor);
  }

  private onProcess(p: WindowsProcessEventPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const details = {
      ppid: p.ppid, parentName: p.parentName, owner: p.owner,
      // Windows ne journalise la ligne de commande que si la stratégie
      // `ProcessCreationIncludeCmdLine_Enabled` est posée. La lire ici
      // plutôt que d'inclure le champ inconditionnellement, c'est ce qui
      // fait de ce réglage autre chose qu'une valeur décorative.
      commandLine: this.commandLineAudited?.() ? p.commandLine : undefined,
      elevation: p.elevation ?? (p.owner !== undefined && this.tokens?.isElevated(p.owner) === true ? 'full' : undefined), imagePath: p.imagePath,
    };
    if (p.started) {
      if (!this.gated('Process Creation', 'success')) return;
      this.audit.processCreated(p.name, p.pid, details);
    } else {
      if (!this.gated('Process Termination', 'success')) return;
      this.audit.processTerminated(p.name, p.pid, details);
    }
  }
}
