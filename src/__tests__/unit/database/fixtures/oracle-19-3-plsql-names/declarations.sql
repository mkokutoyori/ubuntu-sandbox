set lines 200
declare procedure p is begin null; exception when zorg then null; end; begin null; end;
/
declare procedure p is begin zorg2; exception when zorg then null; when zorg4 then zorg5; end; begin zorg3; end;
/
begin begin zorg2; exception when zorg then zorg4; end; zorg3; exception when others then zorg5; end;
/
declare v number := zorg; begin if v > 1 then v := 2; end if; while v < 2 loop null; end loop; end;
/
declare v zorgtype; begin v.a := 1; v(1) := 2; dbms_output.put_line(v.b); end;
/
declare v number := zorg; begin for i in 1..v loop null; end loop; raise_application_error(-20001, v); end;
/
declare c constant number := 1; begin c := 2; end;
/
begin for i in 1..2 loop i := 3; end loop; end;
/
declare v number; begin raise v; end;
/
declare v number; begin null; exception when v then null; end;
/
declare v number; v varchar2(3); begin v := 1; end;
/
declare v number := zorg + zorg2; begin null; end;
/
declare procedure p(a out number) is begin a := 1; end; begin p(1); end;
/
declare procedure p(a out number, b in out varchar2) is begin a := 1; end; begin p(1, 'x'); end;
/
declare v dual; begin null; end;
/
declare v dbms_output; begin null; end;
/
declare v constant number not null default zorg; begin null; end;
/
declare v number := zorg; begin null; end;
/
declare v number := zorg; begin v := 1; dbms_output.put_line(v); end;
/
declare v number := dbms_random.nope; w number := v; begin v := 1; end;
/
declare v number := zorg; w number := zorg2; begin zorg3; end;
/
declare v dbms_stats.nope; begin v := 1; end;
/
declare v constant number := zorg; begin null; end;
/
declare v number not null := zorg; begin null; end;
/
declare v number default zorg(1); begin null; end;
/
declare v date := sysdate; w number := dbms_random.value; x varchar2(3) := user; begin null; end;
/
declare v number := w; w number; begin null; end;
/
declare procedure p(a number := zorg) is begin null; end; begin null; end;
/
declare procedure p is v number := zorg; begin null; end; begin null; end;
/
declare type t is record(a number := zorg); begin null; end;
/
declare v number(3) := zorg; begin declare w varchar2(3) := zorg2; begin null; end; end;
/
begin raise zorg; end;
/
begin raise utl_file.invalid_path; end;
/
begin null; exception when zorg then null; end;
/
begin zorg2; exception when zorg then null; end;
/
begin null; exception when no_data_found or zorg then zorg3; end;
/
begin dbms_application_info.read_module(1, 'a'); end;
/
begin dbms_application_info.read_module(null, action_name=>'a'); end;
/
begin dbms_application_info.read_module(1+1, sysdate); end;
/
declare s varchar2(99); begin dbms_application_info.read_module(s, 'b'); end;
/
begin dbms_stats.gather_table_stats(ownname=>user, 'X'); end;
/
begin dbms_stats.gather_table_stats(ownname=>zorg, 'X'); end;
/
begin dbms_stats.gather_table_stats(ownname=>user, 1+2); end;
/
begin dbms_stats.nope(a=>user, 1+2); end;
/
create procedure zq1 is v number := zorg; begin null; end;
/
show errors
create or replace procedure zq1(a number := zorg) is begin null; end;
/
show errors
create or replace procedure zq1 is begin raise zorg; end;
/
show errors
drop procedure zq1;
create package zq2 is procedure p; end;
/
create package body zq2 is procedure p is v number := dbms_random.nope; begin dbms_stats.nope(2); :x := 1; end; end;
/
show errors
create or replace package body zq2 is procedure p is v number := zorg; begin dbms_stats.nope(2); zorg2; end; end;
/
show errors
drop package zq2;
begin dbms_stats.nope := 1; end;
/
begin dbms_stats.auto_sample_size := 1; end;
/
