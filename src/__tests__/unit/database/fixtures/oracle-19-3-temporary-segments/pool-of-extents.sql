set define off tab off lines 200 pages 50 feedback off
create global temporary table system.zg1 (a number, b varchar2(100)) on commit preserve rows;
insert into system.zg1 select level, rpad('x', 100, 'x') from dual connect by level <= 20000;
select username, "USER", tablespace, contents, segtype, segfile#, extents, blocks, segrfno#, ts#, con_id from v$sort_usage where username = 'SYS';
select extent_size, total_extents - used_extents - free_extents d, total_blocks - 128 * total_extents e, max_size - total_extents f, max_used_size - total_extents g, relative_fno, ts# from v$sort_segment;
select p.extents_cached - s.total_extents a, p.extents_used - s.used_extents b, p.bytes_cached - 1048576 * s.total_extents c, p.relative_fno from v$temp_extent_pool p, v$sort_segment s;
select h.bytes_used - 1048576 * (1 + s.total_extents) a, h.blocks_used - 128 * (1 + s.total_extents) b from v$temp_space_header h, v$sort_segment s;
select count(*) - max(s.total_extents) a, min(m.block_id) b, min(m.blocks) c from v$temp_extent_map m, v$sort_segment s where m.owner = 1;
select f.allocated_space - 1048576 * (1 + s.total_extents) a, f.tablespace_size - f.free_space - 1048576 * (1 + s.used_extents) b, f.shared from dba_temp_free_space f, v$sort_segment s;
select count(*) from v$sort_usage u, v$session s where u.session_addr = s.saddr and u.session_num = s.serial# and s.sid = sys_context('userenv', 'sid');
truncate table system.zg1;
select count(*) from v$sort_usage where username = 'SYS';
select sign(total_extents - used_extents - 2) kept from v$sort_segment;
drop table system.zg1;
