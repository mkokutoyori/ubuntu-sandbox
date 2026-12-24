rman target / <<'Q' > /tmp/a.txt
list archivelog all;
Q
N() { grep 'Name:' /tmp/a.txt | tail -$1 | head -1 | awk '{print $2}'; }; K() { grep -E '^[0-9]+ +1 ' /tmp/a.txt | tail -$1 | head -1 | awk "{print \$$2}"; }
cat > /tmp/b.rcv <<Q
delete noprompt archivelog $(K 3 1);
delete force noprompt archivelog '$(N 4)';
delete noprompt archivelog 99999;
delete noprompt archivelog '/nope.arc';
delete noprompt archivelog like '/nope%';
delete noprompt force archivelog $(K 2 1);
delete noprompt archivelog sequence $(K 1 3) device type disk;
delete noprompt archivelog $(K 3 1);
crosscheck foreign archivelog all;
delete noprompt foreign archivelog all;
list foreign archivelog all;
crosscheck backupset of database root;
crosscheck archivelog sequence $(K 5 3) incarnation 1;
crosscheck archivelog from sequence $(K 6 3) all;
crosscheck backupset;
crosscheck backupset of tablespace nope;
crosscheck backupset of datafile 99;
crosscheck backupset of archivelog all;
crosscheck backupset of foreign archivelog all;
crosscheck backup controlfile 1;
crosscheck backup controlfile 'x';
crosscheck backup controlfile tag 'x';
crosscheck preplugin backup;
crosscheck datafilecopy tag 'x';
crosscheck datafilecopy all noduplicates;
delete force noprompt backupset of spfile;
delete force noprompt obsolete;
delete force force noprompt copy;
delete noprompt backupset of datafile 99;
delete noprompt datafilecopy all noduplicates;
change archivelog like '/nope%' uncatalog;
change archivelog '/nope' delete;
change archivelog '$(N 5)' reset db_unique_name;
switch database 'x' to copy;
switch pluggable database 'x' to copy;
catalog device type disk backuppiece '/nope';
catalog clone datafilecopy '/nope';
upgrade catalog;
import catalog 'x';
Q
cat /tmp/b.rcv; echo =====; rman target / < /tmp/b.rcv
