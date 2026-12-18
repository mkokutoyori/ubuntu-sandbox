set feedback off tab off
create table t88 (n number, s varchar2(10), m number);
insert into t88 (n, s, s) values (8, 'k', 'j');
insert into t88 (t88.n, t88.n) values (8, 'k');
insert into t88 (m, t88.n, t88.n) values (1, 8, 9);
insert into t88 (sys.t88.m, n, n) values (1, 8, 9);
insert into t88 t (t.m, n, n) values (1, 8, 9);
insert into t88 (   m, s, s) values (1, 'k', 'j');
insert into t88 t (t.s, t.n, s) values ('a', 8, 'k');
insert into t88 (n, t88.n) values (8, 'k');
merge into t88 d using dual on (d.n = 1) when not matched then insert (m, n, n) values (1, 2, 3);
merge into t88 d using dual on (d.n = 1) when not matched then insert (d.m, n, n) values (1, 2, 3);
merge into t88 d using dual on (d.n = 1) when not matched then insert (d.n, n) values (1, 2);
insert all into t88 (m, n, n) values (1, 8, 9) select 1 from dual;
insert all into t88 (t88.m, n, n) values (1, 8, 9) select 1 from dual;
insert all into t88 (n, t88.n) values (8, 'k') select 1 from dual;
select n, s, m from t88 order by n;
drop table t88 purge;
exit
