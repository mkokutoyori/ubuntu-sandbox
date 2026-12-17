import { abreviationA } from '../time/TimezoneDatabase';
import { simulationNowMs } from '@/network/core/SystemClock';
import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { LinuxLogManager } from '../LinuxLogManager';
import type { PortLinkDownPayload, PortLinkUpPayload } from '@/events/types';

const SSH_PORT = 22;
const SSHD_TERMINATING_SIGNALS: Readonly<Record<string, number>> = { SIGTERM: 15, SIGQUIT: 3 };

export interface LinuxNic {
  readonly driver: string;
  readonly speedMbps: number;
}

export interface LinuxLinkState {
  readonly adminUp: boolean;
  readonly carrier: boolean;
}

export interface LinuxLogSources {
  sshdPid(): number | undefined;
  networkdPid(): number | undefined;
  nic(portName: string): LinuxNic | null;
  link?(portName: string): LinuxLinkState | null;
}

const NO_SOURCES: LinuxLogSources = {
  sshdPid: () => undefined,
  networkdPid: () => undefined,
  nic: () => null,
};

export class PortActivityLogProjection {
  private readonly subscriptions: Unsubscribe[] = [];
  private readonly ipv6Ready = new Set<string>();
  private readonly adminDownPorts = new Set<string>();

  constructor(
    bus: IEventBus,
    private readonly logManager: LinuxLogManager,
    private readonly deviceId: string,
    private readonly sources: LinuxLogSources = NO_SOURCES,
  ) {
    this.subscriptions.push(
      bus.subscribe('tcp.listener.changed', (e) => this.onTcpListenerChanged(e.payload)),
      bus.subscribe('port.link.up', (e) => this.onLinkUp(e.payload)),
      bus.subscribe('port.link.down', (e) => this.onLinkDown(e.payload)),
      bus.subscribe('host.link.state-changed', (e) => this.onAdminUp(e.payload)),
      bus.subscribe('dhcp.lease.granted', (e) => this.onDhcpGranted(e.payload)),
      bus.subscribe('dhcp.lease.renewing', (e) => this.onDhcpRenewing(e.payload)),
      bus.subscribe('dhcp.lease.expired', (e) => this.onDhcpExpired(e.payload)),
      bus.subscribe('ntp.synced', (e) => this.onNtpSynced(e.payload)),
      bus.subscribe('ntp.unsynced', (e) => this.onNtpUnsynced(e.payload)),
      bus.subscribe('ipsec.ike.sa-installed', (e) => this.onIpsecIkeUp(e.payload)),
      bus.subscribe('ipsec.ike.sa-deleted', (e) => this.onIpsecIkeDown(e.payload)),
      bus.subscribe('ipsec.dpd.peer-down', (e) => this.onIpsecDpdDown(e.payload)),
      bus.subscribe('dhcp.pool.lease-allocated', (e) => this.onDhcpdAllocated(e.payload)),
      bus.subscribe('dhcp.pool.lease-released', (e) => this.onDhcpdReleased(e.payload)),
      bus.subscribe('dhcp.address-conflict', (e) => this.onDhcpConflict(e.payload)),
      bus.subscribe('dhcp.nak.received', (e) => this.onDhcpNak(e.payload)),
      bus.subscribe('host.identity.changed', (e) => this.onIdentityChanged(e.payload)),
      bus.subscribe('linux.process.signalled', (e) => this.onProcessSignalled(e.payload)),
    );
  }

  private onProcessSignalled(p: { deviceId: string; pid: number; comm: string; signal: string; delivered?: boolean }): void {
    if (p.deviceId !== this.deviceId) return;
    if (p.comm !== 'sshd' || p.delivered === false || p.pid !== this.sources.sshdPid()) return;
    if (p.signal === 'SIGHUP') {
      this.logManager.logAuth('sshd', 'Received SIGHUP; restarting.', p.pid, 'ssh');
      return;
    }
    const number = SSHD_TERMINATING_SIGNALS[p.signal];
    if (number !== undefined) this.logManager.logAuth('sshd', `Received signal ${number}; terminating.`, p.pid, 'ssh');
  }

  private onIdentityChanged(p: {
    deviceId: string; field?: string; from?: string; to?: string;
  }): void {
    if (p.deviceId !== this.deviceId) return;
    if (p.field === 'timezone' && p.to !== undefined) {
      this.logManager.logDaemon('systemd-timedated',
        `Changed time zone to '${p.to}' (${abreviationA(p.to, simulationNowMs())}).`);
    }
  }

  private onDhcpdAllocated(p: {
    deviceId: string; ip?: string; mac?: string; pool?: string;
  }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('dhcpd',
      `DHCPACK on ${p.ip ?? '?'} to ${p.mac ?? '?'} via pool ${p.pool ?? '?'}`);
  }

  private onDhcpdReleased(p: {
    deviceId: string; ip?: string; mac?: string;
  }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('dhcpd',
      `DHCPRELEASE of ${p.ip ?? '?'} from ${p.mac ?? '?'}`);
  }

  private onDhcpConflict(p: { deviceId: string; ip?: string }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('dhclient',
      `Address ${p.ip ?? '?'} already in use — declining lease`);
  }

