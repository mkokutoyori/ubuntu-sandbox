import { IPAddress, MACAddress } from '../../../core/types';

export type UndefinedHostAction = 'allow' | 'block';

export interface IpMacBindingEntry {
  readonly id: number;
  readonly ip: string;
  readonly mac: string;
  readonly name: string;
  readonly enabled: boolean;
}

export interface IpMacBindingSetting {
  readonly bindThroughFirewall: boolean;
  readonly bindToFirewall: boolean;
  readonly undefinedHost: UndefinedHostAction;
}

export type IpMacBindingScope = 'through' | 'to';

const DEFAULT_SETTING: IpMacBindingSetting = Object.freeze({
  bindThroughFirewall: false, bindToFirewall: false, undefinedHost: 'block',
});

export class IpMacBindings {
  private readonly entries = new Map<number, IpMacBindingEntry>();
  private setting: IpMacBindingSetting = DEFAULT_SETTING;

  configure(setting: IpMacBindingSetting): void {
    this.setting = setting;
  }

  current(): IpMacBindingSetting {
    return this.setting;
  }

  upsert(entry: IpMacBindingEntry): void {
    this.entries.set(entry.id, entry);
  }

  remove(id: number): boolean {
    return this.entries.delete(id);
  }

  permits(source: IPAddress, mac: MACAddress, scope: IpMacBindingScope): boolean {
    const enforced = scope === 'through' ? this.setting.bindThroughFirewall : this.setting.bindToFirewall;
    if (!enforced) return true;

    const bound = [...this.entries.values()].filter(
      entry => entry.enabled && entry.ip === source.toString());
    if (bound.length === 0) return this.setting.undefinedHost === 'allow';
    return bound.some(entry => entry.mac.toLowerCase() === mac.toString().toLowerCase());
  }
}
