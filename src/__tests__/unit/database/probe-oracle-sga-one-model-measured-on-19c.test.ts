/**
 * One SGA model for SHOW SGA, the startup banner, V$SGA, V$SGAINFO, V$SGA_DYNAMIC_COMPONENTS, V$MEMORY_DYNAMIC_COMPONENTS,
 * V$SGA_DYNAMIC_FREE_MEMORY, V$SGASTAT, V$BUFFER_POOL, V$BUFFER_POOL_STATISTICS, the resize-operation views and the advisors,
 * measured on a real Oracle Database 19c (19.3, non-CDB, container ora19x) with sga_target 512M, 1536M and sga_max_size 1G.
 *
 * Before the fix each view computed its own numbers: SHOW SGA printed 446693376 bytes (a 50/25/3/3 split of sga_target, a 2M fixed area,
 * an 8M redo buffer) for a 512M target, V$SGA_DYNAMIC_COMPONENTS read 256M/32M/64M/128M parameter defaults that no 19c instance has,
 * V$SGAINFO had rows 19c does not print and a Maximum SGA Size of 1G that SHOW SGA contradicted, V$BUFFER_POOL gave bytes where 19c
 * gives megabytes, and ALTER SYSTEM accepted any memory size, so sga_target=2G above sga_max_size changed nothing anywhere.
 *
 * Measured and pinned here:
 * - total = sga_max_size − max(16M, granule) + Fixed Size + Redo Buffers, Redo Buffers = log_buffer + 339968, Fixed Size 8898616;
 *   at 512M: 536868920 = 8898616 + 205520896 + 314572800 + 7876608, shared pool 192M, large pool one granule, cache 300M (steady state);
 * - granule 4M up to 1G of sga_max_size, 16M above; at 1536M: shared pool 400M, large pool 16M, Shared IO Pool 80M, cache 1024M;
 * - V$SGAINFO's 14 rows in 19c order; 20 dynamic components, 22 memory components (SGA Target, PGA Target inserted);
 * - V$BUFFER_POOL in MB, 488 buffers per 4M granule of 8K blocks, 1958 per 16M granule, KEEP id 1 sets 1-4, DEFAULT id 3 sets 9-12;
 * - a manual resize writes SHRINK db_cache_size then GROW <pool> rows (MANUAL), PREV_SIZE keeps the size before the last change;
 * - ORA-02097 followed by ORA-04033, ORA-00384, ORA-00380, ORA-00823, ORA-00827 for memory scope; at startup ORA-00823 or
 *   ORA-00821 (rounded to the granule, minimum 300M at a 4M granule) followed by ORA-01078, and the instance does not start;
 * - sga_max_size left unspecified equals sga_target, is not in the spfile and keeps ISDEFAULT TRUE.
 *
 * Discrimination (git stash of src/database, src/terminal, src/adapters): 17 of the 18 cases fail before the fix.
 * Passes either way: WITNESS — SHOW SGA's total is the sum of its four lines (structural, true of both builds).
 * The shared-pool split is fitted on the two measured targets (512M, 1536M); the advisor estimate columns are not pinned.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

const MB = 1024 * 1024;
let sh: ReturnType<typeof SqlPlusSubShell.create>['subShell'];

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  sh = SqlPlusSubShell.create(new LinuxServer('linux-server', 'sgadb', 0, 0), ['/', 'as', 'sysdba']).subShell;
  sh.processLine('set linesize 250 pagesize 200');
});

const run = (line: string): string => sh.processLine(line).output.join('\n');

function values(sql: string): string[] {
  run('set heading off feedback off pagesize 0');
  const lines = run(sql).split('\n').map(line => line.trim()).filter(line => line !== '');
  run('set heading on feedback on pagesize 200');
  return lines;
}

const value = (sql: string): string => values(sql)[0];

function sgaLines(text: string): Record<string, number> {
  const areas: Record<string, number> = {};
  for (const match of text.matchAll(/^(Total System Global Area|Fixed Size|Variable Size|Database Buffers|Redo Buffers)\s+(\d+) bytes$/gm)) {
    areas[match[1]] = Number(match[2]);
  }
  return areas;
}

function restart(): string {
  run('shutdown immediate');
  return run('startup');
}

describe('one SGA model, measured on Oracle 19c', () => {
  it('SHOW SGA at the default 512M target prints the measured total and the steady-state split', () => {
    expect(sgaLines(run('show sga'))).toEqual({
      'Total System Global Area': 536868920, 'Fixed Size': 8898616, 'Variable Size': 205520896, 'Database Buffers': 314572800, 'Redo Buffers': 7876608,
    });
  });

  it('V$SGA, V$SGAINFO and the startup banner tell the same story as SHOW SGA', () => {
    const shown = sgaLines(run('show sga'));
    expect(values("select name || '=' || value from v$sga;")).toEqual([
      `Fixed Size=${shown['Fixed Size']}`, `Variable Size=${shown['Variable Size']}`, `Database Buffers=${shown['Database Buffers']}`, `Redo Buffers=${shown['Redo Buffers']}`,
    ]);
    expect(value("select bytes from v$sgainfo where name = 'Maximum SGA Size';")).toBe(String(shown['Total System Global Area']));
    expect(value("select bytes from v$sgainfo where name = 'Buffer Cache Size';")).toBe(String(shown['Database Buffers']));
    expect(value("select sum(bytes) from v$sgainfo where name in ('Shared Pool Size','Large Pool Size','Java Pool Size','Streams Pool Size','Free SGA Memory Available');")).toBe(String(shown['Variable Size']));
    expect(sgaLines(restart())).toEqual(shown);
  });

  it('V$SGAINFO lists the 14 rows of 19c in order', () => {
    expect(values("select name || '|' || bytes || '|' || resizeable from v$sgainfo;")).toEqual([
      'Fixed SGA Size|8898616|No', 'Redo Buffers|7876608|No', 'Buffer Cache Size|314572800|Yes', 'In-Memory Area Size|0|No',
      'Shared Pool Size|201326592|Yes', 'Large Pool Size|4194304|Yes', 'Java Pool Size|0|Yes', 'Streams Pool Size|0|Yes',
      'Shared IO Pool Size|0|Yes', 'Data Transfer Cache Size|0|Yes', 'Granule Size|4194304|No', 'Maximum SGA Size|536868920|No',
      'Startup overhead in Shared Pool|190702072|No', 'Free SGA Memory Available|0|',
    ]);
  });

  it('V$SGA_DYNAMIC_COMPONENTS lists the 20 components of 19c, the DEFAULT cache INITIALIZING', () => {
    expect(values("select component || '|' || current_size || '|' || user_specified_size || '|' || last_oper_type || '|' || granule_size from v$sga_dynamic_components;")).toEqual([
      'shared pool|201326592|0|STATIC|4194304', 'large pool|4194304|0|STATIC|4194304', 'java pool|0|0|STATIC|4194304', 'streams pool|0|0|STATIC|4194304',
      'unified pga pool|0|0|STATIC|4194304', 'memoptimize buffer cache|0|0|STATIC|4194304', 'DEFAULT buffer cache|314572800|0|INITIALIZING|4194304',
      'KEEP buffer cache|0|0|STATIC|4194304', 'RECYCLE buffer cache|0|0|STATIC|4194304', 'DEFAULT 2K buffer cache|0|0|STATIC|4194304',
      'DEFAULT 4K buffer cache|0|0|STATIC|4194304', 'DEFAULT 8K buffer cache|0|0|STATIC|4194304', 'DEFAULT 16K buffer cache|0|0|STATIC|4194304',
      'DEFAULT 32K buffer cache|0|0|STATIC|4194304', 'Shared IO Pool|0|0|STATIC|4194304', 'Data Transfer Cache|0|0|STATIC|4194304',
      'In-Memory Area|0|0|STATIC|4194304', 'In Memory RW Extension Area|0|0|STATIC|4194304', 'In Memory RO Extension Area|0|0|STATIC|4194304',
      'ASM Buffer Cache|0|0|STATIC|4194304',
    ]);
    expect(values('select count(*) from v$sga_resize_ops;')).toEqual(['21']);
  });

  it('V$MEMORY_DYNAMIC_COMPONENTS inserts SGA Target and PGA Target where 19c does', () => {
    const components = values('select component from v$memory_dynamic_components;');
    expect(components).toHaveLength(22);
    expect(components.slice(4, 7)).toEqual(['unified pga pool', 'SGA Target', 'memoptimize buffer cache']);
    expect(components.slice(20)).toEqual(['PGA Target', 'ASM Buffer Cache']);
    expect(value("select current_size from v$memory_dynamic_components where component = 'SGA Target';")).toBe(String(512 * MB));
  });

  it('V$SGASTAT pools add up to the components and the null pool to the fixed area, the caches and the redo buffers', () => {
    expect(values("select nvl(pool, '-') || '=' || sum(bytes) from v$sgastat group by pool order by 1;")).toEqual([
      `-=${8898616 + 314572800 + 7876608}`, `large pool=${4 * MB}`, `shared pool=${192 * MB}`,
    ]);
    expect(value("select bytes from v$sgastat where pool = 'large pool' and name = 'PX msg pool';")).toBe('491520');
  });

  it('V$BUFFER_POOL and V$BUFFER_POOL_STATISTICS read the cache in megabytes and buffers', () => {
    expect(values("select id || '|' || name || '|' || block_size || '|' || resize_state || '|' || current_size || '|' || buffers || '|' || target_size || '|' || prev_size || '|' || lo_setid || '|' || hi_setid || '|' || set_count from v$buffer_pool;"))
      .toEqual(['3|DEFAULT|8192|STATIC|300|36600|300|0|9|12|4']);
    expect(values("select set_msize || '|' || cnum_repl || '|' || cnum_set from v$buffer_pool_statistics;")).toEqual(['36600|36600|36600']);
  });

  it('the advisors start from the sizes the other views report', () => {
    expect(values("select size_for_estimate || '|' || buffers_for_estimate from v$db_cache_advice where size_factor = 1;")).toEqual(['300|36600']);
    expect(values('select count(*) from v$db_cache_advice;')).toEqual(['21']);
    expect(values('select shared_pool_size_for_estimate from v$shared_pool_advice where shared_pool_size_factor = 1;')).toEqual(['192']);
    expect(values('select sga_size from v$sga_target_advice order by sga_size_factor;')).toEqual(['256', '384', '512', '640', '768', '896', '1024']);
    expect(values('select pga_target_for_estimate from v$pga_target_advice where pga_target_factor = 1;')).toEqual([String(128 * MB)]);
    expect(values('select count(*) from v$pga_target_advice;')).toEqual(['14']);
    expect(values('select count(*) from v$java_pool_advice;')).toEqual(['0']);
    expect(values('select count(*) from v$memory_target_advice;')).toEqual(['0']);
  });

  it('a manual shared_pool_size grows the shared pool out of the DEFAULT cache, in every view at once', () => {
    expect(run('alter system set shared_pool_size=300M scope=memory;')).toContain('System altered.');
    expect(values("select component || '|' || current_size || '|' || min_size || '|' || max_size || '|' || user_specified_size || '|' || oper_count || '|' || last_oper_type || '|' || last_oper_mode from v$sga_dynamic_components where component in ('shared pool','DEFAULT buffer cache');")).toEqual([
      'shared pool|314572800|201326592|314572800|314572800|1|GROW|MANUAL',
      'DEFAULT buffer cache|201326592|201326592|314572800|0|1|SHRINK|MANUAL',
    ]);
    expect(values("select component || '|' || oper_type || '|' || oper_mode || '|' || parameter || '|' || initial_size || '|' || final_size from v$sga_resize_ops where oper_mode = 'MANUAL';")).toEqual([
      'DEFAULT buffer cache|SHRINK|MANUAL|db_cache_size|314572800|201326592',
      'shared pool|GROW|MANUAL|shared_pool_size|201326592|314572800',
    ]);
    expect(values("select oper_type from v$memory_resize_ops where oper_mode = 'MANUAL';")).toEqual(['SHRINK', 'GROW']);
    expect(sgaLines(run('show sga'))).toEqual({
      'Total System Global Area': 536868920, 'Fixed Size': 8898616, 'Variable Size': 205520896 + 108 * MB, 'Database Buffers': 314572800 - 108 * MB, 'Redo Buffers': 7876608,
    });
    expect(values("select current_size || '|' || prev_size || '|' || prev_buffers from v$buffer_pool;")).toEqual(['192|300|36600']);
  });

  it('setting a pool back to 0 keeps its size and clears USER_SPECIFIED_SIZE', () => {
    run('alter system set shared_pool_size=300M scope=memory;');
    run('alter system set shared_pool_size=0 scope=memory;');
    expect(values("select current_size || '|' || user_specified_size || '|' || oper_count from v$sga_dynamic_components where component = 'shared pool';")).toEqual(['314572800|0|1']);
  });

  it('memory-scope sizes that cannot be honoured are refused with the 19c errors and leave the parameter alone', () => {
    const refusal = (line: string): string[] => run(line).split('\n').filter(text => text.startsWith('ORA-'));
    expect(refusal('alter system set shared_pool_size=1500M scope=memory;')).toEqual([
      'ORA-02097: parameter cannot be modified because specified value is invalid', 'ORA-04033: Insufficient memory to grow pool',
    ]);
    expect(refusal('alter system set db_cache_size=1500M scope=memory;')).toEqual([
      'ORA-02097: parameter cannot be modified because specified value is invalid', 'ORA-00384: Insufficient memory to grow cache',
    ]);
    expect(refusal('alter system set db_8k_cache_size=16M scope=memory;')).toEqual([
      'ORA-02097: parameter cannot be modified because specified value is invalid', 'ORA-00380: cannot specify db_8k_cache_size since 8K is the standard block size',
    ]);
    expect(refusal('alter system set sga_target=2G scope=memory;')).toEqual([
      'ORA-02097: parameter cannot be modified because specified value is invalid', 'ORA-00823: Specified value of sga_target greater than sga_max_size',
    ]);
    expect(refusal('alter system set sga_target=100M scope=memory;')).toEqual([
      'ORA-02097: parameter cannot be modified because specified value is invalid', 'ORA-00827: could not shrink sga_target to specified value',
    ]);
    expect(values("select name || '=' || value from v$parameter where name in ('shared_pool_size','db_cache_size','sga_target') order by name;"))
      .toEqual(['db_cache_size=0', `sga_target=${512 * MB}`, 'shared_pool_size=0']);
    expect(sgaLines(run('show sga'))['Total System Global Area']).toBe(536868920);
  });

  it('an spfile sga_target above sga_max_size is accepted, and the next startup fails with ORA-00823 and ORA-01078', () => {
    run('alter system set sga_max_size=600M scope=spfile;');
    expect(run('alter system set sga_target=2G scope=spfile;')).toContain('System altered.');
    run('shutdown immediate');
    const refused = ['ORA-00823: Specified value of sga_target greater than sga_max_size', 'ORA-01078: failure in processing system parameters'];
    expect(run('startup').split('\n').filter(line => line !== '')).toEqual(refused);
    expect(run('startup').split('\n').filter(line => line !== '')).toEqual(refused);
  });

  it('an sga_target too small for the startup overhead fails with ORA-00821 rounded to the granule, then ORA-01078', () => {
    run('alter system set sga_target=150M scope=spfile;');
    run('shutdown immediate');
    expect(run('startup').split('\n').filter(line => line !== '')).toEqual([
      'ORA-00821: Specified value of sga_target 152M is too small, needs to be at least 300M', 'ORA-01078: failure in processing system parameters',
    ]);
  });

  it('a KEEP cache takes at least four granules from the DEFAULT cache and shows in V$BUFFER_POOL and V$SGASTAT', () => {
    expect(run('alter system set db_keep_cache_size=8M scope=memory;')).toContain('System altered.');
    expect(values("select current_size || '|' || user_specified_size || '|' || last_oper_type from v$sga_dynamic_components where component = 'KEEP buffer cache';")).toEqual(['16777216|16777216|GROW']);
    expect(values("select id || '|' || name || '|' || current_size || '|' || buffers || '|' || lo_setid || '|' || hi_setid from v$buffer_pool order by id;")).toEqual([
      '1|KEEP|16|1952|1|4', '3|DEFAULT|284|34648|9|12',
    ]);
    expect(value("select bytes from v$sgastat where name = 'buffer_cache';")).toBe(String(300 * MB));
    expect(sgaLines(run('show sga'))['Database Buffers']).toBe(300 * MB);
  });

  it('an sga_max_size above sga_target leaves free SGA memory that sga_target can then take', () => {
    run('alter system set sga_max_size=1G scope=spfile;');
    expect(sgaLines(restart())).toEqual({
      'Total System Global Area': 1073739832, 'Fixed Size': 8898616, 'Variable Size': 205520896 + 512 * MB, 'Database Buffers': 314572800, 'Redo Buffers': 7876608,
    });
    expect(values('select current_size from v$sga_dynamic_free_memory;')).toEqual([String(512 * MB)]);
    expect(run('alter system set sga_target=600M scope=memory;')).toContain('System altered.');
    expect(values('select current_size from v$sga_dynamic_free_memory;')).toEqual([String(424 * MB)]);
    expect(values("select current_size || '|' || last_oper_type || '|' || last_oper_mode from v$sga_dynamic_components where component = 'DEFAULT buffer cache';")).toEqual([`${388 * MB}|GROW|DEFERRED`]);
    expect(sgaLines(run('show sga'))['Total System Global Area']).toBe(1073739832);
  });

  it('sga_max_size left unspecified follows sga_target, stays out of the spfile and keeps ISDEFAULT TRUE', () => {
    expect(run('show parameter sga_max_size')).toMatch(/sga_max_size\s+big integer 512M/);
    expect(values("select value || '|' || isdefault from v$parameter where name = 'sga_max_size';")).toEqual([`${512 * MB}|TRUE`]);
    expect(values("select isspecified from v$spparameter where name = 'sga_max_size';")).toEqual(['FALSE']);
  });

  it('at 1536M the granule is 16M and the split is the one measured on the first startup', () => {
    run('alter system set sga_target=1536M scope=spfile;');
    restart();
    expect(values("select component || '=' || current_size from v$sga_dynamic_components where current_size > 0;")).toEqual([
      `shared pool=${400 * MB}`, `large pool=${16 * MB}`, `DEFAULT buffer cache=${1024 * MB}`, `Shared IO Pool=${80 * MB}`,
    ]);
    expect(value("select bytes from v$sgainfo where name = 'Granule Size';")).toBe(String(16 * MB));
    expect(values("select current_size || '|' || buffers from v$buffer_pool;")).toEqual(['1024|125312']);
  });

  it('WITNESS: SHOW SGA prints a total that is the sum of its four areas', () => {
    const shown = sgaLines(run('show sga'));
    expect(shown['Total System Global Area']).toBe(shown['Fixed Size'] + shown['Variable Size'] + shown['Database Buffers'] + shown['Redo Buffers']);
  });
});
