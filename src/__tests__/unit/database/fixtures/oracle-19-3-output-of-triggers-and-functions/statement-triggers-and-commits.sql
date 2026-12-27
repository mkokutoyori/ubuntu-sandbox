set serveroutput on lines 120 feedback on
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.zt (id number constraint ztpk primary key, v varchar2(3), d date);
insert into zerr.zt values (1, 'a', sysdate);
insert into zerr.zt values (2, 'b', sysdate);
create trigger zerr.bs before insert or update or delete on zerr.zt begin dbms_output.put_line('bs' || case when inserting then ' i' when updating then ' u' else ' d' end); end;
/
create trigger zerr.sa after insert or update or delete on zerr.zt begin dbms_output.put_line('as' || case when inserting then ' i' when updating then ' u' else ' d' end); end;
/
create trigger zerr.br before insert or update or delete on zerr.zt for each row begin dbms_output.put_line('br ' || :new.id || ' ' || :old.id || :new.v); :new.v := substr(:new.v, 1, 2); end;
/
merge into zerr.zt using (select level + 1 id from dual connect by level < 3) s on (zt.id = s.id) when matched then update set v = 'x' when not matched then insert values (s.id, 'n', null);
merge into zerr.zt using (select 2 id from dual) s on (zt.id = s.id) when matched then update set v = 'x';
merge into zerr.zt using (select 9 id from dual) s on (zt.id = s.id) when not matched then insert values (9, 'n', null);
merge into zerr.zt using (select 9 id from dual) s on (zt.id = s.id) when matched then update set v = 'x' delete where v = 'x';
merge into zerr.zt using (select 99 id from dual) s on (zt.id = s.id) when matched then update set v = 'x';
insert into zerr.zt values (5, 'long', null);
insert into zerr.zt values (5, 'a', 'notadate');
insert into zerr.zt values ('q', 'a', null);
insert into zerr.zt values (null, 'a', null);
insert into zerr.zt select 5, 'long', null from dual;
update zerr.zt set v = 'long';
update zerr.zt set v = v || 'long';
update zerr.zt set d = 'notadate';
merge into zerr.zt using (select 1 id from dual) s on (zt.id = s.id) when matched then update set v = 'long';
insert into zerr.zt values (1, 'a', null);
rollback;
insert into zerr.zt values (20, 'a', null);
create procedure zerr.zp is begin null; end;
/
rollback;
select id from zerr.zt where id >= 20;
insert into zerr.zt values (21, 'a', null);
create or replace package zerr.zk is n number; end;
/
rollback;
insert into zerr.zt values (22, 'a', null);
create or replace type zerr.zy as object (n number);
/
rollback;
insert into zerr.zt values (23, 'a', null);
drop procedure zerr.zp;
rollback;
insert into zerr.zt values (24, 'a', null);
alter package zerr.zk compile;
rollback;
insert into zerr.zt values (25, 'a', null);
create or replace procedure zerr.zp is begin zork; end;
/
rollback;
insert into zerr.zt values (26, 'a', null);
create view zerr.zv as select zork from dual;
rollback;
insert into zerr.zt values (27, 'a', null);
create table zerr.zt (n number);
rollback;
insert into zerr.zt values (28, 'a', null);
create tabel zerr.zt (n number);
rollback;
insert into zerr.zt values (29, 'a', null);
drop package zerr.zk;
rollback;
insert into zerr.zt values (30, 'a', null);
drop package zerr.zk;
rollback;
insert into zerr.zt values (31, 'a', null);
drop trigger zerr.sa;
rollback;
insert into zerr.zt values (32, 'a', null);
alter trigger zerr.br disable;
rollback;
insert into zerr.zt values (33, 'a', null);
create trigger zerr.zz before insert on zerr.zork begin null; end;
/
rollback;
select id from zerr.zt where id >= 20;
drop user zerr cascade;
