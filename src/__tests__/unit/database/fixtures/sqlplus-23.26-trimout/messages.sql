set tab off
connect system/oracle@localhost:1521/FREEPDB1
whenever sqlerror
update dual set dummy = ;
c/dummy/dummy/
set trimout off
whenever sqlerror
c/dummy/dummy/
exit
