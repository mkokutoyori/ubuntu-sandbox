set serveroutput on lines 130
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.zt (id number constraint ztpk primary key, v varchar2(10), n number);
create table zerr.zc (id number constraint zcpk primary key, pid number constraint zcfk references zerr.zt (id) on delete cascade);
insert into zerr.zt values (1, 'a', 10);
insert into zerr.zt values (2, 'b', 20);
insert into zerr.zc values (1, 1);
commit;
create trigger zerr.tr before insert or update or delete on zerr.zt for each row declare c number; begin select count(*) into c from zerr.zt; dbms_output.put_line('count ' || c); end;
/
insert into zerr.zt values (3, 'c', 30);
insert into zerr.zt select 4, 'd', 40 from dual;
update zerr.zt set n = n + 1;
update zerr.zt set n = n + 1 where id = 99;
delete from zerr.zt where id = 3;
merge into zerr.zt using (select 5 id from dual) s on (zt.id = s.id) when not matched then insert values (5, 'e', 50);
begin update zerr.zt set n = 1; exception when others then dbms_output.put_line(sqlcode || ' ' || sqlerrm); end;
/
rollback;
create or replace trigger zerr.tr after insert or update or delete on zerr.zt for each row declare c number; begin select count(*) into c from zerr.zt; dbms_output.put_line('count ' || c); end;
/
insert into zerr.zt values (3, 'c', 30);
insert into zerr.zt select 4, 'd', 40 from dual;
insert all into zerr.zt values (6, 'c', 30) into zerr.zt values (7, 'c', 30) select 1 from dual;
rollback;
create or replace trigger zerr.tr after update on zerr.zt for each row begin update zerr.zt set v = 'z' where id = :new.id; end;
/
update zerr.zt set n = 1 where id = 1;
create or replace trigger zerr.tr after update on zerr.zt for each row begin insert into zerr.zt values (100, 'z', 1); end;
/
update zerr.zt set n = 1 where id = 1;
create or replace trigger zerr.tr after update on zerr.zt for each row declare pragma autonomous_transaction; c number; begin select sum(n) into c from zerr.zt; dbms_output.put_line('sum ' || c); commit; end;
/
update zerr.zt set n = n * 2;
rollback;
create or replace trigger zerr.tr after update on zerr.zt declare c number; begin select sum(n) into c from zerr.zt; dbms_output.put_line('sum ' || c); end;
/
update zerr.zt set n = n * 2;
rollback;
create or replace function zerr.zf return number is c number; begin select count(*) into c from zerr.zt; return c; end;
/
drop trigger zerr.tr;
update zerr.zt set n = zerr.zf;
insert into zerr.zt values (8, 'x', zerr.zf);
insert into zerr.zt select 9, 'x', zerr.zf from dual;
delete from zerr.zt where n = zerr.zf;
rollback;
create or replace trigger zerr.tr before update on zerr.zt for each row begin :new.n := zerr.zf; end;
/
update zerr.zt set v = 'q';
create or replace trigger zerr.tc before delete on zerr.zc for each row declare c number; begin select count(*) into c from zerr.zt; end;
/
drop trigger zerr.tr;
delete from zerr.zt where id = 1;
delete from zerr.zc;
rollback;
create or replace trigger zerr.tc before insert on zerr.zc for each row declare c number; begin select count(*) into c from zerr.zt; dbms_output.put_line('parents ' || c); end;
/
insert into zerr.zc values (2, 2);
insert into zerr.zc values (3, 77);
rollback;
drop user zerr cascade;
