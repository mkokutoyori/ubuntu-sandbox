import type { VirtualFileSystem } from '../VirtualFileSystem';
import { POSTFIX_MAIN_CF, debianMainCf } from './PostfixConfig';

const LOCAL_DOMAIN = 'localdomain';

const ALIASES = '/etc/aliases';
const DEBIAN_ALIASES = '# See man 5 aliases for format\npostmaster:    root\n';

export function provisionPostfix(host: { readonly vfs: VirtualFileSystem }, hostname: string): void {
  if (host.vfs.readFile(ALIASES) === null) host.vfs.writeFile(ALIASES, DEBIAN_ALIASES, 0, 0, 0o022);
  if (host.vfs.readFile(POSTFIX_MAIN_CF) !== null) return;
  const dot = hostname.indexOf('.');
  host.vfs.mkdirp(POSTFIX_MAIN_CF.slice(0, POSTFIX_MAIN_CF.lastIndexOf('/')), 0o755, 0, 0);
  host.vfs.writeFile(POSTFIX_MAIN_CF, debianMainCf(hostname, dot === -1 ? LOCAL_DOMAIN : hostname.slice(dot + 1)), 0, 0, 0o022);
}
