/**
 * FileDescriptorTable — les descripteurs ouverts d'un processus, calculés
 * à UN seul endroit (docs/PRD-Pannes.md §F9.3).
 *
 * Un processus a une table de descripteurs, et tout ce qui en parle doit
 * la lire au même endroit : `/proc/<pid>/fd`, `lsof`, et le contrôle de
 * `RLIMIT_NOFILE` qui décide si un `open()` de plus est possible. Avant ce
 * module, la numérotation vivait dans `materializeProcFd` — elle était
 * donc RENDUE mais jamais COMPTÉE, et un second lecteur aurait dû la
 * réinventer. Deux numérotations d'une même table finiraient par diverger,
 * et une machine où `ls /proc/<pid>/fd` et `lsof` ne s'accordent pas est
 * pire qu'une machine où les deux se trompent : rien dans le diagnostic ne
 * tomberait juste.
 *
 * Les trois sources sont celles d'un vrai processus, dans l'ordre où le
 * noyau les attribue : 0/1/2 d'abord (le shell les a ouverts avant
 * l'exec), puis les fichiers, puis les sockets.
 */

import type { OSFileDescription } from '../../os/OSProcess';

/** Un descripteur ouvert : son numéro et ce vers quoi il pointe. */
export interface OpenDescriptor {
  readonly fd: number;
  /** La cible que `/proc/<pid>/fd/<n>` montre — un chemin ou `socket:[id]`. */
  readonly target: string;
  readonly writable: boolean;
  readonly file?: OpenFileSource;
}

export interface OpenFileSource {
  readonly fd: number;
  readonly path: string;
  readonly mode?: 'r' | 'w' | 'rw' | 'a';
  readonly description?: OSFileDescription;
}

export const descriptorLinkMode = (descriptor: OpenDescriptor): number => {
  if (!descriptor.writable) return 0o500;
  const mode = descriptor.file?.mode;
  return mode === 'w' || mode === 'a' ? 0o300 : 0o700;
};

const targetOf = (file: OpenFileSource): string => file.description?.currentName() ?? file.path;

/** Ce dont le calcul a besoin, et rien de plus. */
export interface DescriptorSources {
  /** `/dev/pts/0` pour un processus attaché à un terminal. */
  readonly tty?: string;
  readonly pid: number;
  readonly openFiles?: readonly OpenFileSource[];
  readonly socketIds?: readonly number[];
}

export const socketName = (inode: number): string => `socket:[${inode}]`;

/**
 * La table de descripteurs du processus, dans l'ordre des numéros.
 *
 * Un processus sans terminal voit ses 0/1/2 pointer sur une socket, comme
 * un démon lancé par systemd — c'est ce que `/proc/<pid>/fd` montre sur une
 * vraie machine, pas `/dev/null`.
 */
export function openDescriptors(p: DescriptorSources): OpenDescriptor[] {
  const out: OpenDescriptor[] = [];
  const stdTarget = p.tty && p.tty !== '?' ? `/dev/${p.tty}` : socketName(10000 + p.pid);
  const redirected = new Map((p.openFiles ?? []).filter((f) => f.fd < 3).map((f) => [f.fd, f] as const));
  for (const n of [0, 1, 2]) {
    const file = redirected.get(n);
    out.push(file === undefined ? { fd: n, target: stdTarget, writable: true } : { fd: n, target: targetOf(file), writable: file.mode !== 'r', file });
  }

  let nextFd = 3;
  for (const f of p.openFiles ?? []) {
    if (f.fd < 3) continue;
    out.push({ fd: f.fd, target: targetOf(f), writable: f.mode !== 'r', file: f });
    nextFd = Math.max(nextFd, f.fd + 1);
  }
  for (const id of p.socketIds ?? []) {
    const target = socketName(id);
    if (out.some((descriptor) => descriptor.target === target)) continue;
    out.push({ fd: nextFd, target, writable: true });
    nextFd++;
  }
  return out;
}

/**
 * Combien de descripteurs ce processus tient ouverts — le nombre que
 * `RLIMIT_NOFILE` plafonne et que `lsof | wc -l` compte.
 */
export function descriptorCount(p: DescriptorSources): number {
  return openDescriptors(p).length;
}
