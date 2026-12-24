import { ORACLE_ERRORS } from '../OracleConfig';

const TABLE = String.raw`^alter\s+table\s+\S+`;

const ANSWERS_BY_STATEMENT_READ: ReadonlyArray<readonly [RegExp, string]> = [
  [new RegExp(String.raw`${TABLE}\s+rename\s+(?:column|constraint)\b`, 'i'), ORACLE_ERRORS.ORA_23290],
  [/^alter\s+(?:table|index)\s+\S+\s+rename\s+to\b/i, ORACLE_ERRORS.ORA_14047],
  [new RegExp(String.raw`${TABLE}\s+move\b`, 'i'), ORACLE_ERRORS.ORA_14133],
  [new RegExp(String.raw`${TABLE}\s+(?:drop\s+(?:column\b|unused\b|\()|set\s+unused\b|(?:enable|disable)\s+constraint\b|modify\s+constraint\b)`, 'i'), ORACLE_ERRORS.ORA_00933],
  [new RegExp(TABLE, 'i'), ORACLE_ERRORS.ORA_01735],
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
  [/^alter\s+system\s+flush\s+redo\b/i, ORACLE_ERRORS.ORA_00922],
  [/^alter\s+system\s+set\b/i, ORACLE_ERRORS.ORA_02065],
  [/^truncate\b/i, ORACLE_ERRORS.ORA_03291],
  [/^analyze\b[\s\S]*\bvalidate\s+structure$/i, ORACLE_ERRORS.ORA_01490],
  [/^analyze\b/i, ORACLE_ERRORS.ORA_00905],
];

export function answerToStrayWordAfter(statementRead: string): string {
  const read = statementRead.trim();
  return ANSWERS_BY_STATEMENT_READ.find(([shape]) => shape.test(read))?.[1] ?? ORACLE_ERRORS.ORA_00933;
}
