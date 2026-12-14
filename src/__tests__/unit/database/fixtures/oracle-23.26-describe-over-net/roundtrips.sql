set feedback off heading off
connect system/oracle@localhost:1521/FREEPDB1
create table t82 (n number(5), s varchar2(10) not null, d date);
select value from v$mystat natural join v$statname where name = 'SQL*Net roundtrips to/from client';
select value from v$mystat natural join v$statname where name = 'SQL*Net roundtrips to/from client';
desc t82
select value from v$mystat natural join v$statname where name = 'SQL*Net roundtrips to/from client';
desc nosuch_t82
select value from v$mystat natural join v$statname where name = 'SQL*Net roundtrips to/from client';
drop table t82 purge;
exit
