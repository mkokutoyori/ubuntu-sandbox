import { parseSize } from '../views/_fileSize';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

const MB = 1024 * 1024;
const GB = 1024 * MB;

export const SHARED_POOL = 'shared pool';
export const LARGE_POOL = 'large pool';
export const JAVA_POOL = 'java pool';
export const STREAMS_POOL = 'streams pool';
export const DEFAULT_BUFFER_CACHE = 'DEFAULT buffer cache';
export const SHARED_IO_POOL = 'Shared IO Pool';

export interface SgaComponentDefinition {
  readonly name: string;
  readonly parameter: string;
}

export const SGA_COMPONENTS: readonly SgaComponentDefinition[] = [
  { name: SHARED_POOL, parameter: 'shared_pool_size' },
  { name: LARGE_POOL, parameter: 'large_pool_size' },
  { name: JAVA_POOL, parameter: 'java_pool_size' },
  { name: STREAMS_POOL, parameter: 'streams_pool_size' },
  { name: 'unified pga pool', parameter: '_unified_pga_pool_size' },
  { name: 'memoptimize buffer cache', parameter: 'memoptimize_pool_size' },
  { name: DEFAULT_BUFFER_CACHE, parameter: 'db_cache_size' },
  { name: 'KEEP buffer cache', parameter: 'db_keep_cache_size' },
  { name: 'RECYCLE buffer cache', parameter: 'db_recycle_cache_size' },
  { name: 'DEFAULT 2K buffer cache', parameter: 'db_2k_cache_size' },
  { name: 'DEFAULT 4K buffer cache', parameter: 'db_4k_cache_size' },
  { name: 'DEFAULT 8K buffer cache', parameter: 'db_8k_cache_size' },
  { name: 'DEFAULT 16K buffer cache', parameter: 'db_16k_cache_size' },
  { name: 'DEFAULT 32K buffer cache', parameter: 'db_32k_cache_size' },
  { name: SHARED_IO_POOL, parameter: '_shared_io_pool_size' },
  { name: 'Data Transfer Cache', parameter: 'data_transfer_cache_size' },
  { name: 'In-Memory Area', parameter: 'inmemory_size' },
  { name: 'In Memory RW Extension Area', parameter: '_inmemory_ext_rwarea' },
  { name: 'In Memory RO Extension Area', parameter: '_inmemory_ext_roarea' },
  { name: 'ASM Buffer Cache', parameter: 'db_cache_size' },
];

const TUNED_POOLS: readonly string[] = [SHARED_POOL, LARGE_POOL, JAVA_POOL, STREAMS_POOL];
const MANUAL_BUFFER_CACHES: readonly string[] = [
  'KEEP buffer cache', 'RECYCLE buffer cache',
  'DEFAULT 2K buffer cache', 'DEFAULT 4K buffer cache', 'DEFAULT 8K buffer cache', 'DEFAULT 16K buffer cache', 'DEFAULT 32K buffer cache',
];

export const FIXED_SGA_BYTES = 8898616;
const REDO_BUFFER_OVERHEAD_BYTES = 339968;
const STARTUP_OVERHEAD_AT_REFERENCE = 190702072;
const STARTUP_OVERHEAD_PER_GB = 9354296;
const REFERENCE_TARGET = 512 * MB;
const SHARED_POOL_SHARE_ABOVE_REFERENCE = 0.19;
const SHARED_POOL_WORKING_SET = 8 * MB;
const SHARED_IO_POOL_SHARE = 1 / 16;
const FIXED_AREA_BYTES = 16 * MB;
const DEFAULT_CACHE_FLOOR = 88 * MB;
export const BUFFER_POOL_SET_COUNT = 4;
const BUFFERS_PER_16M_GRANULE: Readonly<Record<number, number>> = { 2048: 6942, 4096: 3756, 8192: 1958, 16384: 999, 32768: 504 };
const BUFFERS_PER_4M_GRANULE_OF_8K = 488;

