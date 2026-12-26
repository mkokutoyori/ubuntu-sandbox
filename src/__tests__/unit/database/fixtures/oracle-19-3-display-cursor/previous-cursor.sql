set lines 140 pages 0 tab off feedback off
create table vt(x number);
exec dbms_stats.gather_table_stats(user,'VT');
select plan_table_output p from table(dbms_xplan.display_cursor) where rownum<4;
begin declare n number; begin select count(*) into n from dual; end; end;
/
select plan_table_output p from table(dbms_xplan.display_cursor) where rownum<4;
select prev_sql_id from v$session where sid=0;
drop table vt;
