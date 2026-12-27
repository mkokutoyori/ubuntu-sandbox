/**
 * Port ⇄ service ⇄ process ⇄ filesystem coherence — integration tests.
 *
 * Covers:
 *   - ServicePortProjection: a service's listening sockets are bound on
 *     start and released on stop, reactively, on the kernel SocketTable
 *   - the linux.port.bound / linux.port.released event stream and its
 *     PortActivityLogProjection consumer
 *   - filesystem coherence: /etc/services (IANA database) and the
 *     generated /proc/net/{tcp,udp} views
 *   - end-to-end on a real LinuxServer: `systemctl start/stop` moves ports
 *     in and out of `netstat`
 *   - Windows: the service controller opens and closes the real listeners of
 *     its services, and the drivers\etc\services file is the full IANA registry
 */

import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SocketTable } from '@/network/core/SocketTable';
import { EventBus } from '@/events/EventBus';
import { ServicePortProjection } from '@/network/devices/linux/ports/ServicePortProjection';
import { PortActivityLogProjection } from '@/network/devices/linux/ports/PortActivityLogProjection';
import type { ServicePortSource } from '@/network/devices/linux/ports/ServicePortProjection';
import type { ServicePortBinding } from '@/network/devices/linux/LinuxServiceManager';
import { WindowsPC } from '@/network/devices/WindowsPC';
import type { DomainEvent } from '@/events/types';

// ─── Helpers ────────────────────────────────────────────────────────────

/**
 * Un service qui écoute vraiment. Depuis docs/PRD-Nginx.md §P0 la
 * projection n'inscrit un port que si l'unité en fournit un — sans quoi
 * `ss` afficherait une écoute que personne n'assure.
 */
function listeningServer() {
  return { open: () => true, close: () => { /* rien à fermer ici */ } };
}

/** Collect the payloads of every event published on a given topic. */
function capture<T extends DomainEvent['topic']>(bus: EventBus, topic: T) {
  const payloads: Array<Extract<DomainEvent, { topic: T }>['payload']> = [];
  bus.subscribe(topic, (e) => payloads.push(e.payload as any));
  return payloads;
}

/** A fixed port source for ServicePortProjection unit tests. */
function fakeSource(bindings: Record<string, ServicePortBinding>): ServicePortSource {
  return {
    getPortBinding: (name) => bindings[name],
    activePortBindings: () => Object.values(bindings),
  };
}

/** Publish a service-lifecycle event. */
function emitLifecycle(
  bus: EventBus,
  topic: 'linux.service.started' | 'linux.service.stopped' | 'linux.service.restarted',
  name: string,
): void {
  bus.publish({ topic, payload: { deviceId: 'dev-1', name, state: 'active', type: 'simple' } });
}

// ═══════════════════════════════════════════════════════════════════
// ServicePortProjection — reactive socket-table coherence
// ═══════════════════════════════════════════════════════════════════