export interface BufferPoolDefinition {
  readonly id: number;
  readonly name: string;
  readonly component: string;
  readonly blockSize: number | null;
}

export const BUFFER_POOLS: readonly BufferPoolDefinition[] = [
  { id: 1, name: 'KEEP', component: 'KEEP buffer cache', blockSize: null },
  { id: 2, name: 'RECYCLE', component: 'RECYCLE buffer cache', blockSize: null },
  { id: 3, name: 'DEFAULT', component: DEFAULT_BUFFER_CACHE, blockSize: null },
  { id: 4, name: 'DEFAULT', component: 'DEFAULT 2K buffer cache', blockSize: 2048 },
  { id: 5, name: 'DEFAULT', component: 'DEFAULT 4K buffer cache', blockSize: 4096 },
  { id: 6, name: 'DEFAULT', component: 'DEFAULT 8K buffer cache', blockSize: 8192 },
  { id: 7, name: 'DEFAULT', component: 'DEFAULT 16K buffer cache', blockSize: 16384 },
  { id: 8, name: 'DEFAULT', component: 'DEFAULT 32K buffer cache', blockSize: 32768 },
];

export interface BufferPoolState {
  readonly id: number;
  readonly name: string;
  readonly blockSize: number;
  readonly current: number;
  readonly previous: number;
}

export function granuleFor(maximumSize: number): number {
  if (maximumSize <= GB) return 4 * MB;
  if (maximumSize <= 8 * GB) return 16 * MB;
  if (maximumSize <= 16 * GB) return 32 * MB;
  if (maximumSize <= 32 * GB) return 64 * MB;
  if (maximumSize <= 64 * GB) return 128 * MB;
  if (maximumSize <= 128 * GB) return 256 * MB;
  return 512 * MB;
}

export interface SgaComponentState {
  readonly name: string;
  readonly parameter: string;
  current: number;
  min: number;
  max: number;
  userSpecified: number;
  operCount: number;
  lastOperType: string;
  lastOperMode: string | null;
  lastOperTime: Date | null;
  previous: number;
}

export interface SgaResizeOperation {
  readonly component: string;
  readonly operType: string;
  readonly operMode: string | null;
  readonly parameter: string;
  readonly initialSize: number;
  readonly targetSize: number;
  readonly finalSize: number;
  readonly status: 'COMPLETE';
  readonly startTime: Date;
  readonly endTime: Date;
}

export interface SgaArea {
  readonly name: string;
  readonly bytes: number;
}

export type ParameterValues = ReadonlyMap<string, string>;

const bytesOf = (values: ParameterValues, name: string): number => parseSize(values.get(name));
const roundUp = (bytes: number, granule: number): number => Math.ceil(bytes / granule) * granule;
const megabytes = (bytes: number): number => Math.round(bytes / MB);
const refusedChange = (reason: string): string => `${ORACLE_ERRORS.ORA_02097}\n${reason}`;
const refusedStartup = (reason: string): string => `${reason}\n${ORACLE_ERRORS.ORA_01078}`;

export class SystemGlobalArea {
  private components = new Map<string, SgaComponentState>();
  private operations: SgaResizeOperation[] = [];
  private granule = 4 * MB;
  private maximum = 0;
  private target = 0;
  private redo = 0;
  private overhead = 0;
  private standardBlockSize = 8192;

