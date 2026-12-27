const RIGHT_MASKS: Readonly<Record<string, number>> = {
  fullcontrol: 0x1f01ff, modify: 0x1301bf, readandexecute: 0x1200a9, read: 0x120089, write: 0x100116,
  readdata: 0x1, listdirectory: 0x1, writedata: 0x2, createfiles: 0x2, appenddata: 0x4, createdirectories: 0x4,
  readextendedattributes: 0x8, writeextendedattributes: 0x10, execute: 0x20, executefile: 0x20, traverse: 0x20,
  deletesubdirectoriesandfiles: 0x40, readattributes: 0x80, writeattributes: 0x100,
  delete: 0x10000, readpermissions: 0x20000, changepermissions: 0x40000, takeownership: 0x80000, synchronize: 0x100000,
};

export function fileRightsMask(permissions: readonly string[]): number {
  return permissions.reduce((mask, permission) => mask | (RIGHT_MASKS[permission.trim().toLowerCase()] ?? 0), 0);
}

const COMPOSED_RIGHTS = ['FullControl', 'Modify', 'ReadAndExecute', 'Read', 'Write'] as const;

export function fileRightsNames(mask: number): string[] {
  const names: string[] = [];
  let left = mask;
  for (const name of [...COMPOSED_RIGHTS, ...Object.values(RIGHT_NAMES)]) {
    const bits = fileRightsMask([name]);
    if ((mask & bits) !== bits || (left & bits) === 0) continue;
    names.push(name);
    left &= ~bits;
  }
  return names;
}

export const RIGHT_NAMES: Readonly<Record<string, string>> = {
  DE: 'Delete', RC: 'ReadPermissions', WDAC: 'ChangePermissions', WO: 'TakeOwnership', S: 'Synchronize', RD: 'ReadData', WD: 'WriteData',
  AD: 'AppendData', REA: 'ReadExtendedAttributes', WEA: 'WriteExtendedAttributes', X: 'Execute', DC: 'DeleteSubdirectoriesAndFiles',
  RA: 'ReadAttributes', WA: 'WriteAttributes',
};
