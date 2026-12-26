set lines 160 serveroutput on
create table zc (a number);
declare procedure p(n number not null) is begin null; end; begin p(null); end;
/
create procedure zpn(n natural) is begin null; end;
/
create procedure zpn2(n naturaln) is begin dbms_output.put_line('in '||n); end;
/
exec zpn2(null)
declare v number; begin zpn2(v); end;
/
declare x number not null := 1; begin x := null; end;
/
declare x number not null := 1; v number; begin x := v; end;
/
declare x number not null; begin null; end;
/
select scn_to_timestamp(null) from dual;
begin dbms_output.put_line(scn_to_timestamp(null)); end;
/
select timestamp_to_scn(null) from dual;
drop procedure zpn;
drop procedure zpn2;
declare x naturaln; begin null; end;
/
declare x simple_integer; begin null; end;
/
declare x simple_integer := 1; begin x := null; end;
/
declare subtype s is number not null; x s := 1; begin x := null; end;
/
declare procedure q(n positiven) is begin null; end; begin q(n => null); end;
/
declare procedure q(n positiven) is begin null; end; v number; begin q(v); end;
/
declare procedure q(n simple_integer) is begin null; end; begin q(null); end;
/
create procedure zpq(n simple_integer, m positiven default 1) is begin dbms_output.put_line(n||m); end;
/
exec zpq(null)
exec zpq(3)
exec zpq(3, null)
begin
  zpq(3,
      m => null);
end;
/
declare v pls_integer; begin zpq(3, v); end;
/
begin zpq(3, 0); end;
/
begin zpq('x'); end;
/
declare t timestamp; begin t := scn_to_timestamp(dbms_flashback.get_system_change_number); if t is not null then dbms_output.put_line('t'); end if; end;
/
declare n number; begin n := timestamp_to_scn(systimestamp); if n > 0 then dbms_output.put_line('n'); end if; end;
/
begin begin null; end zork zork; end;
/
begin begin null; end 5; end;
/
drop procedure zpq;
declare
 procedure p(x out simple_integer) is begin dbms_output.put_line('['||x||']'); x := 3; end;
begin
 declare y number; begin p(y); dbms_output.put_line(y); end;
end;
/
declare
 y number := 5;
 procedure p(x out number) is begin dbms_output.put_line('['||x||']'); end;
begin
 p(y); dbms_output.put_line('<'||y||'>');
end;
/
drop table zc purge;
