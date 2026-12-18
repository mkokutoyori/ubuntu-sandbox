import { SHIPPED_STUB_CONTENT } from '../service/CriticalFiles';

export const MACCHANGER_VERSION = '1.7.0';
export const MACCHANGER_LIST_DIR = '/usr/share/macchanger';

export const MACCHANGER_OUI_LIST = [
  '00:00:0c Cisco Systems, Inc',
  '00:0c:29 VMware, Inc.',
  '00:50:56 VMware, Inc.',
  '',
].join('\n');

export const MACCHANGER_WIRELESS_LIST = [
  '00:02:2d Agere Systems',
  '',
].join('\n');

export interface MacchangerFiles {
  exists(path: string): boolean;
  mkdirp(path: string, mode: number, uid: number, gid: number): unknown;
  writeFile(path: string, content: string, uid: number, gid: number, umask: number): unknown;
}

export const MACCHANGER_BINARY = '/usr/bin/macchanger';

export function seedMacchangerLists(files: MacchangerFiles): void {
  if (!files.exists(MACCHANGER_BINARY)) files.writeFile(MACCHANGER_BINARY, SHIPPED_STUB_CONTENT, 0, 0, 0o022);
  if (!files.exists(MACCHANGER_LIST_DIR)) files.mkdirp(MACCHANGER_LIST_DIR, 0o755, 0, 0);
  if (!files.exists(`${MACCHANGER_LIST_DIR}/OUI.list`)) files.writeFile(`${MACCHANGER_LIST_DIR}/OUI.list`, MACCHANGER_OUI_LIST, 0, 0, 0o022);
  if (!files.exists(`${MACCHANGER_LIST_DIR}/wireless.list`)) files.writeFile(`${MACCHANGER_LIST_DIR}/wireless.list`, MACCHANGER_WIRELESS_LIST, 0, 0, 0o022);
}
