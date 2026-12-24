import type { IPAddress } from '@/network/core/types';
import type { RemoteMountPort, RemoteMountSpace, RemoteMountStat } from '@/network/devices/linux/VirtualFileSystem';
import type { FileType } from '@/network/devices/linux/VirtualFileSystem';
import { Ftype3, NfsStatus } from './wire/NfsConstants';
import type { NfsClient } from './NfsClient';
import type { Fattr3, NfsFileHandle } from './wire/NfsTypes';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { NfsClientCache, nfsCacheOptions } from './NfsClientCache';

const FILE_TYPE_OF: Readonly<Partial<Record<Ftype3, FileType>>> = {
  [Ftype3.NF3REG]: 'file',
  [Ftype3.NF3DIR]: 'directory',
  [Ftype3.NF3LNK]: 'symlink',
  [Ftype3.NF3FIFO]: 'fifo',
  [Ftype3.NF3CHR]: 'chardev',
  [Ftype3.NF3BLK]: 'blockdev',
};

export interface NfsMountBinding {
  readonly mountPoint: string;
  readonly server: IPAddress;
  readonly exportPath: string;
  readonly rootHandle: NfsFileHandle;
  readonly readOnly: boolean;
  readonly options?: readonly string[];
}

interface AttachedMount extends NfsMountBinding {
  readonly cache: NfsClientCache;
  readonly client: NfsClient;
}

function splitTail(path: string): { parent: string; name: string } {
  const trimmed = path.replace(/\/+$/, '');
  const cut = trimmed.lastIndexOf('/');
  return { parent: cut <= 0 ? '/' : trimmed.slice(0, cut), name: trimmed.slice(cut + 1) };
}

export class NfsMountedFileSystem implements RemoteMountPort {
  private readonly bindings: AttachedMount[] = [];

  constructor(private readonly client: NfsClient, private readonly nowMs: () => number) {}

  attach(binding: NfsMountBinding): void {
    this.detach(binding.mountPoint);
    const cache = new NfsClientCache(nfsCacheOptions(binding.options ?? []), this.nowMs);
    this.bindings.push({ ...binding, cache, client: this.client.observedBy(cache) });
  }

  detach(mountPoint: string): NfsMountBinding | undefined {
    const index = this.bindings.findIndex((b) => b.mountPoint === mountPoint);
    return index >= 0 ? this.bindings.splice(index, 1)[0] : undefined;
  }

  get mountCount(): number {
    return this.bindings.length;
  }

  private bindingFor(path: string): AttachedMount | null {
    let best: AttachedMount | null = null;
    for (const binding of this.bindings) {
      const root = binding.mountPoint.replace(/\/+$/, '');
      if (path !== root && !path.startsWith(`${root}/`)) continue;
      if (!best || root.length > best.mountPoint.replace(/\/+$/, '').length) best = binding;
    }
    return best;
  }

  private relativeOf(binding: NfsMountBinding, path: string): string {
    const root = binding.mountPoint.replace(/\/+$/, '');
    return path === root ? '' : path.slice(root.length + 1);
  }

  private handleOf(path: string, opening = false): { binding: AttachedMount; handle: NfsFileHandle } | null {
    const binding = this.bindingFor(path);
    if (!binding) return null;
    const parts = this.relativeOf(binding, path).split('/').filter((part) => part !== '' && part !== '.');
    let handle = binding.rootHandle;
    for (const [index, part] of parts.entries()) {
      const next = this.entryOf(binding, handle, part, opening && index === parts.length - 1);
      if (!next) return null;
      handle = next;
    }
    if (opening && parts.length === 0 && binding.cache.closeToOpen) binding.client.getAttr(binding.server, handle);
    return { binding, handle };
  }

  private entryOf(binding: AttachedMount, directory: NfsFileHandle, name: string, opening: boolean): NfsFileHandle | null {
    const known = this.rememberedEntry(binding, directory, name);
    if (known && (known.handle === null || !opening || !binding.cache.closeToOpen
      || binding.client.getAttr(binding.server, known.handle) !== null)) return known.handle;
    const found = binding.client.lookup(binding.server, directory, name);
    if (found instanceof Uint8Array || found === NfsStatus.NFS3ERR_NOENT) {
      binding.cache.remember(directory, name, found instanceof Uint8Array ? found : null);
    }
    return found instanceof Uint8Array ? found : null;
  }

  private rememberedEntry(binding: AttachedMount, directory: NfsFileHandle, name: string): { readonly handle: NfsFileHandle | null } | null {
    if (!binding.cache.nameIn(directory, name) || !this.attributesOf(binding, directory)) return null;
    return binding.cache.nameIn(directory, name);
  }

  private attributesOf(binding: AttachedMount, handle: NfsFileHandle): Fattr3 | null {
    return binding.cache.freshAttributes(handle) ?? binding.client.getAttr(binding.server, handle);
  }

  covers(path: string): boolean {
    return this.bindingFor(path) !== null;
  }

  private statOf(attributes: Fattr3): RemoteMountStat {
    return {
      type: FILE_TYPE_OF[attributes.type] ?? 'file',
      permissions: attributes.mode,
      uid: attributes.uid,
      gid: attributes.gid,
      size: Number(attributes.size),
      nlink: attributes.nlink,
      fileid: Number(attributes.fileid),
      atime: attributes.atime.seconds * 1000,
      mtime: attributes.mtime.seconds * 1000,
      ctime: attributes.ctime.seconds * 1000,
    };
  }