describe('ServicePortProjection', () => {
  it('binds a service listening port when the service starts', () => {
    const bus = new EventBus();
    const table = new SocketTable();
    const source = fakeSource({
      nginx: { name: 'nginx', mainPid: 1234, processName: 'nginx', sockets: [{ port: 80, protocol: 'tcp' }] },
    });
    const projection = new ServicePortProjection(bus, 'dev-1', table, source);
    projection.registerServer('nginx', listeningServer());

    emitLifecycle(bus, 'linux.service.started', 'nginx');
    expect(table.isPortBound(80, 'tcp')).toBe(true);
    expect(table.findByLocalPort(80)?.processName).toBe('nginx');
  });

  it('releases the port when the service stops', () => {
    const bus = new EventBus();
    const table = new SocketTable();
    const source = fakeSource({
      nginx: { name: 'nginx', mainPid: 1234, processName: 'nginx', sockets: [{ port: 80, protocol: 'tcp' }] },
    });
    const projection = new ServicePortProjection(bus, 'dev-1', table, source);
    projection.registerServer('nginx', listeningServer());

    emitLifecycle(bus, 'linux.service.started', 'nginx');
    emitLifecycle(bus, 'linux.service.stopped', 'nginx');
    expect(table.isPortBound(80, 'tcp')).toBe(false);
  });

  it('reconciles already-active services on construction', () => {
    const bus = new EventBus();
    const table = new SocketTable();
    const source = fakeSource({
      mysql: { name: 'mysql', mainPid: 900, processName: 'mysqld', sockets: [{ port: 3306, protocol: 'tcp' }] },
    });
    const projection = new ServicePortProjection(bus, 'dev-1', table, source);
    // Le serveur se déclare après la construction : la réconciliation
    // doit pouvoir être rejouée, sinon un service déjà actif n'ouvrirait
    // jamais son port.
    projection.registerServer('mysql', listeningServer());
    projection.reconcile();

    expect(table.isPortBound(3306, 'tcp')).toBe(true);
  });

  it('publishes linux.port.bound / linux.port.released events', () => {
    const bus = new EventBus();
    const table = new SocketTable();
    const bound = capture(bus, 'linux.port.bound');
    const released = capture(bus, 'linux.port.released');
    const source = fakeSource({
      nginx: { name: 'nginx', mainPid: 1234, processName: 'nginx', sockets: [{ port: 80, protocol: 'tcp' }] },
    });
    const projection = new ServicePortProjection(bus, 'dev-1', table, source);
    projection.registerServer('nginx', listeningServer());

    emitLifecycle(bus, 'linux.service.started', 'nginx');
    emitLifecycle(bus, 'linux.service.stopped', 'nginx');

    expect(bound.some((p) => p.port === 80 && p.serviceName === 'nginx')).toBe(true);
    expect(released.some((p) => p.port === 80)).toBe(true);
  });

  it('never touches the ssh listener (config-driven, owned elsewhere)', () => {
    const bus = new EventBus();
    const table = new SocketTable();
    const source = fakeSource({
      ssh: { name: 'ssh', mainPid: 985, processName: 'sshd', sockets: [{ port: 22, protocol: 'tcp' }] },
    });
    const projection = new ServicePortProjection(bus, 'dev-1', table, source);
    projection.registerServer('nginx', listeningServer());

    emitLifecycle(bus, 'linux.service.started', 'ssh');
    expect(table.isPortBound(22, 'tcp')).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════
// PortActivityLogProjection — reactive log consumer
// ═══════════════════════════════════════════════════════════════════

describe('PortActivityLogProjection', () => {
  const sources = { sshdPid: () => undefined, networkdPid: () => 34, nic: () => ({ driver: 'e1000', speedMbps: 1000 }) };
  const recorder = (): { lines: string[]; log: never } => {
    const lines: string[] = [];
    const log = {
      logDaemon: (tag: string, message: string) => lines.push(`${tag}: ${message}`),
      logLink: (tag: string, _iface: string, message: string) => lines.push(`${tag}: ${message}`),
      logKernel: (_tag: string, message: string) => lines.push(`kernel: ${message}`),
    };
    return { lines, log: log as never };
  };

  it('writes no line when a daemon binds a port, and the witness carrier change does write', () => {
    const bus = new EventBus();
    const { lines, log } = recorder();
    new PortActivityLogProjection(bus, log, 'dev-1', sources);

    bus.publish({
      topic: 'linux.port.bound',
      payload: { deviceId: 'dev-1', port: 80, protocol: 'tcp', address: '0.0.0.0', processName: 'nginx', serviceName: 'nginx' },
    });
    expect(lines).toEqual([]);

    bus.publish({ topic: 'port.link.up', payload: { deviceId: 'dev-1', portName: 'eth0', previousState: 'down' } });
    expect(lines).toEqual([
      'kernel: e1000: eth0 NIC Link is Up 1000 Mbps Full Duplex, Flow Control: RX',
      'kernel: IPv6: ADDRCONF(NETDEV_CHANGE): eth0: link becomes ready',
      'systemd-networkd: eth0: Gained carrier',
    ]);
  });

  it('ignores events from another device', () => {
    const bus = new EventBus();
    const { lines, log } = recorder();
    new PortActivityLogProjection(bus, log, 'dev-1', sources);

    bus.publish({ topic: 'port.link.up', payload: { deviceId: 'other', portName: 'eth0', previousState: 'down' } });
    expect(lines).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// End-to-end — LinuxServer
// ═══════════════════════════════════════════════════════════════════

describe('Linux end-to-end port coherence', () => {
  // Ces deux cas utilisaient `apache2`, qui déclare :80 dans
  // `SERVICE_LISTENERS` sans que rien n'écoute jamais dessus. Depuis
  // docs/PRD-Nginx.md §P0, un service n'affiche un port que s'il a
  // vraiment ouvert l'écoute : la démonstration passe donc par `nginx`,
  // qui en a une, et apache2 devient le contre-exemple juste en dessous.
  it('makes a service port appear in netstat once started', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    await srv.executeCommand('systemctl start nginx');

    const netstat = await srv.executeCommand('netstat -tln');
    expect(netstat).toContain(':80');
  });

  it('removes the port from netstat once the service is stopped', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    await srv.executeCommand('systemctl start nginx');
    await srv.executeCommand('systemctl stop nginx');

    const netstat = await srv.executeCommand('netstat -tln');
    expect(netstat).not.toContain(':80');
  });

  it('a service with no server behind it shows no port at all', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    // L'exemple était apache2 ; il ne l'est plus, parce qu'apache2 OUVRE
    // vraiment son port depuis docs/PRD-Manquements.md §M4a. La règle que
    // ce cas protège est intacte, et c'est mysql qui l'illustre : un
    // service `active`, avec un vrai PID, et aucun serveur derrière lui
    // ne doit afficher aucun port — un port affiché doit être joignable.
    await srv.executeCommand('apt install -y mysql-server');

    expect((await srv.executeCommand('systemctl is-active mysql')).trim()).toBe('active');
    expect(await srv.executeCommand('netstat -tln')).not.toContain(':3306');
  });

  it('seeds /etc/services from the IANA registry', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    const services = await srv.executeCommand('cat /etc/services');
    expect(services).toContain('ssh');
    expect(services).toContain('22/tcp');
    expect(services).toContain('443/tcp');
  });

  it('exposes the live socket table through /proc/net/tcp', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    const procNet = await srv.executeCommand('cat /proc/net/tcp');
    expect(procNet).toContain('local_address');
    // sshd is bound on :22 at boot — 0x0016.
    expect(procNet).toContain(':0016');
  });

  it('exposes protocol counters through /proc/net/snmp', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    const snmp = await srv.executeCommand('cat /proc/net/snmp');
    expect(snmp).toContain('Icmp: InMsgs');
    expect(snmp).toContain('Ip: Forwarding');
    expect(snmp).toContain('Tcp: RtoAlgorithm');
  });

  it('resolves a service through getent services', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    const out = await srv.executeCommand('getent services ssh');
    expect(out).toContain('22');
  });
});

// ═══════════════════════════════════════════════════════════════════
// Windows port coherence
// ═══════════════════════════════════════════════════════════════════

describe('Windows port coherence', () => {
  it('releases a service port on stop and rebinds it on start, reactively', async () => {
    const pc = new WindowsPC('windows-pc', 'WIN1');
    pc.powerOn();
    pc.setCurrentUser('Administrator');
    const listening = () => pc.getTcpStack().listListeners().some((listener) => listener.localPort === 445);
    expect(listening()).toBe(true);

    expect(pc.getServiceManager().stopService('LanmanServer', true)).toBe('');
    expect(listening()).toBe(false);
    expect(await pc.executeCommand('netstat -ano')).not.toMatch(/:445\s/);

    expect(pc.getServiceManager().startService('LanmanServer', true)).toBe('');
    expect(listening()).toBe(true);
    expect(await pc.executeCommand('netstat -ano')).toMatch(/0\.0\.0\.0:445\s+0\.0\.0\.0:0\s+LISTENING\s+4\b/);
  });

  it('ships the full IANA registry as the drivers\\etc\\services file', async () => {
    const pc = new WindowsPC('windows-pc', 'WIN1');
    const services = await pc.executeCommand('type C:\\Windows\\System32\\drivers\\etc\\services');
    expect(services).toContain('ssh');
    expect(services).toContain('3306/tcp');
  });
});
