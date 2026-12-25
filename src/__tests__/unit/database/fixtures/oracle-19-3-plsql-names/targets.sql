set lines 200
declare v zorgtype; begin null; end;
/
declare v zorgtype; w number := zorg; begin v := 1; end;
/
declare v zown.zorgtype; begin null; end;
/
declare v varchar2(3) := zorg; begin select dummy into v from dual; end;
/
declare v number := zorg; begin update dual set dummy=v; end;
/
declare e exception; v number := zorg; begin raise e; exception when e then v := 1; end;
/
declare procedure p(a number := zorg) is begin a := 1; end; begin p(1); end;
/
declare function f return number is begin return 1; end; v number := f; begin null; end;
/
declare function f return zorg is begin return 1; end; begin null; end;
/
declare type t is table of zorg; v t; begin null; end;
/
declare type t is table of number; v t := t(zorg); begin null; end;
/
declare cursor c(a number := zorg) is select 1 from dual; begin null; end;
/
declare v dual.nope%type; begin null; end;
/
begin begin null; exception when zorg then null; end; zorg2; end;
/
begin raise utl_file.invalid_path2; exception when utl_file.nope then null; end;
/
begin raise standard.no_data_found; exception when sys.standard.no_data_found then null; end;
/
begin raise no_data_foundx; end;
/
declare no_data_foundz number; begin raise no_data_foundz; end;
/
begin dbms_application_info.read_module(-1, upper('a')); end;
/
begin dbms_application_info.read_module('it''s', 1.50); end;
/
begin dbms_application_info.read_module(length('a')+1, sqlerrm); end;
/
begin dbms_application_info.read_module((1), dbms_stats.auto_sample_size); end;
/
declare c constant varchar2(3) := 'a'; begin dbms_application_info.read_module(c, c); end;
/
begin for i in 1..2 loop dbms_application_info.read_module(i, i); end loop; end;
/
create package body zq3 is begin null; end;
/
show errors
create procedure zq4 is begin :x := 1; end;
/
show errors
create or replace procedure zq4(a number) is begin a := 1; end;
/
show errors
create or replace procedure zq4 is v zorgtype; begin null; exception when zorg then null; end;
/
show errors
drop procedure zq4;
alter session set nls_language=french;
declare v number := w; w number; begin null; end;
/
