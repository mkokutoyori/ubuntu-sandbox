import type { OracleError } from '../../engine/types/DatabaseError';
import type { IndexMeta, TableMeta } from '../../engine/storage/BaseStorage';
import { indexOwnerOf } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { OracleStorage } from '../OracleStorage';
import { indexPartitionOf } from '../partitioning/IndexPartitions';
import type { CallArg } from '../plsql/PlsqlAst';
import { answered, PackageArguments, type PackageCallSite, type PackageOutcome } from '../plsql/PackageArguments';
import { allocateExtents, assumedTableBlocks } from '../storage/BlockModel';
import { segmentNamed, spaceOf, type SegmentSpace } from '../storage/SegmentFullness';
import { acceptedParameters } from './BuiltinPackageCalls';
import { packageFailure, withinPackage } from './packageFailure';

export interface IndexCost {
  readonly usedBytes: number;
  readonly blocks: number;
}

export interface SpaceApi {
  readonly storage: OracleStorage;
  readonly user: string;
  mayAnalyzeAnything(): boolean;
  costOfIndex(ddl: string): IndexCost | null;
}

const PACKAGE = 'DBMS_SPACE';
const MEMBER = /^(?:SYS\.)?DBMS_SPACE\.(\w+)$/;
const BLOCK_BYTES = 8192;
const LINES = { UNUSED_SPACE: 197, FREE_BLOCKS: 212, SPACE_USAGE: 235, CREATE_TABLE_COST: 382 } as const;
const INDEX_COST_LINES = [2964, 2985] as const;
const SEGMENT_TYPES = /^(TABLE|INDEX)( PARTITION)?$/;

const refusedAt = (message: string, ...lines: readonly number[]): OracleError => packageFailure(message, ...lines.map(line => withinPackage(PACKAGE, line)));

interface FoundObject {
  readonly meta: TableMeta;
  readonly index?: IndexMeta;
}

class SpaceCalls {
  constructor(private readonly api: SpaceApi, private readonly args: PackageArguments) {}

  run(member: string): PackageOutcome {
    switch (member) {
      case 'SPACE_USAGE': return this.args.has('FULL_BLOCKS') && !this.args.has('FS5_BLOCKS') ? this.usage() : { handled: false };
      case 'UNUSED_SPACE': return this.unused();
      case 'FREE_BLOCKS': return this.freeBlocks();
      case 'CREATE_TABLE_COST': return this.args.has('AVG_ROW_SIZE') ? this.tableCost() : { handled: false };
      case 'CREATE_INDEX_COST': return this.indexCost();
      case 'VERIFY_SHRINK_CANDIDATE': return answered(this.space(LINES.SPACE_USAGE).full * BLOCK_BYTES + this.occupiedPartly() <= (this.args.number('SHRINK_TARGET_BYTES') ?? 0));
      default: return { handled: false };
    }
  }

  private occupiedPartly(): number {
    const { fromFullestToEmptiest: [first, second, third] } = this.space(LINES.SPACE_USAGE);
    return (first + second + third) * BLOCK_BYTES;
  }

  private found(line: number, kind: 'TABLE' | 'INDEX'): FoundObject {
    const { storage, user } = this.api;
    const owner = this.args.text('SEGMENT_OWNER') ?? '';
    const name = this.args.text('SEGMENT_NAME') ?? '';
    const missing = refusedAt(kind === 'TABLE' ? ORACLE_ERRORS.ORA_00942 : ORACLE_ERRORS.ORA_01418, line);
    if (owner !== user && !this.api.mayAnalyzeAnything()) throw missing;
    if (kind === 'TABLE') {
      const meta = storage.getAllTables().find(table => table.schema === owner && table.name === name);
      if (meta === undefined) throw missing;
      return { meta };
    }
    for (const meta of storage.getAllTables()) {
      const index = storage.getIndexes(meta.schema, meta.name).find(candidate => candidate.name === name && indexOwnerOf(candidate, meta.schema) === owner);
      if (index !== undefined) return { meta, index };
    }
    throw missing;
  }

