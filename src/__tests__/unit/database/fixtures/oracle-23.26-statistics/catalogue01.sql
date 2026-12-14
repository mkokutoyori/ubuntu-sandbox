set feedback on
set pagesize 100
set linesize 120
set tab off
column name format a32
column display_name format a32
select statistic#, name, class, stat_id, display_name from v$statname where name in ('logons cumulative', 'logons current', 'user commits', 'user rollbacks', 'user calls', 'recursive calls', 'session logical reads', 'CPU used by this session', 'DB time', 'db block gets', 'consistent gets', 'physical reads', 'db block changes', 'redo entries', 'redo size', 'table scans (short tables)', 'table scan rows gotten', 'parse count (total)', 'parse count (hard)', 'execute count', 'sorts (memory)', 'sorts (disk)', 'sorts (rows)', 'gc cr blocks received', 'gc current blocks received') order by statistic#;
select statistic#, name, class, stat_id from v$sysstat where name in ('logons current', 'user commits', 'sorts (rows)', 'gc cr blocks received') order by statistic#;
select con_id, count(*) from v$statname where statistic# in (2, 3, 6) group by con_id;
select con_id, count(*) from v$sysstat where statistic# in (2, 3, 6) group by con_id;
select count(*) from v$mystat m, v$statname n where m.statistic# = n.statistic# and n.name = 'logons current' and m.value = 1;
describe v$statname
describe v$sysstat
describe v$sesstat
describe v$mystat
exit
