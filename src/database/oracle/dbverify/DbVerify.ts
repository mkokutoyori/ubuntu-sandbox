import type { ByteRange } from '@/network/devices/linux/VirtualFileSystem';
import type { EnvironmentLookup } from '../nls/ClientNls';
import { ParameterError, commandLineKeywords } from '../client/KeywordParameters';
import { DBV_ERRORS, LRM_ERRORS, ORACLE_BANNER, ORACLE_CONFIG, oracleError } from '../OracleConfig';
import type { OracleStorage } from '../OracleStorage';
import { hasControlFileBanner } from '../storage/ControlFileImage';
import { SEGMENT_HEADER_OFFSET } from '../storage/BlockModel';
import { damagedBlocksIn } from '../storage/DamagedBlocks';
import { datafileBlocks, type DatafileBlock, type DatafileBlockKind } from '../storage/DatafileBlocks';
import { parseDatafileImage } from '../storage/DatafileImage';
import { CONTROL_FILE_BLOCKS, CONTROL_FILE_BLOCK_BYTES } from '../storage/OracleFileSize';
import { segmentExtents } from '../storage/SegmentCatalog';
import { badBlockReport } from './BadBlock';

export interface DbVerifyFile {
  readonly kind: 'missing' | 'directory' | 'file';
  readonly content: string | null;
  readonly overwritten: readonly ByteRange[];
}

export interface DbVerifyHost {
  readonly environment: EnvironmentLookup;
  readonly startedOn: string;
  open(path: string): DbVerifyFile;
  write(path: string, content: string): boolean;
  storage(): OracleStorage;
  logonRefusal(credentials: string): string | null;
}

export interface DbVerifyRun {
  readonly stderr: string;
  readonly exitCode: number;
}

const KEYWORDS: ReadonlySet<string> = new Set([
  'FILE', 'START', 'END', 'BLOCKSIZE', 'LOGFILE', 'FEEDBACK', 'PARFILE', 'USERID', 'SEGMENT_ID', 'HIGH_SCN', 'HELP',
]);
const INTEGERS: ReadonlySet<string> = new Set(['START', 'END', 'BLOCKSIZE', 'FEEDBACK']);
const LARGEST_INTEGER = 2147483647;
const NO_END = LARGEST_INTEGER - 1;
const DEFAULT_BLOCK_SIZE = 8192;
const REDO_BLOCK_SIZE = 512;
const SCN_BASE = 2 ** 32;
const NO_ORACLE_HOME_STATUS = 3;
const PARSE_ERRORS: Readonly<Record<string, number>> = { '118': 110, '122': 102 };
const ORACLE_FILE_MARK = '[ORACLE ';

const USAGE = [
  'Keyword     Description                    (Default)',
  '----------------------------------------------------',
  'FILE        File to Verify                 (NONE)',
  'START       Start Block                    (First Block of File)',
  'END         End Block                      (Last Block of File)',
  'BLOCKSIZE   Logical Block Size             (8192)',
  'LOGFILE     Output Log                     (NONE)',
  'FEEDBACK    Display Progress               (0)',
  'PARFILE     Parameter File                 (NONE)',
  'USERID      Username/Password              (NONE)',
  'SEGMENT_ID  Segment ID (tsn.relfile.block) (NONE)',
  'HIGH_SCN    Highest Block SCN To Verify    (NONE)',
  '            (scn_wrap.scn_base OR scn)           ',
];

class Refusal extends Error {}

interface Verification {
  readonly subject: string;
  readonly fileNo: number;
  readonly blockSize: number;
  readonly scn: number;
  readonly blocks: readonly DatafileBlock[];
  readonly overwritten: readonly ByteRange[];
}

const scnText = (scn: number): string => `${scn} (${Math.floor(scn / SCN_BASE)}.${scn % SCN_BASE})`;

function checked(keyword: string, value: string): string {
  if (!INTEGERS.has(keyword)) return value;
  const name = keyword.toLowerCase();
  if (!/^-?\d+$/.test(value)) throw new ParameterError([oracleError(LRM_ERRORS.LRM_00104, value, name)]);
  if (keyword === 'BLOCKSIZE' && (Number(value) < 1 || Number(value) > LARGEST_INTEGER)) {
    throw new ParameterError([oracleError(LRM_ERRORS.LRM_00122, value, name, '1', String(LARGEST_INTEGER))]);
  }
  return value;
}

function highestScn(typed: string | undefined): number | null {
  if (typed === undefined) return null;
  const parts = /^(?:(\d+)\.)?(\d+)$/.exec(typed);
  if (parts === null) throw new Refusal(DBV_ERRORS.DBV_00009);
  const scn = Number(parts[1] ?? 0) * SCN_BASE + Number(parts[2]);
  return scn === 0 ? null : scn;
}

class DbVerify {
  constructor(private readonly parameters: ReadonlyMap<string, string>, private readonly host: DbVerifyHost, private readonly banner: readonly string[]) {}

