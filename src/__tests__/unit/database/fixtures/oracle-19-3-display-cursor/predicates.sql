set lines 180 pages 0 tab off feedback off
create table vu(x number, zed varchar2(10), y number);
insert into vu select level,'b',level from dual connect by level<5000;
commit;
exec dbms_stats.gather_table_stats(user,'VU');
explain plan for select 1 from vu where y<>111 and y<>222 and y<>333 and y<>444 and y<>555 and y<>666 and y<>777 and y<>888 and y<>999;
select '['||plan_table_output||']' from table(dbms_xplan.display(null,null,'BASIC +PREDICATE'));
select '['||plan_table_output||']' from table(dbms_xplan.display(null,null,'TYPICAL'));
explain plan for select 1 from vu where y<>11 and y<>222 and y<>333 and y<>444 and y<>555 and y<>666 and y<>777 and y<>888 and y<>999;
select '['||plan_table_output||']' from table(dbms_xplan.display(null,null,'BASIC +PREDICATE'));
explain plan for select 1 from vu where y<>1 and y<>222 and y<>333 and y<>444 and y<>555 and y<>666 and y<>777 and y<>888 and y<>999;
select '['||plan_table_output||']' from table(dbms_xplan.display(null,null,'BASIC +PREDICATE'));
explain plan for select 1 from vu where y<>1111 and y<>2222 and y<>333 and y<>444 and y<>555 and y<>666 and y<>777 and y<>888 and y<>999;
select '['||plan_table_output||']' from table(dbms_xplan.display(null,null,'BASIC +PREDICATE'));
create index vui on vu(x,y);
select /* swd */ zed from vu where x=4 and y=4;
select '['||plan_table_output||']' from table(dbms_xplan.display_cursor(null,null,'BASIC +PREDICATE'));
drop table vu;
