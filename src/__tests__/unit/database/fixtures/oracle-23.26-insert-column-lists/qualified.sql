set feedback off tab off
create table t88 (n number, s varchar2(10));
insert into t88 t (t.n, s) values (1, 'c');
insert into t88 t (t.n, t.s) values (2, 'd');
insert into t88 (t88.n, s) values (4, 'g');
insert into t88 t (t88.n, s) values (5, 'h');
insert into t88 t (z.n, s) values (6, 'i');
insert into t88 (sys.t88.n, s) values (7, 'j');
insert into t88 ("T88".n, s) values (9, 'l');
insert into t88 (t88 . n, s) values (10, 'm');
insert into t88 (sys.z.n, s) values (11, 'o');
insert into t88 (t88.q, s) values (12, 'p');
insert all into t88 x (n, s) values (3, 'e') select 1 from dual;
insert all into t88 x values (6, 'h') select 1 from dual;
insert all into t88 (t88.n, s) values (14, 'f') select 1 from dual;
insert all into t88 (z.n, s) values (15, 'g') select 1 from dual;
merge into t88 d using dual on (d.n = 16) when not matched then insert (d.n, d.s) values (16, 'f');
merge into t88 using dual on (t88.n = 17) when not matched then insert (t88.n, s) values (17, 'q');
merge into t88 d using dual on (d.n = 18) when not matched then insert (t88.n, s) values (18, 'k');
merge into t88 d using dual on (d.n = 19) when not matched then insert (z.n, s) values (19, 'l');
merge into t88 d using dual on (d.n = 20) when not matched then insert (sys.t88.n, s) values (20, 'r');
select n, s from t88 order by n;
drop table t88 purge;
exit
