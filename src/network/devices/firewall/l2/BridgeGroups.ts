export const LAST_BRIDGE_GROUP = 250;
export const MAX_GROUP_MEMBERS = 64;

const VIRTUAL_INTERFACE = /^BVI(\d+)$/i;

export function bridgeInterfaceName(group: number): string { return `BVI${group}`; }

export function bridgeGroupOfInterface(name: string): number | undefined {
  const typed = VIRTUAL_INTERFACE.exec(name);
  return typed === null ? undefined : Number(typed[1]);
}

export function isBridgeGroupNumber(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= LAST_BRIDGE_GROUP;
}

export class BridgeGroups {
  private readonly groups = new Map<string, number>();

  hasRoomIn(group: number): boolean { return this.membersOf(group).length < MAX_GROUP_MEMBERS; }

  join(iface: string, group: number): void { this.groups.set(iface, group); }

  leave(iface: string): boolean { return this.groups.delete(iface); }

  groupOf(iface: string): number | undefined { return this.groups.get(iface); }

  membersOf(group: number): readonly string[] {
    return [...this.groups].filter(([, joined]) => joined === group).map(([iface]) => iface);
  }

  peersOf(iface: string): readonly string[] {
    const group = this.groups.get(iface);
    return group === undefined ? [] : this.membersOf(group).filter((member) => member !== iface);
  }

  inUse(): readonly number[] { return [...new Set(this.groups.values())].sort((a, b) => a - b); }

  clear(): void { this.groups.clear(); }
}
