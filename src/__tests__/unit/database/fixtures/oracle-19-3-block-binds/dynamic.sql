set lines 150 pages 0 tab off feedback off long 3000 serveroutput on
variable x number
variable s varchar2(20)
begin execute immediate 'begin zorg(:a); end;' using 1; end;
/
begin execute immediate 'begin :a := 1 end;' using out :x; end;
/
begin execute immediate 'begin insert into nowhere values(:a); end;' using 1; end;
/
begin execute immediate 'begin insert into nowhere values(1); end;'; end;
/
begin execute immediate 'begin zorg; end;'; end;
/
begin execute immediate 'begin zorg(:a); end;' using 1; exception when others then dbms_output.put_line(sqlcode||' '||sqlerrm); end;
/
begin execute immediate 'begin :r := :a * 2; end;' using out :x, 21; end;
/
print x
begin :s := : x; end;
/
print s
begin if :x=42 then :s:='ok'; end if; end;
/
print s
create procedure bind_q(a in number, b in out varchar2) is begin b := a; end;
/
call bind_q(zorg, :s);
call bind_q(1, zorg);
call zorg(1);
call bind_q(:x, :s);
print s
call bind_q(1+zorg, :s);
drop procedure bind_q;
