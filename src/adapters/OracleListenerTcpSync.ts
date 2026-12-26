import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { Equipment } from '@/network/equipment/Equipment';
import type { TcpStack } from '@/network/tcp/TcpStack';
import type { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { OracleListenerNetworkBinding } from '@/database/oracle/listener/OracleListenerNetworkBinding';
import { DEFAULT_LISTENER } from '@/database/oracle/listener/ListenerConfiguration';
import { listenerUnitName } from '@/database/oracle/listener/ListenerUnit';
import { OracleNetServerHandler } from '@/database/oracle/listener/OracleNetServerHandler';

export interface OracleListenerTcpSyncCtx {
  resolveDevice(deviceId: string): Equipment | null;
  resolveDatabase(deviceId: string): OracleDatabase | null;
}

interface TcpCapableEquipment {
  getTcpStack?: () => unknown;
}

type SocketOwnershipTable = Pick<TcpStack, 'listSockets' | 'setSocketOwner'>;

type BindingHost = ConstructorParameters<typeof OracleListenerNetworkBinding>[0]['host'];

const bindingKey = (deviceId: string, listener: string): string => `${deviceId}/${listener.toUpperCase()}`;

export class OracleListenerTcpSync {
  private subs: Unsubscribe[] = [];
  private bindings: Map<string, OracleListenerNetworkBinding> = new Map();

  constructor(
    private readonly bus: IEventBus,
    private readonly ctx: OracleListenerTcpSyncCtx,
  ) {}

  start(): void {
    if (this.subs.length > 0) return;
    this.subs.push(
      this.bus.subscribe('oracle.listener.event', (e) => {
        const { deviceId, listener, state } = e.payload;
        if (state === 'running') this.attach(deviceId, listener);
        else this.detach(deviceId, listener);
      }),
    );
  }

  stop(): void {
    for (const unsub of this.subs) unsub();
    this.subs = [];
    for (const binding of this.bindings.values()) {
      try { binding.detach(); } catch { /* already detached */ }
    }
    this.bindings.clear();
  }

  serve(deviceId: string, socket: Parameters<OracleListenerNetworkBinding['accept']>[0]): boolean {
    const binding = this.bindings.get(bindingKey(deviceId, DEFAULT_LISTENER));
    if (!binding) return false;
    binding.accept(socket);
    return true;
  }

  /** Bind the listener that just booted before `resolveDatabase` was wired up. */
  primeListener(deviceId: string): void {
    this.attach(deviceId, DEFAULT_LISTENER);
  }

  private daemonPid(dev: unknown, sid: string, listener: string): number | undefined {
    const host = dev as { systemdUnitMainPid?: (name: string) => number | undefined };
    return host.systemdUnitMainPid?.(listenerUnitName(sid, listener));
  }

  private attach(deviceId: string, name: string): void {
    this.detach(deviceId, name);
    const dev = this.ctx.resolveDevice(deviceId) as unknown as TcpCapableEquipment | null;
    const db = this.ctx.resolveDatabase(deviceId);
    const listener = db?.instance.listenerNamed(name) ?? null;
    if (!dev || typeof dev.getTcpStack !== 'function' || !db || listener === null) return;
    const host: BindingHost = { getTcpStack: () => dev.getTcpStack!() } as BindingHost;
    const listenerPid = this.daemonPid(dev, db.instance.config.sid, name);
    if (listenerPid !== undefined) listener.processId = listenerPid;
    const binding = new OracleListenerNetworkBinding({
      host, listener,
      listenerPid,
    });
    binding.setCallHandler(
      new OracleNetServerHandler(() => this.ctx.resolveDatabase(deviceId), (peer, serverPid) => {
        const stack = dev.getTcpStack!() as SocketOwnershipTable;
        const socket = stack.listSockets().find(({ remoteIp, remotePort }) => remoteIp === peer.remoteIp && remotePort === peer.remotePort);
        const owner = serverPid ?? listenerPid;
        if (socket !== undefined && owner !== undefined) stack.setSocketOwner(socket, owner);
      }));
    try {
      binding.attach();
      this.bindings.set(bindingKey(deviceId, name), binding);
    } catch { /* the listener flipped state again before we attached */ }
  }

  private detach(deviceId: string, name: string): void {
    const binding = this.bindings.get(bindingKey(deviceId, name));
    if (!binding) return;
    try { binding.detach(); } catch { /* idempotent */ }
    this.bindings.delete(bindingKey(deviceId, name));
  }
}
