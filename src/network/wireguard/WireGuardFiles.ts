import { SHIPPED_STUB_CONTENT } from '@/network/devices/linux/service/CriticalFiles';

export const WG_BINARY = '/usr/bin/wg';
export const WG_CONFIG_DIRECTORY = '/etc/wireguard';

export interface WireGuardFiles {
  exists(path: string): boolean;
  writeFile(path: string, content: string, uid: number, gid: number, umask: number): void;
  mkdirp(path: string, mode: number, uid: number, gid: number): void;
}

export function seedWireGuardTools(files: WireGuardFiles): void {
  if (!files.exists(WG_BINARY)) files.writeFile(WG_BINARY, SHIPPED_STUB_CONTENT, 0, 0, 0o022);
  if (!files.exists(WG_CONFIG_DIRECTORY)) files.mkdirp(WG_CONFIG_DIRECTORY, 0o700, 0, 0);
}
