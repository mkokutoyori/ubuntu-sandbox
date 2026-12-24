import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { LinuxLogManager } from '../../LinuxLogManager';

export class IamAuthLogProjection {
  private readonly unsubscribe: Unsubscribe;

  constructor(bus: IEventBus, logManager: LinuxLogManager, deviceId: string) {
    this.unsubscribe = bus.subscribe('linux.iam.tool.logged', ({ payload }) => {
      if (payload.deviceId === deviceId) logManager.logAuth(payload.program, payload.message, payload.pid, undefined, 'info', 'authpriv');
    });
  }

  dispose(): void {
    this.unsubscribe();
  }
}
