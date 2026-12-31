import type { IEventBus } from '@/events/EventBus';
import type { PimAgent } from './PimAgent';

export function followMembership(bus: IEventBus, deviceId: string, pim: PimAgent): Array<() => void> {
  return [
    bus.subscribe('igmp.group.joined', ({ payload }) => { if (payload.deviceId === deviceId) pim.joinGroup(payload.groupAddress, payload.iface); }),
    bus.subscribe('igmp.group.left', ({ payload }) => { if (payload.deviceId === deviceId) pim.leaveGroup(payload.groupAddress, payload.iface); }),
  ];
}
