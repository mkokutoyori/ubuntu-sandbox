set define off tab off lines 200 pages 0 trimspool on feedback off
create user zru identified by "Zru_pass1" quota unlimited on users;
grant create session, create table to zru;
connect zru/Zru_pass1
create table zt (id number, grp number, code varchar2(30), d date, t timestamp);
insert into zt select level, mod(level,100), to_char(level), date '2020-01-01'+mod(level,1000), systimestamp from dual connect by level<=5000;
commit;
exec dbms_stats.gather_table_stats(user,'ZT')
explain plan for select id from zt where d > sysdate;
prompt ## d > sysdate
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where d < sysdate;
prompt ## d < sysdate
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where d > sysdate - 1;
prompt ## d > sysdate - 1
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where d = trunc(sysdate);
prompt ## d = trunc(sysdate)
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where t > systimestamp;
prompt ## t > systimestamp
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where code = user;
prompt ## code = user
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id = uid;
prompt ## id = uid
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where d > current_date;
prompt ## d > current_date
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where t > current_timestamp;
prompt ## t > current_timestamp
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where t > localtimestamp;
prompt ## t > localtimestamp
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where code = sys_context('userenv','sid');
prompt ## code = sys_context('userenv','sid')
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where d > sysdate and id = 5;
prompt ## d > sysdate and id = 5
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id = 5 and d > sysdate and grp = 3;
prompt ## id = 5 and d > sysdate and grp = 3
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where code is not null;
prompt ## code is not null
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id is null;
prompt ## id is null
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where upper(code) = 'A';
prompt ## upper(code) = 'A'
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where grp in (1,2);
prompt ## grp in (1,2)
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where grp = 1 or id = 2;
prompt ## grp = 1 or id = 2
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id <> 5;
prompt ## id <> 5
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id between 5 and 10;
prompt ## id between 5 and 10
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id > 4900 and id < 4950 and grp = 1;
prompt ## id > 4900 and id < 4950 and grp = 1
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id + 1 = 5;
prompt ## id + 1 = 5
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where length(code) = 3;
prompt ## length(code) = 3
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where rownum < 5;
prompt ## rownum < 5
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id = :b;
prompt ## id = :b
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where code = :b;
prompt ## code = :b
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where d > :b;
prompt ## d > :b
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id > :b;
prompt ## id > :b
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id = :b + 1;
prompt ## id = :b + 1
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id between :a and :b;
prompt ## id between :a and :b
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id in (:a, :b);
prompt ## id in (:a, :b)
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where code like :b;
prompt ## code like :b
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where id = grp;
prompt ## id = grp
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
explain plan for select id from zt where t = :b;
prompt ## t = :b
select operation||' '||cardinality||' '||cost||' '||cpu_cost||' a='||access_predicates||' f='||filter_predicates from plan_table where id>0 order by id;
delete plan_table;
connect / as sysdba
drop user zru cascade;
