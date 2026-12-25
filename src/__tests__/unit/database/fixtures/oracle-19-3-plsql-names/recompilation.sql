set lines 200
create package zk is procedure p; k constant number := 7; end;
/
create package body zk is procedure p is begin insert into zlater values (1); end; end;
/
begin dbms_output.put_line(zk.k); end;
/
exec zk.p
exec zk.p
create procedure zcall is begin zk.p; end;
/
exec zcall
alter package zk compile body;
show errors
alter package zk compile;
show errors
create table zlater(a number);
select status from user_objects where object_name='ZK';
exec zk.p
select status from user_objects where object_name='ZK';
exec zcall
select count(*) from zlater;
drop table zlater purge;
select status from user_objects where object_name='ZK';
exec zk.p
create or replace package zk is procedure p; k number := zorg; end;
/
exec zk.p
exec zcall
alter package zk compile specification;
drop package zk;
drop procedure zcall;
