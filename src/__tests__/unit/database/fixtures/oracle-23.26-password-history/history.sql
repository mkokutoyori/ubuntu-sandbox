set feedback on
alter session set container = FREEPDB1;
select count(*) from sys.user_history$;
create profile p77h limit password_reuse_max 3;
create profile p77t limit password_reuse_time 1;
create user u77h1 identified by "Abc_12345" ;
create user u77h2 identified by "Abc_12345" profile p77h;
create user u77h3 identified by "Abc_12345" profile p77t;
select u.name, count(h.user#) from sys.user$ u left join sys.user_history$ h on h.user# = u.user# where u.name like 'U77H%' group by u.name order by 1;
alter user u77h1 identified by "Abc_23456";
alter user u77h2 identified by "Abc_23456";
alter user u77h3 identified by "Abc_23456";
select u.name, count(h.user#) from sys.user$ u left join sys.user_history$ h on h.user# = u.user# where u.name like 'U77H%' group by u.name order by 1;
alter user u77h2 identified by "Abc_34567";
alter user u77h2 identified by "Abc_12345";
alter user u77h1 profile p77h;
alter user u77h1 identified by "Abc_34567";
select u.name, count(h.user#) from sys.user$ u left join sys.user_history$ h on h.user# = u.user# where u.name like 'U77H%' group by u.name order by 1;
drop user u77h1 cascade;
drop user u77h2 cascade;
drop user u77h3 cascade;
drop profile p77h;
drop profile p77t;
exit
