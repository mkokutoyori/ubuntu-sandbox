WITH e(id, mgr, nm) AS (SELECT 1, NULL, 'a' FROM dual UNION ALL SELECT 2, 1, 'c' FROM dual UNION ALL SELECT 3, 1, 'b' FROM dual), t(id, nm, lvl) AS (SELECT id, nm, 1 FROM e WHERE mgr IS NULL UNION ALL SELECT e.id, e.nm, t.lvl + 1 FROM t JOIN e ON e.mgr = t.id) SEARCH DEPTH FIRST BY nm SET ord SELECT id, ord FROM t;
WITH e(id, mgr) AS (SELECT 1, 2 FROM dual UNION ALL SELECT 2, 1 FROM dual), t(id, mgr) AS (SELECT id, mgr FROM e WHERE id = 1 UNION ALL SELECT e.id, e.mgr FROM t JOIN e ON e.id = t.mgr) CYCLE id SET is_cycle TO 'Y' DEFAULT 'N' SELECT id, is_cycle FROM t;
create table zwc (v5c varchar2(5 char), v10 varchar2(10), v4c varchar2(4 char), v5b varchar2(5 byte), v20c varchar2(20 char));
create view zv1 as SELECT v5c x FROM zwc UNION ALL SELECT v10 FROM zwc UNION ALL SELECT v4c FROM zwc;
create view zv2 as SELECT v5b x FROM zwc UNION ALL SELECT v10 FROM zwc UNION ALL SELECT v5c FROM zwc;
create view zv3 as SELECT v5c x FROM zwc UNION ALL SELECT v10 FROM zwc;
create view zv4 as SELECT v10 x FROM zwc UNION ALL SELECT v5c FROM zwc UNION ALL SELECT v4c FROM zwc;
create view zv5 as SELECT v4c x FROM zwc UNION ALL SELECT v5c FROM zwc UNION ALL SELECT v10 FROM zwc;
create view zv6 as SELECT v5c x FROM zwc UNION SELECT v10 FROM zwc UNION SELECT v4c FROM zwc;
create view zv7 as SELECT v10 x FROM zwc UNION ALL SELECT v4c FROM zwc UNION ALL SELECT v5b FROM zwc;
create view zv8 as SELECT v5c x FROM zwc UNION ALL SELECT v10 FROM zwc UNION ALL SELECT v4c FROM zwc UNION ALL SELECT v10 FROM zwc;
create view zv9 as SELECT v4c x FROM zwc UNION ALL SELECT v10 FROM zwc UNION ALL SELECT v10 FROM zwc UNION ALL SELECT v5c FROM zwc;
col table_name for a5
col data_type for a10
select table_name, data_type, data_length, char_length, char_used from user_tab_columns where table_name like 'ZV_' order by 1;
begin for i in 1..9 loop execute immediate 'drop view zv'||i; end loop; end;
/
drop table zwc;