  run(): DbVerifyRun {
    const log = this.parameters.get('LOGFILE');
    const highScn = highestScn(this.parameters.get('HIGH_SCN'));
    if (log !== undefined && !this.host.write(log, '')) throw new Refusal(oracleError(DBV_ERRORS.DBV_00101, log));
    const verification = this.subject();
    if (typeof verification === 'string') return this.shown([verification]);
    const { dots, report } = this.report(verification, highScn);
    if (log === undefined) return this.shown([...report.pages, ...(dots === '' ? [''] : [dots]), ...report.summary]);
    this.host.write(log, [...this.banner, '', ...report.pages, ...report.summary, ''].join('\n'));
    return this.shown([dots]);
  }

  private shown(lines: readonly string[]): DbVerifyRun {
    return { stderr: [...this.banner, ...lines].map((line) => `${line}\n`).join(''), exitCode: 0 };
  }

  private subject(): Verification | string {
    const [file, segment, userid] = [this.parameters.get('FILE'), this.parameters.get('SEGMENT_ID'), this.parameters.get('USERID')];
    if (file !== undefined && segment !== undefined) throw new Refusal(DBV_ERRORS.DBV_00005);
    if (file === undefined && (segment === undefined || userid === undefined)) throw new Refusal(DBV_ERRORS.DBV_00004);
    const refusal = userid?.includes('/') === true ? this.host.logonRefusal(userid) : null;
    if (refusal !== null) throw new Refusal(oracleError(DBV_ERRORS.DBV_00111, '2942', `${refusal}\n`));
    return file === undefined ? this.segment(segment!) : this.file(file, userid !== undefined);
  }

  private segment(id: string): Verification | string {
    const storage = this.host.storage();
    const subject = `DBVERIFY - Verification starting : SEGMENT_ID = ${id}`;
    const [tablespaceNumber, fileNo, headerBlock] = id.split('.').map(Number);
    const tablespace = storage.getAllTablespaces().find((entry) => entry.number === tablespaceNumber);
    if (/^\d+\.\d+\.\d+$/.test(id) && tablespace === undefined) return `${subject}\nSpecified Tablespace does not exist`;
    const extents = segmentExtents(storage);
    const header = extents.find((extent) => extent.extentId === 0 && extent.fileId === fileNo && extent.blockId + SEGMENT_HEADER_OFFSET === headerBlock && extent.segment.tablespace.toUpperCase() === tablespace?.name.toUpperCase());
    if (header === undefined) return `${subject}\nSpecified SEGMENT_ID does not exist`;
    const file = storage.listDatafiles().find((entry) => entry.fileNo === fileNo)!;
    const own = extents.filter((extent) => extent.segment === header.segment && extent.fileId === fileNo);
    const image = this.host.open(file.path);
    return {
      subject, fileNo, blockSize: DEFAULT_BLOCK_SIZE, scn: parseDatafileImage(image.content)?.checkpointScn ?? 0, overwritten: image.overwritten,
      blocks: datafileBlocks(storage, fileNo, file.sizeBytes, DEFAULT_BLOCK_SIZE, { segmentHeaders: true })
        .filter(({ block }) => own.some((extent) => block >= extent.blockId && block < extent.blockId + extent.blocks)),
    };
  }

  private file(path: string, segmentHeaders: boolean): Verification | string {
    const opened = this.host.open(path);
    const failed = (operation: string, status: number): Refusal => new Refusal(oracleError(DBV_ERRORS.DBV_00102, path, operation, String(status)));
    if (opened.kind === 'missing') throw new Refusal(oracleError(DBV_ERRORS.DBV_00100, path));
    if (opened.kind === 'directory') throw failed('read', -2);
    const content = opened.content ?? '';
    const blockSize = this.number('BLOCKSIZE') ?? DEFAULT_BLOCK_SIZE;
    if (blockSize % REDO_BLOCK_SIZE !== 0) throw new Refusal(oracleError(DBV_ERRORS.DBV_00003, String(blockSize)));
    if (content.startsWith(`${ORACLE_FILE_MARK}TEMPFILE`)) return `DBVERIFY: Skipping temporary file ${path}`;
    if (content.startsWith('\0')) throw new Refusal(oracleError(DBV_ERRORS.DBV_00107, '0', '0'));
    const [start, end] = [this.number('START') ?? 1, this.number('END') ?? NO_END];
    if (start < 1 || end < start) throw new Refusal(oracleError(DBV_ERRORS.DBV_00002, String(start), String(end)));
    const identity = this.identify(path, content, segmentHeaders);
    if (identity === null) throw failed('read', -1);
    if (identity.blockSize !== blockSize) throw new Refusal(oracleError(DBV_ERRORS.DBV_00103, String(blockSize), String(identity.blockSize)));
    if (identity.blocks.length === 0 || start > identity.blocks.length) throw failed('start read', -1);
    return {
      ...identity, subject: `DBVERIFY - Verification starting : FILE = ${path}`, overwritten: opened.overwritten,
      blocks: identity.blocks.filter(({ block }) => block >= start && block <= end),
    };
  }

