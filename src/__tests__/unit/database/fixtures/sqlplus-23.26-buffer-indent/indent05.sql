set feedback off
define v = 1
  select 1 a
    from dual
    where 1 = &v;
   begin
     null;
   end;
.
list
/
exit
