set lines 170 pages 100 tab off
col v format a50
col k format 99999
col c format 99999
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create procedure to zcu;
connect zcu/Zcu_12345
create type va as varray(5) of varchar2(5);
/
create type nt as table of number(3);
/
create type nw as table of varchar2(5);
/
create type ob as object (a varchar2(3), b number(2), c date);
/
create type obs as table of ob;
/
create type box as object (id number, o ob);
/
create type nts as table of nt;
/
select nt(1, 2) multiset union nt(2, 3) v from dual;
select nt(1, 2) multiset union all nt(2, 3) v from dual;
select nt(1, 2, 2) multiset union distinct nt(2, 3) v from dual;
select nt(1, 2, 2, 3) multiset intersect nt(2, 2, 3, 3) v from dual;
select nt(1, 2, 2, 3) multiset intersect distinct nt(2, 2, 3, 3) v from dual;
select nt(1, 2, 2, 3) multiset except nt(2) v from dual;
select nt(1, 2, 2, 3) multiset except distinct nt(2) v from dual;
select nt(1, 1, null, null) multiset except nt(null) v from dual;
select nt(1) multiset union cast(null as nt) v from dual;
select nt(1) multiset union nw('a') v from dual;
select nt(1) multiset union 1 v from dual;
select va('a') multiset union va('b') v from dual;
select set(nt(1, 2, 2, null, null)) v from dual;
select set(cast(null as nt)) v from dual;
select set(va('a')) v from dual;
select set(1) v from dual;
select cardinality(nt(1, 2, null)) k, cardinality(nt()) c from dual;
select cardinality(cast(null as nt)) k from dual;
select cardinality(va('a')) k from dual;
select cardinality(1) k from dual;
select cardinality(nt(1), nt(2)) k from dual;
select cast(powermultiset(nt(1, 2)) as nts) v from dual;
select cast(powermultiset_by_cardinality(nt(1, 2, 3), 2) as nts) v from dual;
select 1 k from dual where 1 member of nt(1, 2);
select 2 k from dual where 3 member nt(1, 2);
select 3 k from dual where 3 not member of nt(1, 2);
select 4 k from dual where null member of nt(1, null);
select 5 k from dual where 3 not member of nt(1, null);
select 6 k from dual where 1 member of cast(null as nt);
select 7 k from dual where 'a' member of nw('a');
select 8 k from dual where 'a' member of va('a');
select 9 k from dual where 'a' member of nt(1);
select 10 k from dual where ob('a', 1, null) member of obs(ob('a', 1, null));
select 11 k from dual where nt(1, 2) submultiset of nt(1, 2, 3);
select 12 k from dual where nt(1, 1) submultiset nt(1, 2, 3);
select 13 k from dual where nt(1, 1) not submultiset of nt(1, 2, 3);
select 14 k from dual where nt() submultiset of nt(1);
select 15 k from dual where nt() is empty;
select 16 k from dual where nt(1) is empty;
select 17 k from dual where nt(1) is not empty;
select 18 k from dual where cast(null as nt) is empty;
select 19 k from dual where cast(null as nt) is not empty;
select 20 k from dual where nt(1, 2) is a set;
select 21 k from dual where nt(1, 1) is a set;
select 22 k from dual where nt(1, 1) is not a set;
select 23 k from dual where va('a') is empty;
select 24 k from dual where nt(1, 2) = nt(2, 1);
select 25 k from dual where nt(1, 2) <> nt(2, 1);
select 26 k from dual where nt(1, null) = nt(1, null);
select 27 k from dual where nt(1, null) <> nt(1, 2, 3);
select 28 k from dual where nt(1) in (nt(2), nt(1));
select 29 k from dual where nt(1) < nt(2);
select 30 k from dual where va('a') = va('a');
select 31 k from dual where ob('a', 1, null) = ob('a', 1, null);
select 32 k from dual where ob('a', 1, date '2024-01-01') = ob('a', 1, date '2024-01-01');
select 33 k from dual where ob('a', 1, date '2024-01-01') <> ob('b', 1, date '2024-01-01');
select 34 k from dual where ob('a', 1, null) < ob('b', 1, null);
select 35 k from dual where va('a') is not null and nt() is not null;
select ob('a', 1, null).b k from dual;
select ob('a', 1, date '2024-01-02').c d from dual;
select ob('a', 1, null).zz k from dual;
select box(1, ob('x', 7, null)).o.b k from dual;
select ob('a', 1, date '2024-01-02') v from dual;
select cast(collect(level) as nt) v from dual connect by level < 4;
select cast(collect(distinct mod(level, 2)) as nt) v from dual connect by level < 6;
select cast(collect(unique mod(level, 2)) as nt) v from dual connect by level < 6;
select cast(collect(level order by level desc) as nt) v from dual connect by level < 4;
select cast(collect(to_char(level)) as va) v from dual connect by level < 4;
select cast(collect(to_char(level)) as va) v from dual connect by level < 9;
select cast(collect(nullif(level, 2)) as nt) v from dual connect by level < 4;
select cast(collect(dummy) as va) v from dual where 1 = 0;
select cardinality(collect(level)) k from dual connect by level < 4;
select cast(collect(ob('a', level, null)) as obs) v from dual connect by level < 3;
select v from (select nt(1) v from dual) order by v;
select v from (select nt(1) v from dual) group by v;
select distinct v from (select nt(1) v from dual);
select distinct v from (select ob('a', 1, null) v from dual);
select count(v) k from (select nt(1) v from dual);
select count(distinct v) k from (select nt(1) v from dual);
select max(v) v from (select nt(1) v from dual);
select nt(1) || 'x' v from dual;
select nt(1) + 1 v from dual;
select to_char(nt(1)) v from dual;
select nvl(cast(null as nt), nt(5)) v from dual;
select decode(1, 1, nt(6)) v from dual;
select case when 1 = 1 then nt(7) end v from dual;
select nt(1) v from dual union all select nt(2) from dual;
select nt(1) v from dual union select nt(2) from dual;
select length(nt(1)) v from dual;
select dump(nt(1)) v from dual;
select v from (select nt(1) v from dual) where v is null;
connect / as sysdba
drop user zcu cascade;
