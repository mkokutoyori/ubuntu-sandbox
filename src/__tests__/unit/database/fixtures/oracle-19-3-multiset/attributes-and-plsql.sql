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
select ob('a', 1, null).b from dual;
select box(1, ob('x', 7, null)).o.b from dual;
select nt(1) multiset union nt(2) from dual;
select cardinality(nt(1)) from dual;
select set(nt(1)) from dual;
select cast(collect(dummy order by dummy) as va) from dual;
select cast(collect(1) as nt) from dual;
select count(*) from dual where not (nt(1) = nt(1));
select count(*) from (select nt(1) v from dual) where v = nt(1);
select t.v.b from (select ob('a', 3, null) v from dual) t;
select t.v.zz from (select ob('a', 3, null) v from dual) t;
select sum(cardinality(v)) from (select nt(1, 2) v from dual union all select nt(3) from dual);
select case when nt(1) = nt(1) then 'oui' else 'non' end r from dual;
select case when 1 member of nt(1) then 'oui' else 'non' end r from dual;
select level k from dual where level member of nt(1, 3) connect by level < 5;
select k from (select 1 k from dual union all select 2 from dual) where k member of nt(2);
select 1 multiset union nt(1) from dual;
select nt(1) multiset nt(2) from dual;
select nt(1) multiset minus nt(2) from dual;
select nt(1) multiset union nt(2) multiset except nt(1) v from dual;
select 1 from dual where nt(1) is a;
select 1 from dual where nt(1) is not a table;
set serveroutput on
declare
  a nt := nt(1, 2, 2);
  b nt := nt(2, 3);
  c nt;
  procedure p(t varchar2, x nt) is
    s varchar2(200);
  begin
    if x is null then dbms_output.put_line(t || ' NULL'); return; end if;
    for i in 1 .. x.count loop s := s || ' ' || nvl(to_char(x(i)), 'null'); end loop;
    dbms_output.put_line(t || s);
  end;
  procedure q(t varchar2, x boolean) is
  begin dbms_output.put_line(t || ' ' || case when x then 'vrai' when not x then 'faux' else 'inconnu' end); end;
begin
  p('union', a multiset union b);
  p('union distinct', a multiset union distinct b);
  p('intersect', a multiset intersect b);
  p('except', a multiset except b);
  p('set', set(a));
  p('nul', a multiset union c);
  dbms_output.put_line('card ' || cardinality(a));
  q('member', 2 member of a);
  q('non member', 2 not member of a);
  q('sous', nt(2) submultiset of a);
  q('ensemble', a is a set);
  q('pas ensemble', a is not a set);
  q('vide', a is empty);
  q('non vide', a is not empty);
  q('egal', nt(1, 2) = nt(2, 1));
  q('different', nt(1, 2) <> nt(2, 1));
  q('nul', nt(null) = nt(1));
  q('dans', nt(1) in (nt(2), nt(1)));
end;
/
connect / as sysdba
drop user zcu cascade;
