export interface ConditionFiles {
  exists(path: string): boolean;
  isDirectory(path: string): boolean;
  isSymbolicLink(path: string): boolean;
  isMountPoint(path: string): boolean;
  isReadOnlyFileSystem(path: string): boolean;
  isRegularFile(path: string): boolean;
  isExecutable(path: string): boolean;
  size(path: string): number;
  names(path: string): readonly string[] | null;
  read(path: string): string | null;
  matchesGlob(pattern: string): boolean;
  modifiedMs(path: string): number | null;
}

export interface ConditionIdentity {
  readonly uid: number;
  readonly gids: readonly number[];
  readonly name: string;
  readonly isManager: boolean;
  uidOf(name: string): number | null;
  gidOf(name: string): number | null;
}

export interface ConditionHost {
  readonly files: ConditionFiles;
  readonly identity: ConditionIdentity;
  readonly environment: Readonly<Record<string, string>>;
  readonly hostname: string;
  readonly machineId: string;
  readonly kernelRelease: string;
  readonly architecture: string;
  readonly virtualization: string;
  readonly memoryBytes: number;
  readonly cpus: number;
  readonly cpuFlags: readonly string[];
}
