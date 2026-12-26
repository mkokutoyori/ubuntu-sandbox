/**
 * AuditTrailProjection — reactive bridge from the domain event stream to the
 * kernel audit log.
 *
 * `auditd` does not poll: it records security-relevant events as they
 * happen. This projection reproduces that — it subscribes to the IAM and
 * service-lifecycle event streams and turns each event into the faithful
 * `auditd` record type a real host would write to `/var/log/audit/audit.log`:
 *
 *   account add/delete    → ADD_USER / DEL_USER
 *   account lock/unlock   → USER_MGMT
 *   repeated auth failure → ANOM_LOGIN_FAILURES
 *   group add             → ADD_GROUP
 *   service start/stop    → SERVICE_START / SERVICE_STOP
 *
 * Mirrors the other reactive projections: the managers announce, this
 * projection keeps the audit trail coherent as a side-effect of the stream.
 */

import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { LinuxAuditLog } from './LinuxAuditLog';
import { AUDIT_UNSET, acctMessageFields, userMessageFields, type AuditSender, type AcctMessage } from './AuditUserMessage';
import type {
  UserCreatedPayload,
  UserModifiedPayload,
  UserDeletedPayload,
  UserLockStateChangedPayload,
  GroupCreatedPayload,
  GroupDeletedPayload,
} from '../iam/events';
import type { DomainEvent } from '@/events/types';
import type { ServiceState } from '../../os/OSService';
import type { ServiceRef, ServiceStateChangedPayload } from '../events';
import { DEFAULT_TERMINAL } from '../tty/TtyDevice';
import { unitName, unitSuffix } from '../systemd/DependencyGraph';

const SERVICE_TOPICS = ['linux.service.started', 'linux.service.stopped', 'linux.service.finished', 'linux.service.failed', 'linux.service.state-changed'] as const;

export class AuditTrailProjection {
  private readonly servicesInAudit = new Set<string>();
  private readonly settledServices = new Set<string>();
  private followsServices = false;
  private readonly subscriptions: Unsubscribe[] = [];

  constructor(
    private readonly bus: IEventBus,
    private readonly auditLog: LinuxAuditLog,
    private readonly deviceId: string,
    private readonly sender: () => AuditSender = () => ({ pid: 1, uid: 0, auid: AUDIT_UNSET, ses: AUDIT_UNSET }),
    private readonly terminal: () => string = () => DEFAULT_TERMINAL,
  ) {
    this.subscriptions.push(
      bus.subscribe('linux.iam.user.created', (e) => this.onUserCreated(e.payload)),
      bus.subscribe('linux.iam.user.deleted', (e) => this.onUserDeleted(e.payload)),
      bus.subscribe('linux.iam.user.lock-state-changed', (e) => this.onLockStateChanged(e.payload)),
      bus.subscribe('linux.iam.user.modified', (e) => this.onUserModified(e.payload)),
      bus.subscribe('linux.iam.group.created', (e) => this.onGroupCreated(e.payload)),
      bus.subscribe('linux.iam.group.deleted', (e) => this.onGroupDeleted(e.payload)),
    );
  }

  followServices(): void {
    if (this.followsServices) return;
    this.followsServices = true;
    this.subscriptions.push(...SERVICE_TOPICS.map((topic) => this.bus.subscribe(topic, (event) => this.observeService(event))));
  }

  /** Detach every subscription — call before discarding the projection. */
  dispose(): void {
    for (const off of this.subscriptions) off();
    this.subscriptions.length = 0;
  }

  private account(type: string, message: Omit<AcctMessage, 'tty' | 'success'>, success = true): void {
    this.auditLog.record(type, acctMessageFields(this.sender(), { ...message, tty: this.terminal(), success }));
  }

  private onUserCreated(p: UserCreatedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.account('ADD_USER', { op: 'adding user', name: null, id: p.uid, exe: '/usr/sbin/useradd' });
    if (p.supplementaryGroups.length > 0) {
      this.account('ADD_USER', { op: 'adding user to group', name: p.username, id: null, exe: '/usr/sbin/useradd' });
      this.account('ADD_USER', { op: 'adding user to shadow group', name: p.username, id: null, exe: '/usr/sbin/useradd' });
    }
    if (p.homeCreated) this.account('ADD_USER', { op: 'adding home directory', name: null, id: p.uid, exe: '/usr/sbin/useradd' });
  }

