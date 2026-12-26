set lines 200
begin dbms_random.value; end;
/
begin dbms_random.value(1,2); end;
/
begin dbms_random.value(1); end;
/
begin dbms_random.value(1,2,3); end;
/
begin dbms_crypto.hash(1); end;
/
begin dbms_crypto.hash(hextoraw('00'),4); end;
/
begin dbms_crypto.hash(1,2,3); end;
/
begin dbms_lob.getlength(1); end;
/
begin dbms_lob.getlength('a'); end;
/
begin dbms_lob.substr('a'); end;
/
begin dbms_lob.instr('a',1); end;
/
begin dbms_metadata.get_ddl('a','b'); end;
/
begin utl_raw.length('AA'); end;
/
begin dbms_utility.get_time; dbms_utility.get_time(1); end;
/
