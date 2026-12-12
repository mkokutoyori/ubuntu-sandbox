set feedback off
   select 1 a
      from dual
.
save /tmp/i4m.sql replace
get /tmp/i4m.sql
list
input       where 1 = 1
list
append    and 2 = 2
list
1
append  , 2 b
list
/
save /tmp/i4s.sql replace
host cat -A /tmp/i4s.sql
exit
