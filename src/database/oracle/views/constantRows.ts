import type { CellValue } from '../../engine/storage/BaseStorage';

type Row = CellValue[];

const conversions = new Map<string, WeakMap<object, Row>>();

export function rowConverter(conversion: string, convert: (row: Row) => Row): (row: Row) => Row {
  let known = conversions.get(conversion);
  if (known === undefined) {
    known = new WeakMap();
    conversions.set(conversion, known);
  }
  const constants = known;
  return row => {
    if (!Object.isFrozen(row)) return convert(row);
    let converted = constants.get(row);
    if (converted === undefined) {
      converted = Object.freeze(convert(row)) as Row;
      constants.set(row, converted);
    }
    return converted;
  };
}
