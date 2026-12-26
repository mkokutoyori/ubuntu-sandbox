set lines 170 pages 100
set long 9000 longchunksize 200
create cluster system.zh4 (a number(5), b date);
create cluster system.zh5 (a number(5), b number(5) sort) hashkeys 7 hash is a size 50 cache;
create index system.zhi on cluster system.zh4 reverse;
create table system.zt (a number(5), c date, b number) cluster system.zh4 (a, c);
set serveroutput on
declare c clob; begin for r in (select 'CLUSTER' t, 'ZH4' n from dual union all select 'CLUSTER' t, 'ZH5' n from dual union all select 'INDEX', 'ZHI' from dual union all select 'TABLE', 'ZT' from dual) loop
c := dbms_metadata.get_ddl(r.t, r.n, 'SYSTEM'); dbms_output.put_line(length(c)||':'||replace(replace(replace(c, ' ', '.'), chr(9), '>'), chr(10), '$')); end loop; end;
/
insert into system.zt values (1, sysdate, 3);
alter index system.zhi rebuild;
select dbms_metadata.get_ddl('INDEX', 'ZHI', 'SYSTEM') d from dual;
analyze cluster system.zh4 compute statistics;
analyze cluster system.zzz compute statistics;
analyze cluster system.zh4 delete statistics;
create or replace cluster system.zh4 (a number);
drop cluster system.zh5;
drop cluster system.zh4 including tables;
