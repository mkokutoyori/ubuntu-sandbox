import { parseCells } from '../functions/TypeInstance';
import type { SerializedTable, TablespacePayload } from '../OracleStorage';
import { textOnDemand, type TextOnDemand } from '@/network/core/DeferredContent';
import { writtenBytes, writtenBytesOfRows } from './WrittenRows';

const PAYLOAD_MARKER = 'ORACLE-SEGMENT-IMAGE';

function writtenMembers(value: object): string {
  return JSON.stringify(value).slice(0, -1);
}

interface TableText {
  write(): string;
  quotedBytes(): number;
}

function tableText({ rows, ...described }: SerializedTable): TableText {
  const members = writtenMembers(described);
  const around = (written: string): string => `${members},"rows":${written}}`;
  return {
    write: () => around(JSON.stringify(rows)),
    quotedBytes: () => writtenBytes(around('')).quoted + writtenBytesOfRows(rows).quoted,
  };
}

export interface DatafileText extends TextOnDemand {
  quotedBytes(): number;
}

export function datafileImageOnDemand(banner: string, { tables, ...tablespace }: TablespacePayload): DatafileText {
  const members = writtenMembers(tablespace);
  const texts = tables.map(tableText);
  const around = (written: string): string => `${banner}\n${PAYLOAD_MARKER} ${members},"tables":[${written}]}\n`;
  return {
    ...textOnDemand(banner, () => around(texts.map((text) => text.write()).join(','))),
    quotedBytes: () => writtenBytes(around(','.repeat(Math.max(0, texts.length - 1)))).quoted + texts.reduce((sum, text) => sum + text.quotedBytes(), 0),
  };
}

export function renderDatafileImage(banner: string, payload: TablespacePayload | null): string {
  return payload === null ? banner : datafileImageOnDemand(banner, payload).read();
}

export function datafileBannerOf(text: string): string {
  const firstLine = text.split('\n', 1)[0];
  return firstLine ?? '';
}

export function parseDatafileImage(text: string | null): TablespacePayload | null {
  if (!text) return null;
  const line = text.split('\n').find((l) => l.startsWith(`${PAYLOAD_MARKER} `));
  if (!line) return null;
  try {
    const parsed: unknown = parseCells(line.slice(PAYLOAD_MARKER.length + 1));
    if (!parsed || typeof parsed !== 'object') return null;
    const candidate = parsed as Partial<TablespacePayload>;
    if (typeof candidate.tablespace !== 'string' || !Array.isArray(candidate.tables)) return null;
    return candidate as TablespacePayload;
  } catch {
    return null;
  }
}