  private identify(path: string, content: string, segmentHeaders: boolean): Omit<Verification, 'subject' | 'overwritten'> | null {
    if (hasControlFileBanner(content)) {
      const blocks = Array.from({ length: CONTROL_FILE_BLOCKS }, (_, index): DatafileBlock => ({ block: index + 1, kind: 'other' }));
      return { fileNo: 0, blockSize: CONTROL_FILE_BLOCK_BYTES, scn: 0, blocks };
    }
    if (content.startsWith(`${ORACLE_FILE_MARK}REDO LOG`)) return { fileNo: 0, blockSize: REDO_BLOCK_SIZE, scn: 0, blocks: [] };
    if (!content.startsWith(`${ORACLE_FILE_MARK}DATAFILE`)) return null;
    const storage = this.host.storage();
    const image = parseDatafileImage(content);
    const files = storage.listDatafiles();
    const file = files.find((entry) => entry.path === path) ?? files.find((entry) => entry.tablespace === image?.tablespace);
    if (file === undefined) return null;
    return {
      fileNo: file.fileNo, blockSize: DEFAULT_BLOCK_SIZE, scn: image?.checkpointScn ?? 0,
      blocks: datafileBlocks(storage, file.fileNo, file.sizeBytes, DEFAULT_BLOCK_SIZE, { segmentHeaders }),
    };
  }

  private report(verification: Verification, highScn: number | null): { readonly dots: string; readonly report: { readonly pages: string[]; readonly summary: string[] } } {
    const { blocks, blockSize, overwritten, scn } = verification;
    const damaged = new Map(damagedBlocksIn(overwritten, blockSize).map((entry) => [entry.block, entry]));
    const totals: Record<DatafileBlockKind, number> = { data: 0, index: 0, 'segment-header': 0, other: 0, empty: 0 };
    const pages = [verification.subject];
    let [corrupt, influx, exceeding] = [0, 0, 0];
    for (const { block, kind } of blocks) {
      const damage = damaged.get(block);
      if (damage !== undefined) {
        const bad = badBlockReport(damage, overwritten, verification, kind);
        pages.push(...bad.lines);
        corrupt++;
        if (bad.influx) influx++;
        continue;
      }
      totals[kind]++;
      if (highScn !== null && kind !== 'empty' && scn > highScn) {
        exceeding++;
        pages.push(`Page ${block} SCN ${scnText(scn)} exceeds highest scn to check ${scnText(highScn)}`);
      }
    }
    const step = this.number('FEEDBACK') ?? 0;
    const line = (label: string, count: number): string => `Total Pages ${label.padEnd(17)}: ${count}`;
    return {
      dots: step === 0 ? '' : '.'.repeat(step < 0 ? 1 : Math.ceil(blocks.length / step)),
      report: {
        pages,
        summary: [
          '', 'DBVERIFY - Verification complete', '',
          line('Examined', blocks.length), line('Processed (Data)', totals.data), line('Failing   (Data)', 0), line('Processed (Index)', totals.index),
          line('Failing   (Index)', 0), line('Processed (Other)', totals.other), line('Processed (Seg)', totals['segment-header']), line('Failing   (Seg)', 0),
          line('Empty', totals.empty), line('Marked Corrupt', corrupt), line('Influx', influx), line('Encrypted', 0),
          ...(highScn === null ? [] : [`Total Pages Exceeding Highest Block SCN Specified: ${exceeding}`]),
          `Highest block SCN            : ${scnText(scn)}`,
        ],
      },
    };
  }

  private number(keyword: string): number | null {
    const typed = this.parameters.get(keyword);
    return typed === undefined ? null : Number(typed);
  }
}

export function runDbVerify(args: readonly string[], host: DbVerifyHost): DbVerifyRun {
  if ((host.environment('ORACLE_HOME') ?? '').replace(/\/+$/, '') !== ORACLE_CONFIG.HOME) return { stderr: '', exitCode: NO_ORACLE_HOME_STATUS };
  const banner = ['', `DBVERIFY: Release 19.0.0.0.0 - Production on ${host.startedOn}`, '', ORACLE_BANNER.UTILITIES_COPYRIGHT, ''];
  const refused = (lines: readonly string[]): DbVerifyRun => ({ stderr: [...banner, ...lines].map((line) => `${line}\n`).join(''), exitCode: 1 });
  try {
    const parameters = commandLineKeywords(args, { keywords: KEYWORDS, positional: [], checked }, (path) => host.open(path).content);
    if (args.length === 0 || /^(?:y|yes|t|true)$/i.test(parameters.get('HELP') ?? '')) return { ...refused(USAGE), exitCode: 0 };
    return new DbVerify(parameters, host, banner).run();
  } catch (error) {
    if (error instanceof Refusal) return refused(['', error.message]);
    if (!(error instanceof ParameterError)) throw error;
    const code = /^LRM-0*(\d+)/.exec(error.lines[0])![1];
    return refused([...error.lines, '', oracleError(DBV_ERRORS.DBV_00001, String(PARSE_ERRORS[code] ?? code))]);
  }
}
