import { parseRegFile, renderRegFile } from '../WinRegFile';
import { parseRegistryAddress, type PSRegistryProvider, type RegistryAddress } from '../PSRegistryProvider';
import type { WindowsGroup, WindowsUser, WindowsUserManager } from '../WindowsUserManager';
import type { SystemStatePort } from './WindowsImageBackup';

const MACHINE_HIVES = ['HKEY_LOCAL_MACHINE\\SOFTWARE', 'HKEY_LOCAL_MACHINE\\SYSTEM'];

interface SavedAccounts {
  readonly users: readonly WindowsUser[];
  readonly groups: readonly WindowsGroup[];
  readonly passwords: Readonly<Record<string, string>>;
  readonly nextRelativeId: number;
}

interface SavedState {
  readonly hives: readonly string[];
  readonly accounts: SavedAccounts;
}

const revived = (user: WindowsUser): WindowsUser => ({
  ...user,
  passwordLastSet: user.passwordLastSet === null ? null : new Date(user.passwordLastSet),
  lastLogon: user.lastLogon === null ? null : new Date(user.lastLogon),
  lockedUntil: user.lockedUntil === null ? null : new Date(user.lockedUntil),
  accountExpires: user.accountExpires === null ? null : new Date(user.accountExpires),
});

export class WindowsSystemState implements SystemStatePort {
  constructor(private readonly registry: PSRegistryProvider, private readonly accounts: () => WindowsUserManager) {}

  capture(): string {
    const manager = this.accounts();
    const users = manager.getAllUsers();
    const state: SavedState = {
      hives: MACHINE_HIVES.map(hive => renderRegFile(this.registry, this.addressOf(hive))),
      accounts: {
        users,
        groups: manager.getAllGroups(),
        passwords: Object.fromEntries(users.map(user => [user.name, manager.getPlaintextPassword(user.name)] as const).filter((held): held is readonly [string, string] => held[1] !== null)),
        nextRelativeId: manager.nextRelativeId,
      },
    };
    return JSON.stringify(state);
  }

  restore(saved: string): void {
    const state = JSON.parse(saved) as SavedState;
    for (const [index, hive] of MACHINE_HIVES.entries()) this.restoreHive(this.addressOf(hive), state.hives[index]);
    const manager = this.accounts();
    const missing = (live: ReadonlyArray<{ name: string }>, held: ReadonlyArray<{ name: string }>): string[] => {
      const known = new Set(held.map(({ name }) => name.toLowerCase()));
      return live.map(({ name }) => name).filter(name => !known.has(name.toLowerCase()));
    };
    const { users, groups, passwords, nextRelativeId } = state.accounts;
    manager.restoreAccounts(users.map(revived), groups, {
      users: missing(manager.getAllUsers(), users), groups: missing(manager.getAllGroups(), groups),
    }, passwords, nextRelativeId);
  }

  private addressOf(path: string): RegistryAddress { return parseRegistryAddress(path)!; }

  private restoreHive(hive: RegistryAddress, text: string): void {
    const keys = parseRegFile(text);
    if (keys === null) throw new Error('unreadable hive');
    const held = new Set(keys.map(key => key.path.toLowerCase()));
    this.dropUnknown(hive, `HKEY_LOCAL_MACHINE\\${hive.segments.join('\\')}`, held);
    for (const key of keys) {
      const address = this.addressOf(key.path);
      this.registry.createKey(address);
      const names = new Set(key.values.map(value => value.name.toLowerCase()));
      for (const value of this.registry.keyView(address)?.values ?? []) if (!names.has(value.name.toLowerCase())) this.registry.deleteValue(address, value.name);
      for (const value of key.values) this.registry.setValue(address, value.name, value.type, value.value);
    }
  }

  private dropUnknown(address: RegistryAddress, path: string, held: ReadonlySet<string>): void {
    for (const name of this.registry.keyView(address)?.subkeys ?? []) {
      const child: RegistryAddress = { ...address, segments: [...address.segments, name] };
      const childPath = `${path}\\${name}`;
      if (held.has(childPath.toLowerCase())) this.dropUnknown(child, childPath, held);
      else this.registry.deleteKey(child);
    }
  }
}