  allocate(values: ParameterValues, blockSize: number, now: Date): string | null {
    const requestedTarget = bytesOf(values, 'sga_target');
    const requestedMaximum = bytesOf(values, 'sga_max_size');
    const granule = granuleFor(Math.max(requestedMaximum, requestedTarget));
    const target = roundUp(requestedTarget, granule);
    const maximum = requestedMaximum > 0 ? roundUp(requestedMaximum, granule) : target;
    if (target > maximum) return refusedStartup(ORACLE_ERRORS.ORA_00823);
    const overhead = startupOverhead(target);
    const sizes = new Map<string, number>();
    sizes.set(SHARED_POOL, Math.max(
      roundUp(overhead + SHARED_POOL_WORKING_SET + SHARED_POOL_SHARE_ABOVE_REFERENCE * Math.max(0, target - REFERENCE_TARGET), granule),
      roundUp(bytesOf(values, 'shared_pool_size'), granule)));
    sizes.set(LARGE_POOL, Math.max(granule, roundUp(bytesOf(values, 'large_pool_size'), granule)));
    sizes.set(JAVA_POOL, roundUp(bytesOf(values, 'java_pool_size'), granule));
    sizes.set(STREAMS_POOL, roundUp(bytesOf(values, 'streams_pool_size'), granule));
    for (const cache of MANUAL_BUFFER_CACHES) {
      const definition = SGA_COMPONENTS.find(component => component.name === cache)!;
      if (this.isStandardBlockCache(definition.parameter, blockSize)) continue;
      sizes.set(cache, this.manualCacheSize(bytesOf(values, definition.parameter), granule));
    }
    const fixedArea = Math.max(FIXED_AREA_BYTES, granule);
    const allocated = [...sizes.values()].reduce((sum, bytes) => sum + bytes, 0);
    const bufferRegion = target - fixedArea - allocated;
    const explicitSharedIo = bytesOf(values, '_shared_io_pool_size');
    const sharedIo = explicitSharedIo > 0
      ? roundUp(explicitSharedIo, granule)
      : granule >= 16 * MB ? roundUp(Math.max(0, bufferRegion) * SHARED_IO_POOL_SHARE, granule) : 0;
    const defaultCache = bufferRegion - sharedIo;
    const floor = this.defaultCacheFloor(values, granule);
    if (defaultCache < floor) {
      const minimum = fixedArea + allocated + floor;
      return refusedStartup(oracleError(ORACLE_ERRORS.ORA_00821, `${megabytes(target)}M`, `${megabytes(minimum)}M`));
    }
    sizes.set(SHARED_IO_POOL, sharedIo);
    sizes.set(DEFAULT_BUFFER_CACHE, defaultCache);

    this.granule = granule;
    this.standardBlockSize = blockSize;
    this.maximum = maximum;
    this.target = target;
    this.overhead = overhead;
    this.redo = bytesOf(values, 'log_buffer') + REDO_BUFFER_OVERHEAD_BYTES;
    this.components = new Map();
    this.operations = [];
    for (const definition of SGA_COMPONENTS) {
      const size = sizes.get(definition.name) ?? 0;
      const userSpecified = definition.name === SHARED_IO_POOL ? size
        : definition.name === DEFAULT_BUFFER_CACHE ? roundUp(bytesOf(values, 'db_cache_size'), granule)
          : MANUAL_BUFFER_CACHES.includes(definition.name) ? size
            : TUNED_POOLS.includes(definition.name) ? roundUp(bytesOf(values, definition.parameter), granule) : 0;
      const initializing = definition.name === DEFAULT_BUFFER_CACHE;
      this.components.set(definition.name, {
        name: definition.name, parameter: definition.parameter,
        current: size, min: size, max: size, userSpecified,
        operCount: 0, lastOperType: initializing ? 'INITIALIZING' : 'STATIC', lastOperMode: null, lastOperTime: null, previous: 0,
      });
      this.operations.push(operation(definition.name, 'STATIC', null, definition.parameter, 0, size, now));
      if (initializing) this.operations.push(operation(definition.name, 'INITIALIZING', null, definition.parameter, size, size, now));
    }
    return null;
  }

