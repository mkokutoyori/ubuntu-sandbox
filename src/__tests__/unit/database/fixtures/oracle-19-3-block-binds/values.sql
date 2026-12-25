set lines 150 pages 0 tab off feedback off long 3000 serveroutput on
variable x number
variable s varchar2(30)
variable c refcursor
create table bind_v(n number, t varchar2(30)) tablespace users;
create procedure bind_p(a in number, b out number, c in out varchar2) is begin b := a*2; c := c||'!'; end;
/
create function bind_f(a number) return number is begin return a+1; end;
/
exec :x := 4; :s := 'yo'
exec bind_p(:x, :x, :s)
print x
print s
call bind_p(5, :x, :s);
print x
print s
call bind_f(7) into :x;
print x
call bind_p(5, 6, :s);
call bind_p(zorg, :x, :s);
begin insert into bind_v values(3,'k') returning n into :x; end;
/
print x
begin insert into bind_v values(:x+1,:s) returning n,t into :x,:s; update bind_v set n=n+:x where n=:x; delete from bind_v where n=:x; end;
/
print x
print s
begin open :c for select n, t from bind_v where n < :x order by n; end;
/
print c
begin for r in (select n from bind_v where n<:x) loop dbms_output.put_line(r.n||' '||:x); end loop; end;
/
begin execute immediate 'begin :1 := :2 + 1; end;' using out :x, :x; end;
/
print x
declare n number := 1; begin select count(*) into n from bind_v where t = :s or n > :x; :x := n; end;
/
print x
begin if :x > 0 then dbms_output.put_line('pos '||:x); end if; case :x when 1 then null; else :x := -:x; end case; end;
/
print x
begin :x := bind_f(:x) ; :s := upper(:s)||':x'||q'[:s]'; end; -- :s
/
print s
begin bind_p(b=>:x, a=>:x, c=>:s); end;
/
print x
print s
begin :x := 'abc'; end;
/
begin :s := rpad('a',31); end;
/
begin
  null; -- :x
  /* :s */ raise_application_error(-20001,'v='||:x);
end;
/
begin select n into :x from bind_v where n = -99; end;
/
begin select n, t into :x from bind_v; end;
/
begin bind_p(1, 2, :s); end;
/
begin :x := :s + zorg(:x); end;
/
begin select t into :s from bind_v where nope = :x; end;
/
begin :x := null; if :x is null then :x := 8; end if; end;
/
print x
declare type t is table of number; v t; begin select n bulk collect into v from bind_v where n < :x; :x := v.count; end;
/
print x
exec dbms_output.put_line(:x||:s)
exec if :x=1 then null; end if
exec bind_p(:x)
drop procedure bind_p;
drop function bind_f;
drop table bind_v purge;