  private space(line: number): SegmentSpace {
    const [, kind, partitioned] = SEGMENT_TYPES.exec((this.args.text('SEGMENT_TYPE') ?? '').toUpperCase()) ?? [];
    if (kind === undefined) throw refusedAt(ORACLE_ERRORS.ORA_03200, line);
    const partition = this.args.text('PARTITION_NAME');
    if (partitioned !== undefined && partition === null) throw refusedAt(ORACLE_ERRORS.ORA_03205, line);
    if (partitioned === undefined && partition !== null) throw refusedAt(ORACLE_ERRORS.ORA_03204, line);
    const { meta, index } = this.found(line, kind as 'TABLE' | 'INDEX');
    const partitions = meta.partitioning?.partitions ?? [];
    const divided = partitions.length > 0 && (index === undefined || index.local === true);
    if (divided && partition === null) throw refusedAt(ORACLE_ERRORS.ORA_14107, line);
    const names = partitions.map(candidate => (index === undefined ? candidate.name : indexPartitionOf(index, candidate).name));
    if (partition !== null && !names.includes(partition)) throw refusedAt(ORACLE_ERRORS.ORA_02149, line);
    return spaceOf(this.api.storage, meta, segmentNamed(this.api.storage, meta, index?.name ?? meta.name, partition ?? undefined), index);
  }

  private give(prefix: string, blocks: number): void {
    this.args.assign(`${prefix}_BLOCKS`, blocks);
    this.args.assign(`${prefix}_BYTES`, blocks * BLOCK_BYTES);
  }

  private usage(): PackageOutcome {
    const { unformatted, fromFullestToEmptiest, full, onFreeList } = this.space(LINES.SPACE_USAGE);
    if (onFreeList !== null) throw refusedAt(ORACLE_ERRORS.ORA_10614, LINES.SPACE_USAGE);
    this.give('UNFORMATTED', unformatted);
    fromFullestToEmptiest.forEach((blocks, at) => this.give(`FS${at + 1}`, blocks));
    this.give('FULL', full);
    return answered();
  }

  private unused(): PackageOutcome {
    const { totalBlocks, unusedBlocks, lastExtent, lastUsedBlock } = this.space(LINES.UNUSED_SPACE);
    this.give('TOTAL', totalBlocks);
    this.give('UNUSED', unusedBlocks);
    this.args.assign('LAST_USED_EXTENT_FILE_ID', lastExtent.fileId);
    this.args.assign('LAST_USED_EXTENT_BLOCK_ID', lastExtent.blockId);
    this.args.assign('LAST_USED_BLOCK', lastUsedBlock);
    return answered();
  }

  private freeBlocks(): PackageOutcome {
    const { onFreeList } = this.space(LINES.FREE_BLOCKS);
    if (onFreeList === null) throw refusedAt(ORACLE_ERRORS.ORA_10618, LINES.FREE_BLOCKS);
    if ((this.args.number('FREELIST_GROUP_ID') ?? 0) !== 0) throw refusedAt(ORACLE_ERRORS.ORA_03201, LINES.FREE_BLOCKS);
    this.args.assign('FREE_BLKS', Math.min(onFreeList, this.args.number('SCAN_LIMIT') ?? onFreeList));
    return answered();
  }

  private tableCost(): PackageOutcome {
    const name = this.args.text('TABLESPACE_NAME') ?? '';
    if (this.api.storage.getTablespace(name)?.name !== name) throw refusedAt(oracleError(ORACLE_ERRORS.ORA_00959, name), LINES.CREATE_TABLE_COST);
    const [rowSize, rowCount, percentFree] = ['AVG_ROW_SIZE', 'ROW_COUNT', 'PCT_FREE'].map(argument => this.args.number(argument) ?? 0);
    if (rowSize <= 0 || rowCount <= 0) throw refusedAt(ORACLE_ERRORS.ORA_03222, LINES.CREATE_TABLE_COST);
    return this.cost(assumedTableBlocks(rowCount, rowSize, percentFree));
  }

  private cost(blocks: number, usedBytes = blocks * BLOCK_BYTES): PackageOutcome {
    this.args.assign('USED_BYTES', usedBytes);
    this.args.assign('ALLOC_BYTES', allocateExtents(blocks).reduce((sum, extent) => sum + extent, 0) * BLOCK_BYTES);
    return answered();
  }

  private indexCost(): PackageOutcome {
    let priced: IndexCost | null;
    try {
      priced = this.api.costOfIndex(this.args.text('DDL') ?? '');
    } catch (failure) {
      if (!(failure instanceof Error)) throw failure;
      throw refusedAt(failure.message.split('\n')[0], ...INDEX_COST_LINES);
    }
    return priced === null ? { handled: false } : this.cost(priced.blocks, priced.usedBytes);
  }
}

export function callDbmsSpace(api: SpaceApi | undefined, name: string, given: readonly CallArg[], site: PackageCallSite): PackageOutcome {
  const [, member] = MEMBER.exec(name) ?? [];
  if (api === undefined || member === undefined) return { handled: false };
  return new SpaceCalls(api, new PackageArguments(acceptedParameters(PACKAGE, member, given, site), given, site)).run(member);
}