  resize(parameter: string, value: string, blockSize: number, values: ParameterValues, now: Date): string | null {
    const key = parameter.toLowerCase();
    const requested = parseSize(value);
    if (key === 'sga_target') return this.retarget(requested, values, now);
    const component = SGA_COMPONENTS.find(definition => definition.parameter === key && definition.name !== 'ASM Buffer Cache');
    if (component === undefined) return null;
    if (this.isStandardBlockCache(key, blockSize)) {
      const kilobytes = String(blockSize / 1024);
      return refusedChange(oracleError(ORACLE_ERRORS.ORA_00380, kilobytes, kilobytes));
    }
    if (component.name === DEFAULT_BUFFER_CACHE) return this.growDefaultCache(roundUp(requested, this.granule), now);
    if (TUNED_POOLS.includes(component.name)) return this.growPool(component.name, roundUp(requested, this.granule), values, now);
    if (MANUAL_BUFFER_CACHES.includes(component.name)) return this.resizeManualCache(component.name, this.manualCacheSize(requested, this.granule), values, now);
    return null;
  }

  get granuleSize(): number { return this.granule; }
  get maximumTarget(): number { return this.maximum; }
  get maximumSize(): number { return this.fixedSize + this.redoBuffers + this.maximum - Math.max(FIXED_AREA_BYTES, this.granule); }
  get targetSize(): number { return this.target; }
  get freeMemory(): number { return this.maximum - this.target; }
  get fixedSize(): number { return FIXED_SGA_BYTES; }
  get redoBuffers(): number { return this.redo; }
  get startupOverheadInSharedPool(): number { return this.overhead; }

  size(component: string): number {
    return this.components.get(component)?.current ?? 0;
  }

  componentStates(): readonly SgaComponentState[] {
    return [...this.components.values()];
  }

  resizeOperations(): readonly SgaResizeOperation[] {
    return this.operations;
  }

  bufferCaches(): number {
    return [DEFAULT_BUFFER_CACHE, ...MANUAL_BUFFER_CACHES].reduce((sum, cache) => sum + this.size(cache), 0);
  }

  databaseBuffers(): number {
    return this.bufferCaches() + this.size(SHARED_IO_POOL);
  }

  variableSize(): number {
    return TUNED_POOLS.reduce((sum, pool) => sum + this.size(pool), 0) + this.freeMemory;
  }

  areas(): SgaArea[] {
    return [
      { name: 'Fixed Size', bytes: this.fixedSize },
      { name: 'Variable Size', bytes: this.variableSize() },
      { name: 'Database Buffers', bytes: this.databaseBuffers() },
      { name: 'Redo Buffers', bytes: this.redoBuffers },
    ];
  }

  totalSize(): number {
    return this.areas().reduce((sum, area) => sum + area.bytes, 0);
  }

  bufferPools(): BufferPoolState[] {
    return BUFFER_POOLS
      .map(pool => ({ pool, state: this.components.get(pool.component) }))
      .filter(({ state }) => state !== undefined && state.current > 0)
      .map(({ pool, state }) => ({
        id: pool.id, name: pool.name, blockSize: pool.blockSize ?? this.standardBlockSize,
        current: state!.current, previous: state!.previous,
      }));
  }

  buffersIn(bytes: number, blockSize: number = this.standardBlockSize): number {
    const per16M = BUFFERS_PER_16M_GRANULE[blockSize] ?? BUFFERS_PER_16M_GRANULE[8192];
    const perGranule = this.granule === 4 * MB
      ? Math.floor(per16M * BUFFERS_PER_4M_GRANULE_OF_8K / BUFFERS_PER_16M_GRANULE[8192])
      : Math.round(per16M * this.granule / (16 * MB));
    return Math.round(bytes / this.granule) * perGranule;
  }

  private retarget(requested: number, values: ParameterValues, now: Date): string | null {
    const target = roundUp(requested, this.granule);
    if (target > this.maximum) return refusedChange(ORACLE_ERRORS.ORA_00823);
    const delta = target - this.target;
    if (delta === 0) return null;
    if (this.size(DEFAULT_BUFFER_CACHE) + delta < this.defaultCacheFloor(values, this.granule)) return refusedChange(ORACLE_ERRORS.ORA_00827);
    this.change(DEFAULT_BUFFER_CACHE, this.size(DEFAULT_BUFFER_CACHE) + delta, 'DEFERRED', now);
    this.target = target;
    return null;
  }

