set feedback on
alter session set container = FREEPDB1;
create user u77f identified by u77f;
grant create session to u77f;
grant select on sys.obj$ to u77f;
grant select on sys.user$ to u77f;
connect u77f/u77f@localhost:1521/FREEPDB1
select count(*) from sys.obj$ where rownum <= 1;
select count(*) from sys.user$ where rownum <= 1;
select count(*) from sys.tab$ where rownum <= 1;
connect / as sysdba
alter session set container = FREEPDB1;
revoke select on sys.obj$ from u77f;
connect u77f/u77f@localhost:1521/FREEPDB1
select count(*) from sys.obj$ where rownum <= 1;
select count(*) from sys.user$ where rownum <= 1;
connect / as sysdba
alter session set container = FREEPDB1;
drop user u77f cascade;
exit
