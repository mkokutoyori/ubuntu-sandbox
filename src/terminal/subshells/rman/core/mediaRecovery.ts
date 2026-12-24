import { applyRedoToTablespace, type RedoRecord } from '@/database/oracle/storage/RedoStream';
import { datafileBannerOf, parseDatafileImage, renderDatafileImage } from '@/database/oracle/storage/DatafileImage';
import type { BackupPieceImage } from './BackupPieceImage';

export interface RedoSpan {
  readonly sequence: number;
  readonly firstScn: number;
  readonly nextScn: number;
}

export interface RedoSource extends RedoSpan {
  readonly path?: string;
  readonly image: BackupPieceImage | null;
  readonly records: ReadonlyArray<RedoRecord>;
}

export interface RedoGap {
  readonly sequence: number;
  readonly startingScn: number;
}

export function datafileCheckpointScn(text: string | null): number | undefined {
  return parseDatafileImage(text)?.checkpointScn;
}

export function firstRedoGap(spans: ReadonlyArray<RedoSpan>, fromScn: number, untilScn: number): RedoGap | null {
  let reached = fromScn;
  let expected: number | null = null;
  for (const span of [...spans].sort((a, b) => a.firstScn - b.firstScn)) {
    if (reached >= untilScn) return null;
    if (span.nextScn <= reached) continue;
    if (span.firstScn > reached) return { sequence: expected ?? Math.max(1, span.sequence - 1), startingScn: reached };
    reached = span.nextScn;
    expected = span.sequence + 1;
  }
  return reached >= untilScn ? null : { sequence: expected ?? 1, startingScn: reached };
}

function movedDatafile(image: BackupPieceImage | null, tablespace: string | undefined): string | undefined {
  return tablespace === undefined ? undefined : Object.values(image?.datafiles ?? {}).find(body => parseDatafileImage(body)?.tablespace === tablespace);
}

export function rollForward(text: string, path: string, startScn: number, sources: ReadonlyArray<RedoSource>, untilScn: number): string {
  let body = text;
  let scn = startScn;
  let payload = parseDatafileImage(text);
  for (const source of [...sources].sort((a, b) => a.firstScn - b.firstScn)) {
    if (source.nextScn <= scn || source.firstScn > untilScn) continue;
    const closing = source.image?.datafiles[path] ?? movedDatafile(source.image, payload?.tablespace);
    const closingScn = source.image?.scn ?? source.nextScn;
    if (closing !== undefined && closingScn <= untilScn) {
      body = closing;
      payload = parseDatafileImage(closing);
      scn = closingScn;
      continue;
    }
    if (payload === null) continue;
    const reached = Math.min(untilScn, source.nextScn);
    for (const record of [...source.records].sort((a, b) => a.scn - b.scn || a.seq - b.seq)) {
      if (record.scn > scn && record.scn <= reached) payload = applyRedoToTablespace(payload, record);
    }
    scn = Number.isFinite(reached) ? reached : Math.max(scn, ...source.records.map(record => record.scn));
    payload = { ...payload, checkpointScn: scn };
    body = renderDatafileImage(datafileBannerOf(body), payload);
  }
  return body;
}
