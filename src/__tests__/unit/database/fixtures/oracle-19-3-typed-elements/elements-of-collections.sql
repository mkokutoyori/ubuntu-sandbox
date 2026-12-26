set lines 170 pages 100 tab off serveroutput on
col v format a40
create user zcu identified by "Zcu_12345" default tablespace users quota unlimited on users;
grant create session, create table, create type, create procedure to zcu;
connect zcu/Zcu_12345
create type va as varray(3) of varchar2(5);
/
create type nt as table of number(3);
/
create type nx as table of number(5,1);
/
create type nd as table of date;
/
create type nc as table of char(4);
/
create type ob as object (a varchar2(3), b number(2), c date);
/
create type obs as table of ob;
/
select va('toolong1') v from dual;
select va('ab', 12345) v from dual;
select va('ab', 123456) v from dual;
select nt(1000) v from dual;
select nt(1.6, '7', null) v from dual;
select nt('x') v from dual;
select nx(1.26, -1.25) v from dual;
select nd('zz') v from dual;
select nc('ab') v from dual;
select nc('abcde') v from dual;
select va('a', 'b', 'c', 'd') v from dual;
select ob('abcd', 1, null) v from dual;
select ob('abc', 100, null) v from dual;
select ob('abc', 1.7, null) v from dual;
select ob('abc', 1) v from dual;
select obs(ob('a', 1, null)) v from dual;
select obs(1) v from dual;
select nt(nt(1)) v from dual;
select column_value from table(nt(1.6, 2));
select column_value from table(nt(1000));
select cast(multiset(select level * 1.5 from dual connect by level < 4) as nt) v from dual;
select cast(multiset(select level * 500 from dual connect by level < 4) as nt) v from dual;
select cast(multiset(select 'abcdefgh' from dual) as va) v from dual;
declare n nt; begin select 1000 bulk collect into n from dual; end;
/
declare n nt; begin select 1.7 bulk collect into n from dual; dbms_output.put_line(n(1)); end;
/
declare n nt; begin select 'x' bulk collect into n from dual; end;
/
declare v va; begin select 'abcdefgh' bulk collect into v from dual; end;
/
declare v va; begin select 'a' bulk collect into v from dual connect by level < 6; end;
/
declare cursor c is select 'abcdefgh' from dual; v va; begin open c; fetch c bulk collect into v; end;
/
declare v va; begin execute immediate 'select ''abcdefgh'' from dual' bulk collect into v; end;
/
declare type l is table of number not null; x l := l(1); y number; begin x(1) := y; end;
/
declare type l is table of number not null; x l := l(1); begin x(1) := null; end;
/
declare type l is table of number not null; x l := l(1); begin x.extend; end;
/
declare type l is table of number not null; x l := l(1); begin x.extend(2, 1); dbms_output.put_line(x.count || ' ' || x(3)); end;
/
declare v va := va('a', 'b'); begin v.extend(1, 2); dbms_output.put_line(v(3)); v.extend(1, 1); end;
/
declare o ob := ob('abcd', 1, null); begin null; end;
/
declare o ob := ob('abc', 1.7, null); begin dbms_output.put_line(o.b); o.b := 100; end;
/
declare type l is table of dual.dummy%type; x l := l('a', 'bc'); begin null; end;
/
declare type r is record (a varchar2(2)); type l is table of r; x l := l(); begin x.extend; x(1).a := 'abc'; end;
/
declare c nc := nc('ab'); begin dbms_output.put_line('[' || c(1) || ']'); end;
/
declare c nc := nc('abcde'); begin null; end;
/
declare c char(4) := 'ab'; begin dbms_output.put_line('[' || c || ']'); c := 'abcde'; end;
/
declare d nd := nd(sysdate, 'x'); begin null; end;
/
declare subtype s is varchar2(2); type l is table of s; x l := l('abc'); begin null; end;
/
declare n nt := nt('12', '3x'); begin null; end;
/
connect / as sysdba
drop user zcu cascade;
