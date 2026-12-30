set lines 160 serveroutput on
declare n number; b boolean; begin n := b is null; end;
/
declare n number; b boolean; begin n := not b; end;
/
declare n number; b boolean; begin n := b and true; end;
/
declare n number; begin n := 1 in (1,2); end;
/
declare n number; begin n := 1 between 1 and 2; end;
/
declare n number; begin n := 'a' like 'b'; end;
/
declare n number; begin n := (1 = 1); end;
/
declare n number; begin if 1+1 then null; end if; end;
/
declare n number; begin if -n then null; end if; end;
/
declare n number; begin if 'a'||n then null; end if; end;
/
declare n number; begin if (n) then null; end if; end;
/
declare n number; begin if n and true then null; end if; end;
/
declare n number; begin if true or n then null; end if; end;
/
declare n number; begin if not n then null; end if; end;
/
declare n number; b boolean; begin b := n + 1; end;
/
declare b boolean; begin if sysdate then null; end if; end;
/
declare b boolean; begin if b = 1 then null; end if; end;
/
declare b boolean; begin b := b + 1; end;
/
declare d date; b boolean; begin d := b; end;
/
declare b boolean; begin b := null; b := (1=1); b := not (1=1); dbms_output.put_line(nvl(to_char(1),'x')); dbms_output.put_line(case when nvl(b,true) then 'v' end); end;
/
declare cursor c is select dummy from dual; n number; begin open c; n := c%isopen; end;
/
declare cursor c is select dummy from dual; begin open c; if c%rowcount then null; end if; end;
/
declare b boolean; begin return; b := 1; end;
/
declare c clob; begin c := true; end;
/
create function hnf return number is begin return true; end;
/
select line,position,text from user_errors where name='HNF' order by sequence;
drop function hnf;
create procedure hnp(b boolean, n number) is begin if n then null; end if; if b then null; end if; n := b; end;
/
select line,position,text from user_errors where name='HNP' order by sequence;
drop procedure hnp;
begin for r in (select dummy as "x y", dummy d from dual union select 'a', 'b' from dual) loop dbms_output.put_line(r.d); dbms_output.put_line(r.zz); end loop; end;
/
declare v dual%rowtype; begin for r in (select v.dummy, 1+1, upper(dummy) u from dual) loop dbms_output.put_line(r.u); dbms_output.put_line(r.dummy); end loop; end;
/
begin execute immediate 'begin if 1 then null; end if; end;'; end;
/
set lines 160
declare n number; a number; begin n := a = 2; end;
/
declare n number; a number; begin n := a >= 2; end;
/
declare n number; a number; begin n := a + 1 < 2 or a = 3; end;
/
declare n number; a number; begin n := 2 < a; end;
/
declare n number; begin n := 'a' = 'b'; end;
/
