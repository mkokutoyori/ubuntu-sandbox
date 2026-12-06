/**
 * Flashback database logs: every COMMIT used to retain a full image of every datafile (measured on the simulator: 51 MB of heap after five commits on a 50 000-row table, one full copy per log). The store keeps the
 * newest image whole and each older one as a reverse delta (common prefix and suffix trimmed), so a log costs the size of what changed. Discrimination (git stash of the tracked sources, the store file being new):
 * the "retains far less" case is the only one that measures the saving and cannot pass with full copies; the restore cases are non-regression witnesses of the round trip.
 */
import { describe, it, expect } from 'vitest';
import { FlashbackImageStore } from '@/database/oracle/storage/FlashbackImageStore';

const table = (rows: number, scn = 0): string => JSON.stringify({ scn, rows: Array.from({ length: rows }, (_, i) => [i, `row-${i}`.padEnd(60, 'x')]) }) + `\ntrailer ${scn}`;

describe('FlashbackImageStore', () => {
  it('stays small when a header at the start and a trailer at the end change with every log', () => {
    const store = new FlashbackImageStore();
    const full = table(3000).length;
    for (let i = 0; i < 20; i++) store.push(`log${i}`, { '/u01/users.dbf': table(3000 + i, 1000 + i) });
    expect(store.retainedCharacters()).toBeLessThan(full * 3);
    expect(store.restore('log0')).toEqual({ '/u01/users.dbf': table(3000, 1000) });
  });
  it('stays small and exact when a row is inserted in the middle', () => {
    const store = new FlashbackImageStore();
    const before = table(3000);
    const parsed = JSON.parse(before.split('\n')[0]) as { scn: number; rows: unknown[][] };
    parsed.rows.splice(1500, 0, [-1, 'inserted']);
    const after = JSON.stringify(parsed) + '\ntrailer 0';
    store.push('a', { '/f': before });
    store.push('b', { '/f': after });
    expect(store.restore('a')).toEqual({ '/f': before });
    expect(store.retainedCharacters()).toBeLessThan(after.length + 3 * 4096);
  });
  it('restores every logged image exactly, newest and oldest', () => {
    const store = new FlashbackImageStore();
    const images = [table(10), table(11), table(15), table(15), table(30)];
    images.forEach((image, i) => store.push(`log${i}`, { '/u01/users.dbf': image }));
    images.forEach((image, i) => expect(store.restore(`log${i}`)).toEqual({ '/u01/users.dbf': image }));
  });
  it('retains far less than one full copy per log', () => {
    const store = new FlashbackImageStore();
    const base = 2000;
    const full = table(base).length;
    for (let i = 0; i < 20; i++) store.push(`log${i}`, { '/u01/users.dbf': table(base + i) });
    expect(store.retainedCharacters()).toBeLessThan(full * 3);
  });
  it('drops the oldest log and keeps the others restorable', () => {
    const store = new FlashbackImageStore();
    const images = [table(5), table(6), table(7)];
    images.forEach((image, i) => store.push(`log${i}`, { '/a': image }));
    store.dropOldest('log0');
    expect(store.restore('log0')).toBeNull();
    expect(store.restore('log1')).toEqual({ '/a': images[1] });
    expect(store.restore('log2')).toEqual({ '/a': images[2] });
  });
  it('truncates after a restore point and continues from it', () => {
    const store = new FlashbackImageStore();
    const images = [table(5), table(6), table(7)];
    images.forEach((image, i) => store.push(`log${i}`, { '/a': image }));
    store.truncateAfter('log1');
    expect(store.restore('log2')).toBeNull();
    expect(store.restore('log1')).toEqual({ '/a': images[1] });
    store.push('log3', { '/a': table(9) });
    expect(store.restore('log1')).toEqual({ '/a': images[1] });
    expect(store.restore('log3')).toEqual({ '/a': table(9) });
  });
});
