set feedback on
alter session set container = FREEPDB1;
create profile p79w limit password_reuse_max 3;
create user u79w identified by "Abc_11111" profile p79w;
alter user u79w identified by "Abc_22222";
alter user u79w identified by "Abc_33333";
alter user u79w identified by "Abc_11111";
alter user u79w identified by "Abc_22222";
select count(*) from sys.user_history$ h join sys.user$ u on u.user# = h.user# where u.name = 'U79W';
create user u79x identified by "Abc_11111";
alter user u79x identified by "Abc_11111";
alter user u79x identified by "Abc_22222";
alter user u79x identified by "Abc_11111";
drop user u79w cascade;
drop user u79x cascade;
drop profile p79w;
exit
