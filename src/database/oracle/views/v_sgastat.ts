import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { JAVA_POOL, LARGE_POOL, SHARED_IO_POOL, SHARED_POOL, STREAMS_POOL } from '../memory/SystemGlobalArea';

const SHARED_POOL_ALLOCATIONS: readonly (readonly [string, number])[] = [
  ['ksunfy_meta 1', 13442688], ['row cache mutex', 9019032], ['ASH buffers', 8388608], ['SO private sga', 7797960],
  ['private strands', 7490560], ['row cache hash', 6012688], ['KGLSG', 5260816],
];
const LARGE_POOL_ALLOCATIONS: readonly (readonly [string, number])[] = [['PX msg pool', 491520]];
const FREE_MEMORY = 'free memory';

function poolRows(pool: string, size: number, allocations: readonly (readonly [string, number])[]): (string | number)[][] {
  if (size === 0) return [];
  const named = allocations.filter(([, bytes]) => bytes < size);
  const used = named.reduce((sum, [, bytes]) => sum + bytes, 0);
  return [[pool, FREE_MEMORY, size - used], ...named.map(([name, bytes]) => [pool, name, bytes])];
}

registerView({
  name: 'V$SGASTAT',
  comment: 'SGA detailed statistics',
  query({ instance }) {
    const sga = instance.sga;
    const sharedIo = sga.size(SHARED_IO_POOL);
    return queryResult(
      [col.str('POOL', 14), col.str('NAME', 26), col.num('BYTES')],
      [
        [null, 'fixed_sga', sga.fixedSize],
        [null, 'buffer_cache', sga.bufferCaches()],
        [null, 'log_buffer', sga.redoBuffers],
        ...(sharedIo > 0 ? [[null, 'shared_io_pool', sharedIo]] : []),
        ...poolRows(SHARED_POOL, sga.size(SHARED_POOL), SHARED_POOL_ALLOCATIONS),
        ...poolRows(LARGE_POOL, sga.size(LARGE_POOL), LARGE_POOL_ALLOCATIONS),
        ...poolRows(JAVA_POOL, sga.size(JAVA_POOL), []),
        ...poolRows(STREAMS_POOL, sga.size(STREAMS_POOL), []),
      ],
    );
  },
});
