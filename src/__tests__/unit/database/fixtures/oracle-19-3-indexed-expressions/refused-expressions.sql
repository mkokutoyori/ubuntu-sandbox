set lines 170 pages 100
create table system.zvj (id number, t varchar2(20), d date, n number);
insert into system.zvj values (1, 'a', date '2024-01-01', 1);
insert into system.zvj values (2, 'a', date '2024-01-02', 2);
create unique index system.zj1 on system.zvj (upper(t) || 'z');
create unique index system.zj1 on system.zvj (nvl(t, 'q'));
create unique index system.zj1 on system.zvj (substr(t, 1, 1), upper(t));
create unique index system.zj1 on system.zvj (n * 0);
create unique index system.zj1 on system.zvj (n * 0, t);
create unique index system.zj1 on system.zvj (t);
create unique index system.zj1 on system.zvj (t, n * 0);
create unique index system.zj1 on system.zvj (n + 1, upper(t));
create index system.zj2 on system.zvj (upper(t));
create index system.zj3 on system.zvj (upper(t));
create index system.zj3 on system.zvj (1 + n, upper(t));
create index system.zj3 on system.zvj (upper(t) || 'y');
create index system.zj4 on system.zvj (upper(t) || 'y');
create index system.zj4 on system.zvj (to_char(d));
create index system.zj4 on system.zvj (to_date(t));
create index system.zj4 on system.zvj (trunc(sysdate) - id);
create index system.zj4 on system.zvj (systimestamp);
create index system.zj4 on system.zvj (sys_context('USERENV', 'SID'));
create index system.zj4 on system.zvj (to_char(d, 'DD MON YYYY'));
create index system.zj5 on system.zvj (to_date('01/01/2024', 'DD/MM/YYYY') - id);
create index system.zj6 on system.zvj (to_date(t, 'DD/MM/YY'));
create index system.zj6 on system.zvj (case when id = 1 then 'x' when id = 2 then 'y' end);
create index system.zj7 on system.zvj (case when id = 1 then 'x' when n = 2 then 'y' end);
create index system.zj8 on system.zvj (case when id = 1 then 'x' when id is null then 'y' end);
create index system.zj9 on system.zvj (case when 1 = id then 'x' else t end);
create index system.zja on system.zvj (case when id = n then 'x' end);
create index system.zjb on system.zvj (decode(n, 1, id));
create or replace function system.zfd (x number) return number deterministic is begin return x + 1; end;
/
create or replace function system.zfn (x number) return number is begin return x + 1; end;
/
create index system.zjc on system.zvj (system.zfd(id));
create index system.zjd on system.zvj (system.zfn(id));
create index system.zjd on system.zvj (system.nosuch(id));
create index system.zjd on system.zvj (id, id * 3, 'lit');
create index system.zje on system.zvj (date '2024-01-01');
create index system.zjf on system.zvj (n + null);
create index system.zjg on system.zvj (zvj.id * 4);
create index system.zjh on system.zvj (max(id));
create index system.zji on system.zvj (level);
create index system.zjj on system.zvj (rowid);
create index system.zjk on system.zvj (id, id);
create index system.zjk on system.zvj (id * 5, id * 5);
create index system.zjl on system.zvj (n + 1.0, 1e3 * n, n * .5);
create index system.zjm on system.zvj (+n);
create index system.zjn on system.zvj (n - (n - 1), n - n - 1, n / (n * 2), (n * 2) / n, (n));
create index system.zjo on system.zvj (upper(id));
create index system.zjp on system.zvj (d - date '2020-01-01');
create index system.zjq on system.zvj (length(n), substr(n, 1, 2), nvl(t, n), nvl(n, '1'));
create index system.zjr on system.zvj (t + 1);
column column_expression format a100
column index_name format a5
column column_position format 9
select index_name, column_position, column_expression from dba_ind_expressions where table_name = 'ZVJ' order by 1, 2;
drop table system.zvj purge;
drop function system.zfd;
drop function system.zfn;
