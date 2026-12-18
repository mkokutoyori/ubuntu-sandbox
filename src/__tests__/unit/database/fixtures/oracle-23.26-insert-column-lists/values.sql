set feedback off tab off
create table t88 (n number not null, s varchar2(10));
insert into t88 (t88.s, n) values ('xxxxxxxxxxxxxxx', 1);
insert into t88 (t88.n, s) values ('abc', 'x');
insert into t88 (sys.t88.s, t88.n) values ('y', null);
insert into t88 (t88.s, n) select 'xxxxxxxxxxxxxxx', 1 from dual;
merge into t88 d using dual on (d.n = 1) when not matched then insert (d.s, d.n) values ('xxxxxxxxxxxxxxx', 1);
merge into t88 d using dual on (d.n = 1) when not matched then insert (d.n, d.s) values ('abc', 'x');
select count(*) from t88;
drop table t88 purge;
exit
