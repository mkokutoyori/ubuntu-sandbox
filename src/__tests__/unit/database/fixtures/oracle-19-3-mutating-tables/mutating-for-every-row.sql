set serveroutput on lines 130
create user zerr identified by "Lab#2026x" quota unlimited on users;
create table zerr.zt (id number primary key, n number);
create trigger zerr.tr before insert on zerr.zt for each row declare c number; begin select count(*) into c from zerr.zt; dbms_output.put_line('count ' || c); end;
/
insert all into zerr.zt values (6, 30) into zerr.zt values (7, 30) select 1 from dual;
begin insert into zerr.zt values (1, 1); insert into zerr.zt values (2, 1); end;
/
declare type t is table of number; a t := t(11, 12); begin forall i in 1..2 insert into zerr.zt values (a(i), 1); end;
/
commit;
create or replace trigger zerr.tr after update on zerr.zt for each row declare pragma autonomous_transaction; begin update zerr.zt set n = 5 where id = :new.id; commit; end;
/
update zerr.zt set n = n * 2;
drop user zerr cascade;
begin dbms_output.put_line(sqlerrm(-4091)); dbms_output.put_line(sqlerrm(-60)); end;
/
