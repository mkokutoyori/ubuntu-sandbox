export interface RelationReference {
  qualifier: string | null;
  name: string;
  index: number;
  nameIndex: number;
}

const FROM_REFERENCE = /\b(?:FROM|JOIN|UPDATE)\s+(?:"?([\w$#\uE000-\uEFFF]+)"?\s*\.\s*)?"?([\w$#\uE000-\uEFFF]+)"?/gi;
const INSERT_TARGET = /\b(?:INSERT\s+INTO|MERGE\s+INTO|LOCK\s+TABLE)\s+(?:"?([\w$#\uE000-\uEFFF]+)"?\s*\.\s*)?"?([\w$#\uE000-\uEFFF]+)"?/gi;
const NON_RELATIONS = new Set(['DUAL', 'SELECT', 'TABLE', 'THE', 'ONLY', 'LATERAL', 'XMLTABLE', 'JSON_TABLE']);
export const PSEUDO_COLUMNS = new Set(['ROWNUM', 'ROWID', 'LEVEL', 'SYSDATE', 'SYSTIMESTAMP', 'USER', 'NULL', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'SESSIONTIMEZONE', 'DBTIMEZONE', 'UID', 'DEFAULT']);

function commonTableNames(sql: string): Set<string> {
  const names = new Set<string>();
  for (const match of sql.matchAll(/(?:\bWITH\s+|,\s*)(\w+)\s*(?:\([^)]*\)\s*)?AS\s*\(/gi)) names.add(match[1].toUpperCase());
  return names;
}

export function relationReferences(sql: string): RelationReference[] {
  const ctes = commonTableNames(sql);
  const found: RelationReference[] = [];
  for (const match of [...sql.matchAll(INSERT_TARGET), ...sql.matchAll(FROM_REFERENCE)]) {
    const qualifier = match[1] ?? null;
    const name = match[2];
    const upper = name.toUpperCase();
    const before = sql.slice(0, match.index);
    const after = sql.slice(match.index + match[0].length);
    if (NON_RELATIONS.has(upper) || PSEUDO_COLUMNS.has(upper) || (qualifier === null && ctes.has(upper))) continue;
    if (/\bFOR\s+$/i.test(before) || /\b(?:EXTRACT|TRIM)\s*\([^()]*$/i.test(before) || after.startsWith('@')) continue;
    found.push({ qualifier, name, index: match.index, nameIndex: match.index + match[0].length - name.length - (match[0].endsWith('"') ? 1 : 0) });
  }
  return found;
}
