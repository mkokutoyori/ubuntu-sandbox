create package zpv is g number; procedure q; end;
/
drop package zpv;
declare v dual%rowtype; begin dbms_output.put_line('['||v.dummy||']'); end;
/
declare v dual%rowtype; n varchar2(9); begin select v.dummy into n from dual; dbms_output.put_line('['||n||']'); end;
/
declare v dual%rowtype; begin for r in (select v.dummy d from dual) loop dbms_output.put_line(r.d); end loop; end;
/
begin execute immediate 'begin null'; end;
/
begin execute immediate 'begin null; end'; end;
/
create or replace procedure hqp is begin null; end
/
show errors
drop procedure hqp;
create or replace procedure hqp(a number) is
begin
  null;
end hqp
/
show errors
drop procedure hqp;
create or replace function hqf return number is begin return 1; end
/
show errors
drop function hqf;
create or replace package hqk is procedure q; end
/
show errors
drop package hqk;
create or replace package hrk is procedure q; end;
/
create or replace package body hrk is procedure q is begin null; end; end
/
show errors
create or replace package body hrk is procedure q is begin null; end; begin null; end hrk
/
show errors
create or replace package hrk is procedure q; end hrk
/
show errors
drop package hrk;
create or replace procedure hrp is begin null; end -- fin
/
show errors
create or replace procedure hrp is begin null; end; -- fin
/
show errors
drop procedure hrp;
create or replace procedure hrp is begin zork; end
/
show errors
drop procedure hrp;
begin execute immediate 'begin null; end x'; end;
/
begin execute immediate 'begin zork; end'; end;
/
