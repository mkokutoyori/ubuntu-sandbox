import type { VirtualFileSystem } from '../VirtualFileSystem';
import { POSTFIX_MAIN_CF, debianMainCf } from './PostfixConfig';
import { DEBIAN_MASTER_CF, POSTFIX_MASTER_CF } from './PostfixMasterFile';

export const SENDMAIL_PATH = '/usr/sbin/sendmail';
const SENDMAIL_LINK = '/usr/lib/sendmail';
const LOCAL_DOMAIN = 'localdomain';

const ALIASES = '/etc/aliases';
const DEBIAN_ALIASES = '# See man 5 aliases for format\npostmaster:    root\n';

const QUEUE_DIRECTORY = '/var/spool/postfix';
export const MAILDROP_DIRECTORY = `${QUEUE_DIRECTORY}/maildrop`;
const OWNED_BY_POSTFIX = ['active', 'bounce', 'corrupt', 'defer', 'deferred', 'flush', 'hold', 'incoming', 'private', 'saved', 'trace'];

const idIn = (vfs: VirtualFileSystem, database: string, name: string): number =>
  Number(new RegExp(`^${name}:[^:]*:(\\d+):`, 'm').exec(vfs.readFile(database) ?? '')?.[1] ?? 0);

function createQueue(vfs: VirtualFileSystem): void {
  const [owner, submitters] = [idIn(vfs, '/etc/passwd', 'postfix'), idIn(vfs, '/etc/group', 'postdrop')];
  const directory = (path: string, mode: number, uid: number, gid: number): void => {
    if (!vfs.exists(path)) vfs.mkdirp(path, mode, uid, gid);
    vfs.chown(path, uid, gid);
    vfs.chmod(path, mode);
  };
  directory(QUEUE_DIRECTORY, 0o755, 0, 0);
  directory(`${QUEUE_DIRECTORY}/pid`, 0o755, 0, 0);
  for (const name of OWNED_BY_POSTFIX) directory(`${QUEUE_DIRECTORY}/${name}`, 0o700, owner, 0);
  directory(MAILDROP_DIRECTORY, 0o1730, owner, submitters);
  directory(`${QUEUE_DIRECTORY}/public`, 0o2710, owner, submitters);
}

function installedMainCf(hostname: string): string {
  const dot = hostname.indexOf('.');
  return debianMainCf(hostname, dot === -1 ? LOCAL_DOMAIN : hostname.slice(dot + 1));
}

export function renameInstalledPostfix(vfs: VirtualFileSystem, former: string, hostname: string): boolean {
  if (vfs.readFile(POSTFIX_MAIN_CF) !== installedMainCf(former)) return false;
  vfs.rewriteAsInstalled(POSTFIX_MAIN_CF, () => installedMainCf(hostname));
  return true;
}

export function provisionPostfix(host: { readonly vfs: VirtualFileSystem }, hostname: string): void {
  if (host.vfs.readFile(ALIASES) === null) host.vfs.writeFile(ALIASES, DEBIAN_ALIASES, 0, 0, 0o022);
  if (!host.vfs.exists(SENDMAIL_LINK)) host.vfs.shipProgram(SENDMAIL_LINK);
  createQueue(host.vfs);
  host.vfs.mkdirp(POSTFIX_MAIN_CF.slice(0, POSTFIX_MAIN_CF.lastIndexOf('/')), 0o755, 0, 0);
  if (host.vfs.readFile(POSTFIX_MASTER_CF) === null) host.vfs.writeFile(POSTFIX_MASTER_CF, DEBIAN_MASTER_CF, 0, 0, 0o022);
  if (host.vfs.readFile(POSTFIX_MAIN_CF) !== null) return;
  host.vfs.writeFile(POSTFIX_MAIN_CF, installedMainCf(hostname), 0, 0, 0o022);
}
