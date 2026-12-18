set feedback on
alter session set container = FREEPDB1;
create user u77w identified by u77w;
grant create session, select any dictionary to u77w;
connect u77w/u77w@localhost:1521/FREEPDB1
select count(*) from sys.obj$ where rownum <= 1;
select count(*) from sys.tab$ where rownum <= 1;
select count(*) from sys.col$ where rownum <= 1;
select count(*) from sys.ind$ where rownum <= 1;
select count(*) from sys.ts$ where rownum <= 1;
select count(*) from sys.aud$ where rownum <= 1;
connect / as sysdba
select count(*) from sys.user$ where rownum <= 1;
alter session set container = FREEPDB1;
show con_name
drop user u77w cascade;
exit
