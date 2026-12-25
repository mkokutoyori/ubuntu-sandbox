import { ORACLE_ERRORS } from '../OracleConfig';

const TABLE = String.raw`^alter\s+table\s+\S+`;

const PARTITION_CHANGE = (verb: string): RegExp => new RegExp(String.raw`${TABLE}\s+${verb}\s+partitions?\b`, 'i');

const ANSWERS_BY_STATEMENT_READ: ReadonlyArray<readonly [RegExp, string]> = [
  [PARTITION_CHANGE('(?:move|merge|add)'), ORACLE_ERRORS.ORA_14020],
  [PARTITION_CHANGE('exchange'), ORACLE_ERRORS.ORA_14094],
  [new RegExp(String.raw`${PARTITION_CHANGE('(?:truncate|drop|split)').source}[\s\S]*\bupdate\s+(?:global\s+)?indexes$`, 'i'), ORACLE_ERRORS.ORA_14126],
  [PARTITION_CHANGE('split'), ORACLE_ERRORS.ORA_14126],
  [PARTITION_CHANGE('truncate'), ORACLE_ERRORS.ORA_14054],
  [new RegExp(String.raw`${PARTITION_CHANGE('modify').source}\s+\S+$`, 'i'), ORACLE_ERRORS.ORA_14049],
  [PARTITION_CHANGE('(?:drop|modify|rename)'), ORACLE_ERRORS.ORA_14048],
  [PARTITION_CHANGE('coalesce'), ORACLE_ERRORS.ORA_14174],
  [new RegExp(String.raw`${TABLE}\s+shrink\b`, 'i'), ORACLE_ERRORS.ORA_10630],
  [new RegExp(String.raw`${TABLE}\s+rename\s+(?:column|constraint)\b`, 'i'), ORACLE_ERRORS.ORA_23290],
  [/^alter\s+(?:table|index)\s+\S+\s+rename\s+to\b/i, ORACLE_ERRORS.ORA_14047],
  [new RegExp(String.raw`${TABLE}\s+move\b`, 'i'), ORACLE_ERRORS.ORA_14133],
  [new RegExp(String.raw`${TABLE}\s+(?:drop\s+(?:column\b|unused\b|\()|set\s+unused\b|(?:enable|disable)\s+constraint\b|modify\s+constraint\b)`, 'i'), ORACLE_ERRORS.ORA_00933],
  [new RegExp(TABLE, 'i'), ORACLE_ERRORS.ORA_01735],
  [/^alter\s+index\s+\S+\s+rebuild\s+partition\b/i, ORACLE_ERRORS.ORA_14010],
  [/^alter\s+index\b/i, ORACLE_ERRORS.ORA_02243],
  [/^alter\s+tablespace\b[\s\S]*\bautoextend\b/i, ORACLE_ERRORS.ORA_00900],
  [/^set\s+transaction$/i, ORACLE_ERRORS.ORA_00900],
  [/^commit\b/i, ORACLE_ERRORS.ORA_02185],
  [/^rollback(?:\s+work)?$/i, ORACLE_ERRORS.ORA_02181],
  [/^drop\s+(?:user|role)\s+\S+$/i, ORACLE_ERRORS.ORA_00921],
  [/^drop\s+tablespace\b/i, ORACLE_ERRORS.ORA_02173],
  [/^drop\s+profile\b/i, ORACLE_ERRORS.ORA_00950],
  [/^(?:create|alter)\s+(?:user|role)\b/i, ORACLE_ERRORS.ORA_00922],
  [/^alter\s+view\b/i, ORACLE_ERRORS.ORA_00922],
  [/^(?:create|alter)\s+profile\b/i, ORACLE_ERRORS.ORA_02376],
  [/^create\s+(?:or\s+replace\s+)?directory\b/i, ORACLE_ERRORS.ORA_00901],
  [/^create\s+(?:(?:bigfile|smallfile|temporary|undo)\s+)*tablespace\b/i, ORACLE_ERRORS.ORA_02180],
  [/^create\s+(?:(?:unique|bitmap)\s+)?index\b/i, ORACLE_ERRORS.ORA_02158],
  [/^create\s+(?:global\s+temporary\s+)?table\b(?![\s\S]*\bas\s+(?:select|with)\b)/i, ORACLE_ERRORS.ORA_00922],
  [/^alter\s+sequence\s+\S+$/i, ORACLE_ERRORS.ORA_02286],
  [/^alter\s+session\s+set\b/i, ORACLE_ERRORS.ORA_02248],
  [/^alter\s+session\b/i, ORACLE_ERRORS.ORA_00922],
  [/^alter\s+system\s+archive\s+log\b/i, ORACLE_ERRORS.ORA_00946],
  [/^alter\s+database\s+open$/i, ORACLE_ERRORS.ORA_02288],
  [/^alter\s+system\s+flush\s+redo\b/i, ORACLE_ERRORS.ORA_00922],
  [/^alter\s+system\s+set\b/i, ORACLE_ERRORS.ORA_02065],
  [/^truncate\b/i, ORACLE_ERRORS.ORA_03291],
  [/^analyze\b[\s\S]*\bvalidate\s+structure\b/i, ORACLE_ERRORS.ORA_01490],
  [/^analyze\b[\s\S]*(?:\bcolumns\b[\s\S]*\bsize\s+\d+|\bdelete\s+statistics)$/i, ORACLE_ERRORS.ORA_00933],
  [/^analyze\b/i, ORACLE_ERRORS.ORA_00905],
];

export function answerToStrayWordAfter(statementRead: string): string {
  const read = statementRead.trim();
  return ANSWERS_BY_STATEMENT_READ.find(([shape]) => shape.test(read))?.[1] ?? ORACLE_ERRORS.ORA_00933;
}