  private onDhcpNak(p: { deviceId: string; serverIp?: string }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('dhclient',
      `DHCPNAK from ${p.serverIp ?? '?'} — restarting discovery`);
  }

  private onNtpSynced(p: { deviceId: string; server?: string; stratum?: number; offsetMs?: number }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('systemd-timesyncd',
      `Synchronized to time server ${p.server ?? '?'} (stratum ${p.stratum ?? '?'}, offset ${p.offsetMs ?? 0}ms).`);
  }

  private onNtpUnsynced(p: { deviceId: string; reason?: string }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('systemd-timesyncd',
      `Lost time synchronization (${p.reason ?? 'no reachable server'}).`);
  }

  private onIpsecIkeUp(p: { deviceId: string; peerIp?: string }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('charon',
      `IKE_SA established with ${p.peerIp ?? '?'}`);
  }

  private onIpsecIkeDown(p: { deviceId: string; peerIp?: string; reason?: string }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('charon',
      `IKE_SA with ${p.peerIp ?? '?'} deleted (${p.reason ?? 'remote close'})`);
  }

  private onIpsecDpdDown(p: { deviceId: string; peerIp?: string }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('charon',
      `DPD: peer ${p.peerIp ?? '?'} not responding, deleting SA`);
  }

  private networkd(message: string): void {
    const pid = this.sources.networkdPid();
    if (pid === undefined || pid <= 0) return;
    this.logManager.logDaemon('systemd-networkd', message, pid, 'systemd-networkd');
  }

  private onLinkUp(p: PortLinkUpPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const previous = p.previousState ?? 'down';
    if (previous === 'up') return;
    if (this.adminDownPorts.delete(p.portName) || previous === 'admin-down') this.networkd(`${p.portName}: Link UP`);
    if (this.sources.link?.(p.portName)?.carrier === false) return;
    const nic = this.sources.nic(p.portName);
    if (nic !== null && nic.driver === 'e1000') {
      this.logManager.logKernel('kernel', `e1000: ${p.portName} NIC Link is Up ${nic.speedMbps} Mbps Full Duplex, Flow Control: RX`, 'info');
    }
    if (!this.ipv6Ready.has(p.portName)) {
      this.ipv6Ready.add(p.portName);
      this.logManager.logKernel('kernel', `IPv6: ADDRCONF(NETDEV_CHANGE): ${p.portName}: link becomes ready`, 'info');
    }
    this.networkd(`${p.portName}: Gained carrier`);
  }

  private onAdminUp(p: { deviceId: string; iface: string; up: boolean }): void {
    if (p.deviceId !== this.deviceId || !p.up) return;
    if (this.adminDownPorts.delete(p.iface)) this.networkd(`${p.iface}: Link UP`);
  }

  private onLinkDown(p: PortLinkDownPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const previous = p.previousState ?? 'up';
    const adminDown = p.adminDown === true || this.sources.link?.(p.portName)?.adminUp === false;
    if (adminDown) {
      this.ipv6Ready.delete(p.portName);
      if (previous === 'admin-down' || this.adminDownPorts.has(p.portName)) return;
      this.adminDownPorts.add(p.portName);
      this.networkd(`${p.portName}: Link DOWN`);
      if (previous === 'up') this.networkd(`${p.portName}: Lost carrier`);
      return;
    }
    if (previous !== 'up') return;
    const nic = this.sources.nic(p.portName);
    if (nic !== null && nic.driver === 'e1000') {
      this.logManager.logKernel('kernel', `e1000: ${p.portName} NIC Link is Down`, 'info');
    }
    this.networkd(`${p.portName}: Lost carrier`);
  }

  private onDhcpGranted(p: {
    deviceId: string; iface?: string; ip?: string; leaseTimeSec?: number;
  }): void {
    if (p.deviceId !== this.deviceId) return;
    const renewIn = p.leaseTimeSec ? Math.floor(p.leaseTimeSec / 2) : 0;
    this.logManager.logDaemon('dhclient',
      `bound to ${p.ip ?? '?'} -- renewal in ${renewIn} seconds.`);
  }

  private onDhcpRenewing(p: {
    deviceId: string; iface?: string; ip?: string;
  }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('dhclient',
      `DHCPREQUEST for ${p.ip ?? '?'} on ${p.iface ?? 'unknown'}`);
  }

  private onDhcpExpired(p: {
    deviceId: string; iface?: string; ip?: string;
  }): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logDaemon('dhclient',
      `lease ${p.ip ?? '?'} on ${p.iface ?? 'unknown'} expired`);
  }

  private onTcpListenerChanged(p: {
    deviceId: string; localIp: string; localPort: number; added: boolean;
  }): void {
    if (p.deviceId !== this.deviceId) return;
    if (p.localPort !== SSH_PORT || !p.added) return;
    this.logManager.logAuth('sshd', `Server listening on ${p.localIp} port ${p.localPort}.`, this.sources.sshdPid(), 'ssh');
  }

  dispose(): void {
    for (const off of this.subscriptions) off();
    this.subscriptions.length = 0;
  }
}
