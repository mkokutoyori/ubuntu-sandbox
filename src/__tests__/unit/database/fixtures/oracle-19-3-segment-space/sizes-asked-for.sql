set lines 150 pages 0 feedback off serverout on
create tablespace zts datafile '/opt/oracle/oradata/zts1.dbf' size 40m, '/opt/oracle/oradata/zts2.dbf' size 40m;
create tablespace ztu datafile '/opt/oracle/oradata/ztu1.dbf' size 40m uniform size 256k;
create user zerr identified by "Zerr#2026x" quota unlimited on users quota unlimited on zts quota unlimited on ztu;
declare
  procedure t(ts varchar2, what varchar2) is n number; b number;
  begin
    execute immediate 'create table zerr.zt (id number) segment creation immediate tablespace ' || ts;
    begin execute immediate 'alter table zerr.zt ' || what; exception when others then dbms_output.put_line(sqlerrm); end;
    select extents, blocks into n, b from dba_segments where owner = 'ZERR' and segment_name = 'ZT';
    dbms_output.put_line(ts || ' ' || what || ' => ' || n || ' ' || b);
    execute immediate 'drop table zerr.zt purge';
  end;
begin
  for s in (select column_value v from table(sys.odcinumberlist(1, 64, 65, 100, 127, 128, 129, 150, 191, 192, 200, 256, 300, 500, 512, 600, 700, 1000, 1024, 1500, 2048, 3000, 5000))) loop
    t('zts', 'allocate extent (size ' || s.v || 'k)');
  end loop;
  t('zts', 'allocate extent (datafile ''/opt/oracle/oradata/zts1.dbf'')');
  t('zts', 'allocate extent (datafile ''/opt/oracle/oradata/zts2.dbf'')');
  t('zts', 'allocate extent (size 128k datafile ''/opt/oracle/oradata/zts2.dbf'')');
  t('zts', 'allocate extent (datafile ''/opt/oracle/oradata/zts1.dbf'' size 128k)');
  t('ztu', 'allocate extent');
  for s in (select column_value v from table(sys.odcinumberlist(64, 256, 300, 500, 512, 1000, 1024))) loop
    t('ztu', 'allocate extent (size ' || s.v || 'k)');
  end loop;
end;
/
drop user zerr cascade;
drop tablespace zts including contents and datafiles;
drop tablespace ztu including contents and datafiles;
exit
