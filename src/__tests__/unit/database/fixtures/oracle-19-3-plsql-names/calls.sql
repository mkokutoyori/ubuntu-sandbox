variable x number
variable s varchar2(200)
begin :x := dbms_random.value(1); end;
/
begin :x := dbms_random.value(low=>1); end;
/
begin :x := dbms_random.value(1,2,3); end;
/
begin :x := dbms_random.value(nope=>1); end;
/
begin :s := dbms_random.string('a'); end;
/
begin :s := utl_raw.cast_to_raw; end;
/
begin :s := utl_raw.cast_to_raw(); end;
/
begin utl_raw.cast_to_raw('a'); end;
/
begin utl_raw.cast_to_raw; end;
/
begin :s := dbms_output.put_line('a'); end;
/
begin :s := dbms_output.put_line; end;
/
begin :s := dbms_output.disable; end;
/
begin :x := dbms_stats.auto_sample_size(1); end;
/
begin :x := dbms_stats.nope(1); end;
/
begin :x := dbms_stats.nope; end;
/
begin :x := sys.dbms_stats.nope(1); end;
/
begin :x := sys.dbms_stats.nope; end;
/
begin :x := sys.dbms_random.value(1); end;
/
begin sys.dbms_random.value(1); end;
/
begin dbms_stats.gather_table_stats(zorg); end;
/
begin dbms_stats.gather_table_stats(user,zorg); end;
/
begin dbms_stats.gather_table_stats(zorg,zorg2,zorg3=>1); end;
/
begin :x := 1 + dbms_random.value(1); end;
/
begin if dbms_random.nope(1) > 1 then null; end if; end;
/
begin if 1 > dbms_random.value(1) then null; end if; end;
/
begin dbms_output.put_line(dbms_random.value(1)); end;
/
begin dbms_output.put_line(dbms_random.nope(1)); end;
/
begin dbms_output.put_line(dbms_random.nope); end;
/
begin dbms_output.put_line(dbms_random.seed(1)); end;
/
begin dbms_output.put_line(dbms_session.set_role('a')); end;
/
begin dbms_stats.gather_table_stats(ownname=>user, user); end;
/
begin dbms_stats.gather_table_stats(user, 'DUAL', user, tabname=>'X'); end;
/
begin dbms_stats.gather_table_stats(ownname=>user, ownname=>user, tabname=>'X'); end;
/
begin dbms_utility.compile_schema(schema=>'A', nope=>1); end;
/
begin dbms_application_info.read_module(1, 2); end;
/
begin dbms_application_info.set_session_longops_nohint; end;
/
begin dbms_application_info.set_module('a'); end;
/
begin dbms_metadata.get_ddl('TABLE','A'); end;
/
declare v number := dbms_random.nope; begin null; end;
/
declare v number := dbms_random.value(1); begin null; end;
/
declare v dbms_stats.nope; begin null; end;
/
declare v dbms_stats.statrec; begin v.nope := 1; end;
/
begin null; exception when dbms_lob.nope then null; end;
/
begin null; exception when utl_file.invalid_path then null; end;
/
begin raise utl_file.nope; end;
/
begin dbms_stats.nope := 1; end;
/
begin for i in 1..dbms_random.nope loop null; end loop; end;
/
select dbms_random.nope from dual;
select dbms_random.value(1) from dual;
select dbms_stats.auto_sample_size from dual;
create function zfn return number is begin return dbms_random.nope(1); end;
/
show errors
drop function zfn;
create package zpk2 is x number := dbms_random.nope; end;
/
show errors
create package zpk2 is procedure p; end;
/
create package body zpk2 is procedure p is begin dbms_stats.nope(2); dbms_random.value(1); end; end;
/
show errors
drop package zpk2;