  private growPool(pool: string, requested: number, values: ParameterValues, now: Date): string | null {
    const state = this.components.get(pool)!;
    const minimum = pool === LARGE_POOL ? Math.max(this.granule, requested) : requested;
    const growth = minimum - state.current;
    if (growth > 0 && this.size(DEFAULT_BUFFER_CACHE) - growth < this.defaultCacheFloor(values, this.granule)) {
      return refusedChange(ORACLE_ERRORS.ORA_04033);
    }
    state.userSpecified = requested;
    if (growth <= 0) return null;
    this.change(DEFAULT_BUFFER_CACHE, this.size(DEFAULT_BUFFER_CACHE) - growth, 'MANUAL', now);
    this.change(pool, minimum, 'MANUAL', now);
    return null;
  }

  private growDefaultCache(requested: number, now: Date): string | null {
    const state = this.components.get(DEFAULT_BUFFER_CACHE)!;
    const growth = requested - state.current;
    const sharedPool = this.components.get(SHARED_POOL)!;
    const sharedPoolFloor = Math.max(roundUp(this.overhead, this.granule), sharedPool.userSpecified);
    if (growth > 0 && sharedPool.current - growth < sharedPoolFloor) return refusedChange(ORACLE_ERRORS.ORA_00384);
    state.userSpecified = requested;
    if (growth <= 0) return null;
    this.change(SHARED_POOL, sharedPool.current - growth, 'MANUAL', now);
    this.change(DEFAULT_BUFFER_CACHE, requested, 'MANUAL', now);
    return null;
  }

  private resizeManualCache(cache: string, requested: number, values: ParameterValues, now: Date): string | null {
    const state = this.components.get(cache)!;
    const delta = requested - state.current;
    if (delta > 0 && this.size(DEFAULT_BUFFER_CACHE) - delta < this.defaultCacheFloor(values, this.granule)) {
      return refusedChange(ORACLE_ERRORS.ORA_00384);
    }
    state.userSpecified = requested;
    if (delta === 0) return null;
    this.change(DEFAULT_BUFFER_CACHE, this.size(DEFAULT_BUFFER_CACHE) - delta, 'MANUAL', now);
    this.change(cache, requested, 'MANUAL', now);
    return null;
  }

  private change(component: string, size: number, mode: string, now: Date): void {
    const state = this.components.get(component)!;
    const operType = size > state.current ? 'GROW' : 'SHRINK';
    this.operations.push(operation(component, operType, mode, state.parameter, state.current, size, now));
    state.previous = state.current;
    state.current = size;
    state.min = Math.min(state.min, size);
    state.max = Math.max(state.max, size);
    state.operCount += 1;
    state.lastOperType = operType;
    state.lastOperMode = mode;
    state.lastOperTime = now;
  }

  private manualCacheSize(requested: number, granule: number): number {
    return requested <= 0 ? 0 : Math.max(roundUp(requested, granule), BUFFER_POOL_SET_COUNT * granule);
  }

  private defaultCacheFloor(values: ParameterValues, granule: number): number {
    return Math.max(roundUp(DEFAULT_CACHE_FLOOR, granule), roundUp(bytesOf(values, 'db_cache_size'), granule));
  }

  private isStandardBlockCache(parameter: string, blockSize: number): boolean {
    return parameter === `db_${blockSize / 1024}k_cache_size`;
  }
}

function startupOverhead(target: number): number {
  return Math.round(STARTUP_OVERHEAD_AT_REFERENCE + Math.max(0, target - REFERENCE_TARGET) * STARTUP_OVERHEAD_PER_GB / GB);
}

function operation(component: string, operType: string, operMode: string | null, parameter: string, initialSize: number, finalSize: number, at: Date): SgaResizeOperation {
  return { component, operType, operMode, parameter, initialSize, targetSize: finalSize, finalSize, status: 'COMPLETE', startTime: at, endTime: at };
}
