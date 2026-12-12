set tab off
set feedback off
create or replace procedure p66 as begin x := 1; end;
/
prompt ## name alone
show errors p66
prompt ## type alone
show errors procedure
prompt ## unknown type
show errors banana p66
prompt ## word after the name
show errors procedure p66 extra
prompt ## abbreviated types
show errors proc p66
show errors procedur p66
show errors func p66
show errors pack body p66
show errors package bod p66
prompt ## two-word types without a name
show errors type body
show errors package body
show errors java source
prompt ## half of a two-word type
show errors java p66
show errors analytic p66
prompt ## space after the dot
show errors procedure sys. p66
prompt ## any case, tabs, abbreviated ERRORS, terminator
show errors Procedure p66
SHOW ERRORS PROCEDURE P66
show errors	procedure	p66
show err procedure p66
show erro procedure p66
show errors procedure p66;
drop procedure p66;
exit
