set feedback on
alter session set container = FREEPDB1;
create table t78 (name varchar2(10), n number, "QN" number);
insert into t78 values ('a', 1, 2);
merge into t78 t using (select 1 k from dual) s on (t.n = s.k) when matched then update set t.name = 'm1';
merge into t78 using (select 1 k from dual) s on (t78.n = s.k) when matched then update set t78.name = 'm2';
merge into t78 t using (select 1 k from dual) s on (t.n = s.k) when matched then update set t78.name = 'm3';
merge into t78 t using (select 1 k from dual) s on (t.n = s.k) when matched then update set s.name = 'm4';
merge into t78 t using (select 1 k from dual) s on (t.n = s.k) when matched then update set sys.t.name = 'm5';
merge into t78 t using (select 1 k from dual) s on (t.n = s.k) when matched then update set t."QN" = 9;
merge into t78 t using (select 1 k from dual) s on (t.n = s.k) when matched then update set t.nosuch = 9;
select * from t78;
drop table t78 purge;
exit
