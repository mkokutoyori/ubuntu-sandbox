import type { CellValue } from '../../engine/storage/BaseStorage';

export class RawValue extends String {
  constructor(hex: string) {
    super(hex.toUpperCase());
  }
}

export const rawCell = (hex: string): CellValue => new RawValue(hex) as unknown as CellValue;