  private onUserDeleted(p: UserDeletedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.account('DEL_USER', { op: 'deleting user entries', name: null, id: p.uid, exe: '/usr/sbin/userdel' });
    if (p.memberOf.length > 0) this.account('DEL_USER', { op: 'deleting user from group', name: null, id: p.uid, exe: '/usr/sbin/userdel' });
    if (p.privateGroupRemoved) {
      this.account('DEL_GROUP', { op: 'deleting group', name: p.username, id: null, exe: '/usr/sbin/userdel' });
      this.account('DEL_GROUP', { op: 'deleting shadow group', name: p.username, id: null, exe: '/usr/sbin/userdel' });
    }
    if (p.memberOf.length > 0) this.account('DEL_USER', { op: 'deleting user from shadow group', name: null, id: p.uid, exe: '/usr/sbin/userdel' });
    if (p.homeRemoved) this.account('DEL_USER', { op: 'deleting home directory', name: null, id: p.uid, exe: '/usr/sbin/userdel' });
  }

  private onLockStateChanged(p: UserLockStateChangedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.account('USER_CHAUTHTOK', { op: p.locked ? 'updating passwd' : 'updating password', name: null, id: p.uid, exe: '/usr/sbin/usermod' }, false);
  }

  private onUserModified(p: UserModifiedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const operations: Record<string, string> = { shell: 'changing user shell', home: 'changing home directory' };
    for (const field of p.changedFields) {
      const op = operations[field];
      if (op !== undefined) this.account('USER_CHAUTHTOK', { op, name: null, id: p.uid, exe: '/usr/sbin/usermod' });
    }
  }

  private onGroupDeleted(p: GroupDeletedPayload): void {
    if (p.deviceId !== this.deviceId || p.userPrivateGroup) return;
    for (const op of ['removing group from /etc/group', 'removing group from /etc/gshadow', '']) {
      this.account('DEL_GROUP', { op, name: null, id: p.gid, exe: '/usr/sbin/groupdel' });
    }
  }

  private onGroupCreated(p: GroupCreatedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (p.userPrivateGroup) {
      this.account('ADD_GROUP', { op: 'adding group', name: p.groupName, id: null, exe: '/usr/sbin/useradd' });
      return;
    }
    for (const op of ['adding group to /etc/group', 'adding group to /etc/gshadow', '']) {
      this.account('ADD_GROUP', { op, name: null, id: p.gid, exe: '/usr/sbin/groupadd' });
    }
  }

  observeService({ topic, payload }: DomainEvent): void {
    if (!SERVICE_TOPICS.some((observed) => observed === topic)) return;
    const { deviceId, name } = payload as ServiceRef;
    if (deviceId !== this.deviceId || unitSuffix(name) !== 'service') return;
    if (topic === 'linux.service.state-changed') this.onServiceState(name, (payload as ServiceStateChangedPayload).to);
    else if (topic === 'linux.service.started') this.onServiceStarted(name);
    else this.onServiceOver(name, topic !== 'linux.service.failed');
  }

  private onServiceState(name: string, state: ServiceState): void {
    if (state === 'inactive') this.settledServices.add(name);
    else this.settledServices.delete(name);
  }

  private onServiceStarted(name: string): void {
    this.recordService('SERVICE_START', name, true);
    if (this.settledServices.has(name)) this.recordService('SERVICE_STOP', name, true);
    else this.servicesInAudit.add(name);
  }

  private onServiceOver(name: string, success: boolean): void {
    if (this.servicesInAudit.delete(name)) this.recordService('SERVICE_STOP', name, success);
    else if (!success) this.recordService('SERVICE_START', name, false);
  }

  private recordService(type: 'SERVICE_START' | 'SERVICE_STOP', name: string, success: boolean): void {
    const body = `unit=${unitName(name)} comm="systemd" exe="/usr/lib/systemd/systemd" hostname=? addr=? terminal=? res=${success ? 'success' : 'failed'}`;
    this.auditLog.record(type, userMessageFields({ pid: 1, uid: 0, auid: AUDIT_UNSET, ses: AUDIT_UNSET }, body));
  }
}
