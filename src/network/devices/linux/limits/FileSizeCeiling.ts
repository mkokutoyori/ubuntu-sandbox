export interface FileSizeCeiling {
  readonly bytes: number;
  exceeded(): void;
}

const WRITES_ONLY_ITS_OWN_FILES: ReadonlySet<string> = new Set(['cp', 'dd', 'fallocate', 'tee', 'truncate']);

export const writesOnlyItsOwnFiles = (program: string): boolean => WRITES_ONLY_ITS_OWN_FILES.has(program);
