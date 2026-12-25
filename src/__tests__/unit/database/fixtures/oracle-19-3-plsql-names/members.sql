set lines 200
begin dbms_flashback.nope; end;
/
begin dbms_transaction.nope(1); dbms_alert.nope; dbms_pipe.nope; end;
/
declare n number; begin n := dbms_flashback.nope; n := dbms_flashback.disable; dbms_pipe.maxwait; end;
/
select dbms_flashback.nope from dual;
select dbms_pipe.maxwait from dual;
exec dbms_redefinition.nope
begin dbms_repcat_auth.nope; dbms_lob.nope; end;
/
set serveroutput on
create or replace package zp2 is
 subtype money is number(9,2);
 subtype pct is pls_integer range 0..100;
 subtype code is varchar2(3) not null;
 subtype m2 is money;
 procedure p(a pct, b code, c m2, d zp2.money);
 procedure run;
end;
/
show errors
create or replace package body zp2 is
 procedure p(a pct, b code, c m2, d zp2.money) is begin dbms_output.put_line(a||b||c||d); end;
 procedure run is x money := 1.239; begin dbms_output.put_line(x); p(5,'abc',1.555,2); p(101,'a',1,1); end;
end;
/
show errors
exec zp2.run
declare x zp2.money; y zp2.pct; begin x := 12.345; dbms_output.put_line(x); y := 200; end;
/
drop package zp2;
