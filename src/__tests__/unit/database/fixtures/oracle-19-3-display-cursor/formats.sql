set lines 140 pages 0 feedback off tab off verify off
create table vt(x number constraint vtpk primary key, y varchar2(20));
create table vu(x number, z varchar2(10));
insert into vt select level, 'a' from dual connect by level<=100;
insert into vu select level, 'a' from dual connect by level<=100;
commit;
column id new_value sid1
select /* swz6 */ y from vt where x=3 and y='a';
select sql_id id from v$sql where sql_text='select /* swz6 */ y from vt where x=3 and y=''a''';
select * from table(dbms_xplan.display_cursor('&sid1',0,'ALLSTATS LAST'));
select * from table(dbms_xplan.display_cursor('&sid1',0,'IOSTATS LAST'));
select * from table(dbms_xplan.display_cursor('&sid1',0,'MEMSTATS LAST'));
select * from table(dbms_xplan.display_cursor('&sid1',0,'RUNSTATS_LAST'));
select * from table(dbms_xplan.display_cursor('&sid1',0,'ALLSTATS LAST +COST +BYTES'));
select * from table(dbms_xplan.display_cursor('&sid1',0,'TYPICAL -COST -BYTES'));
select * from table(dbms_xplan.display_cursor('&sid1',0,'TYPICAL -ROWS -NOTE'));
select * from table(dbms_xplan.display_cursor('&sid1',0,'BASIC +PREDICATE +NOTE'));
select * from table(dbms_xplan.display_cursor('&sid1',0,'BASIC ROWS COST'));
insert /* swz6 */ into vu values(1000,'c');
select * from table(dbms_xplan.display_cursor(null,null,'BASIC'));
insert /* swz6 */ into vu values(1001,'c');
select * from table(dbms_xplan.display_cursor(null,null,'ALLSTATS'));
explain plan for insert into vu values(1000,'c');
select * from table(dbms_xplan.display);
rollback;
drop table vt;
drop table vu;
