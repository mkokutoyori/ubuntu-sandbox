/*
 * Memory probe: OracleInstance.appendRedo flattens the string cells of every change it
 * buffers (flattenRowStrings), so a value built by rpad/|| no longer drags its whole
 * concatenation tree into the redo buffer. Measured in a real Chromium heap on a 15000-row
 * table: 20 update commits cost +41 MB before, +7 MB after; creating the table 163 -> 139 MB.
 * The heap effect is not observable under node, so both cases are structural witnesses that
 * pass before and after the fix: values and ordering are untouched.
 */
import { describe, it, expect } from 'vitest';
import { flattenRowStrings } from '@/database/engine/storage/flattenRowStrings';
import { OracleInstance } from '@/database/oracle/OracleInstance';

describe('redo buffer keeps flat row strings', () => {
  it('flattening leaves the cell values unchanged', () => {
    const row = ['a'.repeat(50) + 'b'.repeat(50), 7, null];
    const copy = [...row];
    flattenRowStrings(row);
    expect(row).toEqual(copy);
  });

  it('appendRedo keeps every change in order with its SCN', () => {
    const instance = new OracleInstance();
    const before = ['x'.repeat(10) + 'y'];
    const after = ['z'.repeat(10) + 'w'];
    instance.appendRedo([
      { seq: 1, schema: 'S', table: 'T', kind: 'update', before, after },
      { seq: 2, schema: 'S', table: 'T', kind: 'insert', row: after },
    ], 42);
    const drained = instance.drainRedo();
    expect(drained.map(r => [r.seq, r.scn])).toEqual([[1, 42], [2, 42]]);
    expect(instance.drainRedo()).toEqual([]);
  });
});
