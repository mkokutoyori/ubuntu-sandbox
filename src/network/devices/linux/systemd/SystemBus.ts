export class SystemBus {
  private lastClient = 0;

  connectClient(): number {
    this.lastClient += 1;
    return this.lastClient;
  }
}
