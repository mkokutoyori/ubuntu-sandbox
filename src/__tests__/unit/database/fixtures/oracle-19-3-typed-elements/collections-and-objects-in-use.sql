set lines 170 pages 100 tab off serveroutput on
col v format a40
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create procedure to zcu;
connect zcu/Zcu_12345
create type va as varray(3) of varchar2(5);
/
create type nt as table of number(3);
/
create type ob as object (a varchar2(3), b number(2), c date);
/
create type obs as table of ob;
/
declare o ob := ob('abc', 1, null); begin dbms_output.put_line(o.a || o.b); o.a := 'x'; o.b := o.b + 1; dbms_output.put_line(o.a || o.b || nvl(to_char(o.c), '-')); end;
/
declare o ob; begin if o is null then dbms_output.put_line('null object'); end if; dbms_output.put_line(o.a); end;
/
declare o ob; begin o.a := 'x'; end;
/
declare o ob := ob('abc', 1); begin null; end;
/
declare l obs := obs(ob('a', 1, null), ob('b', 2, null)); n number; begin
 for i in 1 .. l.count loop dbms_output.put_line(l(i).a || l(i).b); end loop;
 l.extend; l(3) := ob('c', 3, null); l(1).b := 9;
 select sum(b) into n from table(l); dbms_output.put_line(n);
 for r in (select a, b from table(l) where b > 2 order by a) loop dbms_output.put_line(r.a || r.b); end loop;
end;
/
declare v va := va('x', 'y'); n number; begin select count(*) into n from table(v); dbms_output.put_line(n); select cast(multiset(select column_value || 'z' from table(v)) as va) into v from dual; dbms_output.put_line(v(1) || v(2)); end;
/
declare n nt; begin select nt(1.6, 2) into n from dual; dbms_output.put_line(n.count || ' ' || n(1)); end;
/
declare o ob; begin select ob('q', 5, date '2024-01-02') into o from dual; dbms_output.put_line(o.a || o.b || to_char(o.c, 'YYYY')); end;
/
declare l obs; begin select ob(substr(username, 1, 3), 1, null) bulk collect into l from user_users; dbms_output.put_line(l.count || l(1).a); end;
/
create function mk(p number) return nt is r nt := nt(); begin for i in 1 .. p loop r.extend; r(i) := i * 10; end loop; return r; end;
/
select * from table(mk(3));
select mk(2) v from dual;
select column_value from table(cast(mk(2) as nt)) where column_value > 10;
create function sm(l nt) return number is t number := 0; begin for i in 1 .. l.count loop t := t + l(i); end loop; return t; end;
/
select sm(nt(1, 2, 3)) s from dual;
create function pipe(p number) return nt pipelined is begin for i in 1 .. p loop pipe row (i); end loop; return; end;
/
select * from table(pipe(3));
declare a nt := nt(1, 2, 3); b nt := nt(2, 3, 4); c nt; begin c := a multiset union b; dbms_output.put_line(c.count); c := a multiset intersect b; dbms_output.put_line(c.count || c(1)); c := a multiset except b; dbms_output.put_line(c.count || c(1)); if 2 member of a then dbms_output.put_line('in'); end if; c := set(nt(1, 1, 2)); dbms_output.put_line(c.count); end;
/
declare x dual.dummy%type := 'bc'; begin null; end;
/
select t.a from (select ob('a', 1, null) o from dual) x, table(obs(x.o)) t;
select * from table(obs(ob('a', 1, null), ob('b', 2, null)));
select value(t) v from table(obs(ob('a', 1, null))) t;
select column_value from table(obs(ob('a', 1, null)));
connect / as sysdba
drop user zcu cascade;
