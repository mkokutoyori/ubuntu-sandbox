set tab off
set feedback off
create or replace procedure p66 as begin x := 1; end;
/
prompt ## qualified
show errors procedure sys.p66
show errors procedure SYS.P66
prompt ## quoted
show errors procedure "P66"
show errors procedure "p66"
show errors procedure "SYS".p66
show errors procedure sys."P66"
show errors procedure "sys".p66
prompt ## unknown schema, long name, digit, dollar
show errors procedure nosuch.p66
show errors procedure abcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghij
show errors procedure 9p
show errors procedure p$66
prompt ## malformed
show errors procedure a.b.c
show errors procedure .p66
show errors procedure p66.
drop procedure p66;
exit