  stat(path: string): RemoteMountStat | null {
    const attributes = this.currentAttributes(path) ?? (this.forgetEntry(path) ? this.currentAttributes(path) : null);
    return attributes ? this.statOf(attributes) : null;
  }

  private currentAttributes(path: string): Fattr3 | null {
    const found = this.handleOf(path);
    return found && this.attributesOf(found.binding, found.handle);
  }

  private forgetEntry(path: string): boolean {
    const { parent, name } = splitTail(path);
    const directory = this.covers(parent) ? this.handleOf(parent) : null;
    return directory !== null && directory.binding.cache.forgetHandle(directory.handle, name);
  }

  read(path: string): string | null {
    const found = this.handleOf(path, true);
    if (!found) return null;
    const attributes = this.attributesOf(found.binding, found.handle);
    if (!attributes) return null;
    const data = found.binding.client.read(found.binding.server, found.handle, Number(attributes.size));
    return data instanceof Uint8Array ? bytesToFileText(data) : null;
  }

  write(path: string, content: string, uid: number, gid: number, createMode: number, declaredSizeBytes?: number): boolean {
    const binding = this.bindingFor(path);
    if (!binding || binding.readOnly) return false;
    let target = this.handleOf(path, true);
    if (!target) {
      const { parent, name } = splitTail(path);
      const parentHandle = this.handleOf(parent);
      if (!parentHandle) return false;
      const created = binding.client.actAs(uid, gid).create(binding.server, parentHandle.handle, name, createMode);
      if (!(created instanceof Uint8Array)) return false;
      binding.cache.remember(parentHandle.handle, name, created);
      target = { binding, handle: created };
    }
    const data = fileTextToBytes(content);
    const client = binding.client.actAs(uid, gid);
    if (Number(this.attributesOf(binding, target.handle)?.size ?? 0) > data.length
      && client.setSize(binding.server, target.handle, 0) !== NfsStatus.NFS3_OK) return false;
    if (client.write(binding.server, target.handle, data) !== NfsStatus.NFS3_OK) return false;
    if (declaredSizeBytes === undefined || declaredSizeBytes <= data.length) return true;
    return client.setSize(binding.server, target.handle, declaredSizeBytes) === NfsStatus.NFS3_OK;
  }

  truncate(path: string, size: number, uid: number, gid: number): boolean {
    const found = this.handleOf(path, true);
    if (!found || found.binding.readOnly) return false;
    return found.binding.client.actAs(uid, gid).setSize(found.binding.server, found.handle, size) === NfsStatus.NFS3_OK;
  }

  remove(path: string): boolean {
    const binding = this.bindingFor(path);
    if (!binding || binding.readOnly) return false;
    const { parent, name } = splitTail(path);
    const parentHandle = this.handleOf(parent);
    if (!parentHandle) return false;
    const stat = this.stat(path);
    const status = stat?.type === 'directory'
      ? binding.client.removeDirectory(binding.server, parentHandle.handle, name)
      : binding.client.remove(binding.server, parentHandle.handle, name);
    if (status !== NfsStatus.NFS3_OK) {
      binding.cache.forgetName(parentHandle.handle, name);
      return false;
    }
    binding.cache.remember(parentHandle.handle, name, null);
    return true;
  }

  makeDirectory(path: string, permissions: number, uid: number, gid: number): boolean {
    const binding = this.bindingFor(path);
    if (!binding || binding.readOnly) return false;
    const { parent, name } = splitTail(path);
    const parentHandle = this.handleOf(parent);
    if (!parentHandle) return false;
    const made = binding.client.actAs(uid, gid).mkdir(binding.server, parentHandle.handle, name, permissions);
    if (!(made instanceof Uint8Array)) return false;
    binding.cache.remember(parentHandle.handle, name, made);
    return true;
  }

  setTimes(path: string, times: { atimeMs?: number; mtimeMs?: number }, uid: number, gid: number): boolean {
    const found = this.handleOf(path);
    if (!found || found.binding.readOnly) return false;
    return found.binding.client.actAs(uid, gid).setTimes(found.binding.server, found.handle, times) === NfsStatus.NFS3_OK;
  }

  spaceOf(path: string): RemoteMountSpace | null {
    const binding = this.bindingFor(path);
    if (!binding) return null;
    const answer = binding.client.fsStat(binding.server, binding.rootHandle);
    if (!answer || answer.status !== NfsStatus.NFS3_OK) return null;
    return {
      totalBytes: Number(answer.totalBytes),
      freeBytes: Number(answer.freeBytes),
      totalFiles: Number(answer.totalFiles),
      freeFiles: Number(answer.freeFiles),
    };
  }

  list(path: string): readonly string[] | null {
    const found = this.handleOf(path, true);
    if (!found) return null;
    const entries = found.binding.client.readDir(found.binding.server, found.handle);
    if (!Array.isArray(entries)) return null;
    return entries.map((entry) => entry.name).filter((name) => name !== '.' && name !== '..');
  }

  rename(from: string, to: string): boolean {
    const binding = this.bindingFor(from);
    if (!binding || binding.readOnly) return false;
    const fromTail = splitTail(from);
    const toTail = splitTail(to);
    const fromParent = this.handleOf(fromTail.parent);
    const toParent = this.handleOf(toTail.parent);
    if (!fromParent || !toParent) return false;
    const status = binding.client.rename(
      binding.server, fromParent.handle, fromTail.name, toParent.handle, toTail.name);
    binding.cache.forgetName(fromParent.handle, fromTail.name);
    binding.cache.forgetName(toParent.handle, toTail.name);
    return status === NfsStatus.NFS3_OK;
  }
}
