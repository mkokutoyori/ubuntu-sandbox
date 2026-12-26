import type { MappedFile, VirtualFileSystem } from '../VirtualFileSystem';
import { LIBC_PATH } from './AddressSpace';

export interface ProgramImage {
  readonly exe: MappedFile | null;
  readonly lib: MappedFile | null;
}

export interface ImageLoader {
  load(program: string): ProgramImage;
  unload(image: ProgramImage): void;
}

export const NO_IMAGE: ProgramImage = { exe: null, lib: null };

export const NO_IMAGES: ImageLoader = { load: () => NO_IMAGE, unload: () => undefined };

export class ProgramImages implements ImageLoader {
  constructor(
    private readonly vfs: VirtualFileSystem,
    private readonly locate: (program: string) => string | null,
  ) {}

  load(program: string): ProgramImage {
    const path = program === '' ? null : this.locate(program);
    const exe = path === null ? null : this.vfs.mapFile(path);
    return exe === null ? NO_IMAGE : { exe, lib: this.vfs.mapFile(LIBC_PATH) };
  }

  unload(image: ProgramImage): void {
    image.exe?.unmap();
    image.lib?.unmap();
  }
}
