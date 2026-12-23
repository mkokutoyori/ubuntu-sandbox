export const OBJECT_PRIVILEGE_FLAGS = 32;

export const TABLE_PRIVILEGE_NAMES: ReadonlyMap<number, string> = new Map([
  [0, 'ALTER'], [1, 'AUDIT'], [2, 'COMMENT'], [3, 'DELETE'], [4, 'GRANT'], [5, 'INDEX'], [6, 'INSERT'], [7, 'LOCK'],
  [8, 'RENAME'], [9, 'SELECT'], [10, 'UPDATE'], [11, 'REFERENCES'], [12, 'EXECUTE'], [17, 'READ'], [18, 'WRITE'],
  [20, 'ENQUEUE'], [21, 'DEQUEUE'], [22, 'UNDER'], [23, 'ON COMMIT REFRESH'], [24, 'QUERY REWRITE'], [26, 'DEBUG'],
  [27, 'FLASHBACK'], [28, 'MERGE VIEW'], [29, 'USE'], [30, 'FLASHBACK ARCHIVE'],
]);
