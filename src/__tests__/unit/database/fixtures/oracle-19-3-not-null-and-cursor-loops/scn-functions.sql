set lines 160 serveroutput on
begin scn_to_timestamp(null); end;
/
declare t timestamp; begin
 t := scn_to_timestamp(null); exception when others then dbms_output.put_line(sqlerrm||chr(10)||dbms_utility.format_error_stack||dbms_utility.format_error_backtrace); end;
/
declare t timestamp; begin
 t := scn_to_timestamp(1); end;
/
declare n number; begin
 n := timestamp_to_scn(date '2001-01-01'); end;
/
declare n number; begin
 n := timestamp_to_scn(null); end;
/
select scn_to_timestamp(1) from dual;
select timestamp_to_scn(date '2001-01-01') from dual;
select scn_to_timestamp(null) from dual;
begin raise_application_error(-20001, rpad('m',2030,'n')); end;
/
begin raise_application_error(-20001, rpad('m',2010,'n')); end;
/
