import { DIA_ERRORS, LRM_ERRORS, NL_ERRORS, OPW_ERRORS, ORACLE_ERRORS, TNS_ERRORS } from '../OracleConfig';
import { RMAN_ERRORS } from '@/terminal/subshells/rman/core/RmanMessages';
import captured from './errorMessageFile.json';

const AS_CATALOGUED = 0;
const AS_CATALOGUED_WITH_NEWLINE = 1;

type CapturedFacility = [component: string, status?: string | 0];
type CapturedMessage = [head: string, text?: -1 | typeof AS_CATALOGUED | typeof AS_CATALOGUED_WITH_NEWLINE, commentary?: string];

const FACILITIES = captured.facilities as unknown as Record<string, CapturedFacility>;
const MESSAGES = captured.messages as unknown as Record<string, Record<string, CapturedMessage>>;

export interface MessageFacility {
  readonly name: string;
  readonly component: string;
  readonly hasMessageFile: boolean;
}

export function messageFacility(typed: string): MessageFacility | null {
  const name = typed.toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(FACILITIES, name)) return null;
  const [component, status] = FACILITIES[name];
  return typeof status === 'string' ? messageFacility(status) : { name, component, hasMessageFile: status !== 0 };
}

export function messageFileEntry(facility: string, code: number): string | null {
  const entry = MESSAGES[facility]?.[String(code)];
  if (entry === undefined) return null;
  const [head, text, commentary] = entry;
  const line = text === AS_CATALOGUED || text === AS_CATALOGUED_WITH_NEWLINE
    ? `${head}"${escaped(cataloguedText(facility, code))}${text === AS_CATALOGUED_WITH_NEWLINE ? '\\n' : ''}"`
    : head;
  return commentary === undefined ? line : `${line}\n${commentary}`;
}

const escaped = (text: string): string => text.replace(/"/g, '\\"').replace(/\n/g, '\\n');

let catalogue: ReadonlyMap<string, string> | null = null;

function cataloguedText(facility: string, code: number): string {
  catalogue ??= new Map([ORACLE_ERRORS, TNS_ERRORS, NL_ERRORS, LRM_ERRORS, DIA_ERRORS, OPW_ERRORS, RMAN_ERRORS]
    .flatMap(messages => Object.values(messages as Record<string, unknown>))
    .flatMap((message): [string, string][] => {
      const parts = typeof message === 'string' ? /^([A-Z0-9]+)-0*(\d+): ([\s\S]*)$/.exec(message) : null;
      return parts === null ? [] : [[`${parts[1].toLowerCase()}.${parts[2]}`, parts[3]]];
    }));
  return catalogue.get(`${facility}.${code}`) ?? '';
}
