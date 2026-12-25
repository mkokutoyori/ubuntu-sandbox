set lines 150 pages 0 tab off feedback off serveroutput on
declare
procedure t(i varchar2) is s varchar2(900); begin dbms_scheduler.create_job(job_name=>'ZT2',job_type=>'PLSQL_BLOCK',job_action=>'null;',repeat_interval=>i); dbms_scheduler.drop_job('ZT2'); dbms_output.put_line('ok '||i);
exception when others then s := dbms_utility.format_error_stack; dbms_output.put_line(i||' => '||regexp_replace(substr(s,instr(s,'ICAL')),'[[:space:]]+',' ')); end;
begin t('zorg'); t('zorg+'); t('zorg+1'); t('zorg-1'); t('zorg(1)'); t('sysdate +'); t('sysdate+zorg'); t('sysdate+1)'); t('sysdate2+1'); t('systimestamp+zorg'); t('zorg+a'); t('zorg.x+1'); t('zorg+1D'); t('sysdate+''a'''); t('1+1'); end;
/
