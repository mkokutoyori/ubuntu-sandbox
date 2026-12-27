## La maison autour du coffre

Récapitulons. Le listener choisit ses appelants. Les conversations sont chiffrées. La base n'appelle plus n'importe qui. Les données sont masquées, cloisonnées, enfermées dans des fichiers illisibles.

Très beau coffre. Et si quelqu'un passait… par le mur ?

Une base Oracle, vue depuis Linux, ce n'est que cela : des fichiers dans un dossier, des programmes qui tournent, un port ouvert. Celui qui commande à Linux n'a pas besoin de connaître Oracle. Il ne force pas le coffre : il l'emporte sous le bras.

Dans ce chapitre, nous faisons le tour de la maison, une lampe à la main. Cinq portes à vérifier : les **fichiers**, le **groupe `dba`**, **sudo**, les **programmes** qui tournent pour rien, et le **réseau**. Puis nous fermerons cette partie avec un TP.

### Première porte : les fichiers

Voici les fichiers de la base, tels que Linux les voit :

```console
oracle@srv-ora:~$ ls -l /u01/app/oracle/oradata/ORCL
total 1997276
-rw-r----- 1 oracle oinstall  15941632 Dec 28 08:05 control01.ctl
-rw-r----- 1 oracle oinstall  15941632 Dec 28 08:05 control02.ctl
-rw-r----- 1 oracle oinstall  20979712 Dec 28 08:05 hotel01.dbf
-rw-r----- 1 oracle oinstall  52429312 Dec 28 08:05 redo01.log
-rw-r----- 1 oracle oinstall  52429312 Dec 28 08:05 redo02.log
-rw-r----- 1 oracle oinstall  52429312 Dec 28 08:05 redo03.log
-rw-r----- 1 oracle oinstall 576724992 Dec 28 08:05 sysaux01.dbf
-rw-r----- 1 oracle oinstall 838868992 Dec 28 08:05 system01.dbf
-rw-r----- 1 oracle oinstall 104865792 Dec 28 08:05 temp01.dbf
-rw-r----- 1 oracle oinstall 209723392 Dec 28 08:05 undotbs01.dbf
-rw-r----- 1 oracle oinstall 104865792 Dec 28 08:05 users01.dbf
```

Vous connaissez ces lettres depuis vos débuts sous Linux ; relisons-les quand même. `-rw-r-----` se découpe en trois : le propriétaire (`oracle`) lit et écrit, le groupe (`oinstall`) lit, et **les autres n'ont rien**. C'est Oracle lui-même qui crée ses fichiers ainsi.

Paul fait un stage au service informatique. Il a un compte sur le serveur depuis le chapitre 28, et aucun droit particulier. Peut-il emporter un fichier ?

```console
root@srv-ora:~# su - paul -c "cp /u01/app/oracle/oradata/ORCL/hotel01.dbf ."
cp: cannot open '/u01/app/oracle/oradata/ORCL/hotel01.dbf' for reading: Permission denied
```

Non. Tout va bien. Jusqu'à mardi.

### « Ça marche, maintenant »

Mardi, Bruno installe un script de surveillance qui mesure la taille des fichiers de la base. Le script affiche `Permission denied`. Bruno tape alors la commande la plus célèbre, et la plus regrettée, du monde Linux :

```console
oracle@srv-ora:~$ chmod -R 755 /u01/app/oracle/oradata /u01/app/oracle/admin
oracle@srv-ora:~$ ls -l /u01/app/oracle/oradata/ORCL | grep hotel
-rwxr-xr-x 1 oracle oinstall  20979712 Dec 28 08:05 hotel01.dbf
```

`-R` pour « tous les sous-dossiers », `755` pour « tout le monde peut lire ». Le script fonctionne. La base aussi : aucune erreur, aucun message, aucun utilisateur mécontent. Bruno passe à autre chose.

Paul, qui est curieux, refait son essai :

```console
root@srv-ora:~# su - paul -c "cp /u01/app/oracle/oradata/ORCL/hotel01.dbf /u01/app/oracle/admin/ORCL/wallet/cwallet.sso . && ls -l"
total 20496
-rwxr-xr-x 1 paul paul     5480 Dec 28 08:05 cwallet.sso
-rwxr-xr-x 1 paul paul 20979712 Dec 28 08:05 hotel01.dbf
```

Cette fois, il a tout. Et regardez bien ce qu'il a pris : `hotel01.dbf`, le fichier des données de l'hôtel, **et** `cwallet.sso`, le portefeuille qui l'ouvre.

::: question
**Mais le fichier est chiffré ! Nous l'avons fait au chapitre 34.**

Il l'est toujours. Seul, il ne vaut rien. Mais souvenez-vous de ce qu'est `cwallet.sso` : la version du coffre à *ouverture automatique*, celle qui permet à la base de démarrer sans personne pour taper le mot de passe. Elle s'ouvre toute seule pour la base… et pour quiconque la recopie. Le chiffrement protège un fichier volé **sans sa clé**. Laisser les deux lisibles, c'est poser la clé sur la serrure.
:::

::: warning
Bruno a eu de la chance dans son malheur : il n'a pas touché à `$ORACLE_HOME`, le dossier des programmes. Certains y portent des droits très particuliers, et un `chmod -R` les efface. La base refuse alors les connexions avec des messages incompréhensibles, et la réparation passe souvent par une réinstallation. Règle simple : **jamais de `chmod -R` dans un dossier d'Oracle.**
:::

### Retrouver ce qui dépasse

Comment s'en rendre compte, quand rien ne tombe en panne ? En cherchant. La commande `find` sait filtrer par droits : `-perm /o=r` veut dire « lisible par les autres ».

```console
root@srv-ora:~# find /u01/app/oracle -type f -perm /o=r \( -name '*.dbf' -o -name '*.ctl' -o -name 'redo*.log' -o -name 'orapw*' -o -name '*.sso' -o -name '*.p12' \)
/u01/app/oracle/oradata/ORCL/system01.dbf
/u01/app/oracle/oradata/ORCL/sysaux01.dbf
/u01/app/oracle/oradata/ORCL/undotbs01.dbf
/u01/app/oracle/oradata/ORCL/users01.dbf
/u01/app/oracle/oradata/ORCL/temp01.dbf
/u01/app/oracle/oradata/ORCL/redo01.log
/u01/app/oracle/oradata/ORCL/redo02.log
/u01/app/oracle/oradata/ORCL/redo03.log
/u01/app/oracle/oradata/ORCL/control01.ctl
/u01/app/oracle/oradata/ORCL/control02.ctl
/u01/app/oracle/oradata/ORCL/hotel01.dbf
/u01/app/oracle/admin/ORCL/wallet/ewallet.p12
/u01/app/oracle/admin/ORCL/wallet/cwallet.sso
/u01/app/oracle/admin/ORCL/wallet/ewallet_2026122808051300_avant_2027.p12
```

Tous ces noms ont une raison d'être secrets : les données (`.dbf`), les journaux (`.log`, qui contiennent toutes les modifications), les fichiers de contrôle (`.ctl`), et les coffres. Remettons les droits d'origine :

```console
root@srv-ora:~# cd /u01/app/oracle
root@srv-ora:/u01/app/oracle# find oradata admin -type d -exec chmod 750 {} +
root@srv-ora:/u01/app/oracle# find oradata admin -type f -exec chmod 640 {} +
root@srv-ora:/u01/app/oracle# chmod 700 admin/ORCL/wallet
root@srv-ora:/u01/app/oracle# chmod 600 admin/ORCL/wallet/*
root@srv-ora:/u01/app/oracle# shred -u /home/paul/hotel01.dbf /home/paul/cwallet.sso
root@srv-ora:/u01/app/oracle# cd
root@srv-ora:~# find /u01/app/oracle -type f -perm /o=r \( -name '*.dbf' -o -name '*.ctl' -o -name 'redo*.log' -o -name 'orapw*' -o -name '*.sso' -o -name '*.p12' \) | wc -l
0
```

- `640` pour les fichiers de la base : lecture et écriture pour `oracle`, lecture pour son groupe, rien pour les autres ;
- `700` et `600` pour le dossier du coffre et son contenu : `oracle`, et personne d'autre ;
- `shred` efface les copies de Paul, en les écrasant d'abord.

La dernière recherche ne trouve plus rien. Bien.

::: question
**Et si Paul a déjà envoyé les fichiers ailleurs ?**

Alors il faut le traiter comme un vol, pas comme une maladresse. Une clé qui a été copiée est une clé perdue : on change la clé principale et le mot de passe du coffre (chapitre 34), on change les mots de passe contenus dans la base, et l'on prévient la direction. Réparer les droits évite le prochain vol, pas celui d'hier.
:::

### Deuxième porte : le groupe `dba`

Au chapitre 28, nous avons vu une phrase inquiétante : *quiconque appartient au groupe `dba` possède la base entière*. Paul aimerait voir si la base est démarrée. Bruno veut bien faire :

```console
root@srv-ora:~# getent group dba
dba:x:54322:oracle
root@srv-ora:~# usermod -aG dba paul
root@srv-ora:~# getent group dba
dba:x:54322:oracle,paul
```

Regardez ce que Paul vient de recevoir, sans qu'on lui demande le moindre mot de passe :

```console
root@srv-ora:~# su - paul -c "sqlplus -L -s / as sysdba <<< 'SHOW USER'"
USER is "SYS"
```

`SYS`. Les cartes complètes. Les vues par métier, la VPD, le masquage : `SYS` passe à travers tout. Le listener n'a même pas été dérangé, puisque Paul est déjà dans la maison. Bruno n'a pas donné un « petit droit de regard », il a donné **la base**.

Il n'y a pas de demi-mesure dans ce groupe. On n'y met que le compte `oracle` et, si l'organisation l'exige, les administrateurs nommés. Retirons Paul :

```console
root@srv-ora:~# gpasswd -d paul dba
Removing user paul from group dba
root@srv-ora:~# su - paul -c "sqlplus -L -s / as sysdba <<< 'SHOW USER'"
ERROR:
ORA-01017: invalid username/password; logon denied

SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus
```

`ORA-01017` : pour la base, il redevient un inconnu.

::: info
**Attention aux sessions ouvertes.** Linux lit la liste des groupes au moment où l'on se connecte. Si Paul avait déjà un terminal ouvert, il y garderait son badge jusqu'à ce qu'il le ferme. Quand on retire un droit pour de bon, on ferme aussi les sessions.
:::

### Troisième porte : sudo

Paul a pourtant une vraie demande : savoir si le téléphone fonctionne. `sudo` permet d'exécuter **une** commande sous l'identité de quelqu'un d'autre. C'est le bon outil, à condition d'être précis.

Écrivons d'abord un tout petit programme, qui fait une seule chose. Il appartient à `root`, et Paul ne peut pas le modifier. Puis la règle :

```console
root@srv-ora:~# cat > /usr/local/bin/etat-listener <<'EOF'
#!/bin/bash
export ORACLE_HOME=/u01/app/oracle/product/19c/dbhome_1
exec $ORACLE_HOME/bin/lsnrctl status
EOF
root@srv-ora:~# chmod 755 /usr/local/bin/etat-listener
root@srv-ora:~# echo 'paul ALL=(oracle) NOPASSWD: /usr/local/bin/etat-listener' > /etc/sudoers.d/paul
root@srv-ora:~# chmod 440 /etc/sudoers.d/paul
root@srv-ora:~# visudo -c
/etc/sudoers: parsed OK
/etc/sudoers.d/README: parsed OK
/etc/sudoers.d/paul: parsed OK
```

La ligne se lit ainsi : « `paul`, sur toutes les machines (`ALL`), peut devenir `oracle`, sans mot de passe (`NOPASSWD`), pour lancer `/usr/local/bin/etat-listener` ». Et **rien d'autre**. `visudo -c` relit tous les fichiers et signale les fautes ; ne sautez jamais cette étape, car un fichier `sudoers` mal écrit peut priver tout le monde de `sudo`.

```console
root@srv-ora:~# su - paul -c "sudo -u oracle /usr/local/bin/etat-listener | tail -n 5"
  Instance "ORCL", status UNKNOWN, has 1 handler(s) for this service...
  Instance "ORCL", status READY, has 1 handler(s) for this service...
Service "ORCLPDB1" has 1 instance(s).
  Instance "ORCL", status READY, has 1 handler(s) for this service...
The command completed successfully
root@srv-ora:~# su - paul -c "sudo -n -u oracle /u01/app/oracle/product/19c/dbhome_1/bin/lsnrctl stop"
sudo: a password is required
```

Il voit l'état du listener. Et quand il essaie de l'arrêter, `sudo` exige un mot de passe et refuse. (`-n` veut dire « ne me pose pas de question, réponds tout de suite ».)

::: error
**Les règles sudo qui donnent tout sans le dire :**

- `paul ALL=(oracle) NOPASSWD: ALL` : Paul devient `oracle`, donc `SYS` ;
- `… NOPASSWD: /…/bin/sqlplus` : pareil, puisque `sqlplus / as sysdba` n'a besoin de rien d'autre. Et la commande `HOST` de SQL*Plus ouvre un shell ;
- `… NOPASSWD: /home/paul/script.sh` : Paul peut réécrire le script, donc lui faire dire ce qu'il veut.

Beaucoup de programmes savent en lancer d'autres : `vi`, `less`, `find`… Une bonne règle désigne un programme **fermé**, que son bénéficiaire ne peut pas modifier.
:::

### Quatrième porte : ce qui tourne pour rien

Chaque programme qui écoute sur le réseau est une porte de plus, avec ses propres failles. Lesquels sont ouverts sur `srv-ora` ?

```console
root@srv-ora:~# ss -tulnp
Netid   State    Recv-Q   Send-Q     Local Address:Port     Peer Address:Port   Process
udp     UNCONN   0        0          127.0.0.53%lo:53            0.0.0.0:*       users:(("systemd-resolve",pid=57,fd=3))
udp     UNCONN   0        0              127.0.0.1:323           0.0.0.0:*       users:(("chronyd",pid=60,fd=3))
udp     UNCONN   0        0                0.0.0.0:1812          0.0.0.0:*       users:(("freeradius",pid=63,fd=3))
udp     UNCONN   0        0                0.0.0.0:1813          0.0.0.0:*       users:(("freeradius",pid=63,fd=4))
tcp     LISTEN   0        4096       127.0.0.53%lo:53            0.0.0.0:*       users:(("systemd-resolve",pid=57,fd=4))
tcp     LISTEN   0        128              0.0.0.0:22            0.0.0.0:*       users:(("sshd",pid=68,fd=3))
tcp     LISTEN   0        4096             0.0.0.0:1521          0.0.0.0:*       users:(("tnslsnr",pid=71,fd=3))
tcp     LISTEN   0        128                 [::]:22               [::]:*       users:(("sshd",pid=68,fd=4))
tcp     LISTEN   0        4096                [::]:1521             [::]:*       users:(("tnslsnr",pid=71,fd=4))
```

Lisons les colonnes utiles : l'adresse et le port d'écoute, puis le programme. Quand l'adresse commence par `127.`, seul le serveur lui-même peut l'atteindre. Avec `0.0.0.0` (ou `[::]`, son équivalent en IPv6), tout le réseau le peut.

Deux programmes se mettent donc hors de cause tout seuls : `systemd-resolve`, qui traduit les noms, et `chronyd`, qui tient l'heure (des journaux sans heure juste ne valent rien). Ils n'écoutent que le serveur lui-même. Restent les autres :

| Port | Programme | Verdict |
|---|---|---|
| 1521 | `tnslsnr` | le listener : c'est notre métier |
| 22 | `sshd` | l'administration à distance : utile, à réserver au bureau |
| 1812, 1813 | `freeradius` | … pardon ? |

FreeRADIUS sert à authentifier les gens sur un réseau wifi. Que fait-il sur le serveur de base de données ? Personne ne le sait. Quelqu'un l'a sans doute essayé un jour, puis oublié. On demande autour de soi, on attend la réponse, et l'on ferme :

```console
root@srv-ora:~# systemctl disable --now freeradius
Synchronizing state of freeradius.service with SysV service script with /lib/systemd/systemd-sysv-install.
Executing: /lib/systemd/systemd-sysv-install disable freeradius
Removed /etc/systemd/system/multi-user.target.wants/freeradius.service.
root@srv-ora:~# systemctl is-active freeradius
inactive
root@srv-ora:~# systemctl is-enabled freeradius
disabled
root@srv-ora:~# ss -tulnp | grep -c radius
0
```

`disable` l'empêche de repartir au prochain démarrage, `--now` l'arrête tout de suite. Il faut les deux : l'arrêter seulement, c'est le retrouver après la prochaine coupure de courant.

### Cinquième porte : le réseau

Depuis le chapitre 37, le visiteur se fait raccrocher au nez : `TNS-12547`. Mais le listener *décroche*, et le port se voit depuis toute la maison. Plaçons un gardien devant lui.

Le pare-feu de Linux examine chaque message qui arrive, **avant** qu'un programme le reçoive. `ufw` est la façon la plus simple de lui parler. Par défaut, il est éteint. Écrivons nos règles d'abord, et allumons-le ensuite :

```console
root@srv-ora:~# ufw status
Status: inactive
root@srv-ora:~# ufw allow from 192.168.60.100 to any port 22 proto tcp
Rules updated
root@srv-ora:~# for ip in 192.168.60.20 192.168.60.100 192.168.60.30; do
  ufw allow from $ip to any port 1521 proto tcp
done
Rules updated
Rules updated
Rules updated
root@srv-ora:~# ufw default deny incoming
Default incoming policy changed to 'deny'
(be sure to update your rules accordingly)
```

- trois machines ont le droit d'appeler le port 1521 : l'application, le bureau de l'administrateur et le coffre des sauvegardes. Les mêmes que sur la liste du listener ;
- le port 22 n'est ouvert qu'à `PC-ADMIN` ;
- `default deny incoming` : tout le reste est refusé. C'est la règle la plus importante. On n'énumère pas ce qui est interdit, on énumère ce qui est **permis**. Notez le mot `incoming` : les appels *sortants* du serveur, eux, ne changent pas.

::: warning
**L'ordre compte.** Si vous administrez le serveur à distance et que vous allumez le pare-feu *avant* d'avoir autorisé le port 22, vous venez de scier la branche. Votre session se fige, et il faut marcher jusqu'à la salle des machines. Tous les administrateurs l'ont fait une fois.
:::

Allumons :

```console
root@srv-ora:~# ufw --force enable
Firewall is active and enabled on system startup
root@srv-ora:~# ufw status
Status: active

To                         Action      From
--                         ------      ----
22/tcp                     ALLOW       192.168.60.100
1521/tcp                   ALLOW       192.168.60.20
1521/tcp                   ALLOW       192.168.60.100
1521/tcp                   ALLOW       192.168.60.30
```

(`--force` évite seulement la question de confirmation.) Que voit le visiteur, à présent ?

```console
user@pc-visiteur:~$ nmap -Pn -p 1521 192.168.60.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-28 08:05 UTC
Nmap scan report for 192.168.60.10
Host is up.
PORT     STATE    SERVICE
1521/tcp filtered oracle-tns

Nmap done: 1 IP address (1 host up) scanned in 2.00 seconds
```

`filtered`. Hier, `nmap` disait `open`. Il ne sait même plus s'il y a quelque chose derrière. L'option `-Pn` lui demande de ne pas vérifier d'abord que la machine est allumée : sans elle, il conclurait qu'il n'y a personne. Et avec l'outil d'Oracle ?

```console
user@pc-visiteur:~$ tnsping 192.168.60.10/ORCL
TNS Ping Utility for Linux: Version 19.0.0.0.0 - Production on 28-DEC-2026 08:05:25

Used parameter files:
/u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora

Used EZCONNECT adapter to resolve the alias
Attempting to contact (DESCRIPTION=(CONNECT_DATA=(SERVICE_NAME=ORCL))(ADDRESS=(PROTOCOL=tcp)(HOST=192.168.60.10)(PORT=1521)))
TNS-12535: TNS:operation timed out
```

(Sur un vrai réseau, armez-vous de patience : la réponse n'arrive qu'au bout d'une minute.) Le message a changé, et cette différence vous servira un jour de panne :

| Le client lit | Ce qui se passe |
|---|---|
| `TNS-12541: no listener` | la machine répond « personne à ce numéro » : listener arrêté, ou mauvais port |
| `TNS-12547: lost contact` | on a décroché, puis raccroché : liste des invités du listener |
| `TNS-12535: operation timed out` (`ORA-12170` dans SQL*Plus) | silence total : un pare-feu avale les messages |

Le visiteur est dehors. Vérifions les bons clients, parce qu'un pare-feu qui bloque tout le monde est très facile à écrire :

```console
root@srv-appli:~# /opt/reservations/arrivees.sh
NOM                  CHAMBRE_ID ARRIVEE        NUITS
-------------------- ---------- --------- ----------
Marc Lefort                 101 28-DEC-26          1
Sofia Rossi                 201 28-DEC-26          4
Jean Petit                  102 29-DEC-26          2
Anne Dupin                  301 13-FEB-27          7
Paul Roche                  104 05-MAR-27          2
```

```console
user@pc-admin:~$ sqlplus -L -s system/Refuge-Altitude-2450@srv-ora/ORCL <<< 'SHOW USER'
USER is "SYSTEM"
```

Et le gardien tient un carnet :

```console
root@srv-ora:~# tail -n 1 /var/log/ufw.log
Dec 28 08:05:25 srv-ora kernel: [    5.000013] [UFW BLOCK] IN=eth0 OUT= MAC=02:00:00:00:00:19:02:00:00:00:00:25:08:00 SRC=192.168.60.66 DST=192.168.60.10 LEN=60 TOS=0x00 PREC=0x00 TTL=64 ID=46838 DF PROTO=TCP SPT=46674 DPT=1521 WINDOW=65535 RES=0x00 SYN URGP=0
```

L'adresse du curieux (`SRC`), la nôtre (`DST`), et le port qu'il voulait (`DPT`). Gardez ce journal en tête : la partie 7 parle justement de ce que l'on fait des traces.

::: question
**Le pare-feu et la liste du listener disent la même chose. À quoi bon garder les deux ?**

À survivre à une erreur. Un jour, quelqu'un éteindra le pare-feu « pour un test ». Un jour, une faute de frappe rendra la liste du listener muette. Les deux le même jour, c'est beaucoup plus rare. Cela s'appelle la **défense en profondeur**, et le TP qui suit va vous le montrer en vrai.
:::

### TP : l'expert de l'assurance

La lettre est arrivée ce matin. L'assurance de l'hôtel envoie un expert vendredi. Il ne lira pas vos explications : il branchera son ordinateur, il regardera les fichiers, et il conclura.

Vous êtes tranquille, tout vient d'être fait. Seulement voilà : vous avez pris trois jours de congé, et Bruno a « dépanné ». Pour vivre cette aventure, collez ceci sur `srv-ora`, en `root`. (Et promettez de ne pas trop lire !)

```console
root@srv-ora:~# ufw allow 1521/tcp
Rule added
Rule added (v6)
root@srv-ora:~# sed -i 's/ENCRYPTION_SERVER = REQUIRED/ENCRYPTION_SERVER = REQUESTED/' /u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora
root@srv-ora:~# usermod -aG dba bob
root@srv-ora:~# chmod 644 /u01/app/oracle/product/19c/dbhome_1/dbs/orapwORCL
root@srv-ora:~# su - oracle -c "sqlplus -s / as sysdba" <<'FIN'
BEGIN
  DBMS_NETWORK_ACL_ADMIN.APPEND_HOST_ACE(
    host => '*',
    ace  => xs$ace_type(privilege_list => xs$name_list('http'),
                        principal_name => 'PUBLIC',
                        principal_type => xs_acl.ptype_db));
END;
/
FIN
PL/SQL procedure successfully completed.
```

Rien n'est en panne. L'hôtel travaille. **Cinq** protections de cette partie ont pourtant sauté.

Votre mission :

1. Mettez-vous à la place de l'expert : que voit-on depuis l'ordinateur du visiteur ? Corrigez.
2. Les échanges sont-ils toujours chiffrés *obligatoirement* ?
3. La base peut-elle de nouveau appeler n'importe qui ?
4. Qui peut devenir `SYS` sans mot de passe ?
5. Reste-t-il un fichier secret lisible par tous ?
6. Prouvez que l'application et l'administrateur travaillent encore, et que le visiteur est dehors.

Prenez votre temps. Notez chaque commande : un contrôle que l'on sait refaire vaut mieux qu'un contrôle que l'on a réussi une fois.

#### Correction

**1. Depuis le hall.** On commence par le dehors, comme l'expert :

```console
user@pc-visiteur:~$ nmap -Pn -p 1521 192.168.60.10 | grep tcp
1521/tcp open  oracle-tns
user@pc-visiteur:~$ tnsping 192.168.60.10/ORCL | tail -n 1
TNS-12547: TNS:lost contact
```

`open` ! Le pare-feu laisse passer tout le monde. Mais regardez la deuxième réponse : `TNS-12547`. Le listener, lui, raccroche toujours. Voilà la défense en profondeur : une barrière est tombée, l'autre a tenu, et personne n'est entré. Cherchons la règle en trop :

```console
root@srv-ora:~# ufw status | grep 1521
1521/tcp                   ALLOW       192.168.60.20
1521/tcp                   ALLOW       192.168.60.100
1521/tcp                   ALLOW       192.168.60.30
1521/tcp                   ALLOW       Anywhere
1521/tcp (v6)              ALLOW       Anywhere (v6)
root@srv-ora:~# ufw delete allow 1521/tcp
Rule deleted
Rule deleted (v6)
root@srv-ora:~# ufw status | grep -c Anywhere
0
```

`1521/tcp ALLOW Anywhere` : « de n'importe où ». La règle est retirée, la liste précise demeure.

**2. Le chiffrement.** Un piège ! Si vous avez vérifié une connexion, vous l'avez trouvée chiffrée. Il fallait lire la règle, pas seulement l'effet du jour :

```console
oracle@srv-ora:~$ cd $ORACLE_HOME/network/admin
oracle@srv-ora:/u01/app/oracle/product/19c/dbhome_1/network/admin$ grep ENCRYPTION_SERVER sqlnet.ora
SQLNET.ENCRYPTION_SERVER = REQUESTED
oracle@srv-ora:/u01/app/oracle/product/19c/dbhome_1/network/admin$ sed -i 's/ENCRYPTION_SERVER = REQUESTED/ENCRYPTION_SERVER = REQUIRED/' sqlnet.ora
oracle@srv-ora:/u01/app/oracle/product/19c/dbhome_1/network/admin$ grep ENCRYPTION_SERVER sqlnet.ora
SQLNET.ENCRYPTION_SERVER = REQUIRED
```

`REQUESTED` : « j'aimerais bien ». Un seul client qui refuse, et ses données voyageraient en clair, sans une erreur. `REQUIRED` est revenu.

**3. Les appels vers le dehors.** La requête de surveillance du chapitre 39 répond en une seconde :

```sqlplus
SQL> SET LINESIZE 100
SQL> COLUMN host FORMAT a14
SQL> COLUMN privilege FORMAT a10
SQL> COLUMN principal FORMAT a18
SQL> SELECT host, privilege, principal FROM dba_host_aces
  2  WHERE principal IN ('PUBLIC', 'HOTEL');

HOST           PRIVILEGE  PRINCIPAL
-------------- ---------- ------------------
*              HTTP       PUBLIC
srv-appli      HTTP       HOTEL

SQL> BEGIN
  2    DBMS_NETWORK_ACL_ADMIN.REMOVE_HOST_ACE(
  3      host => '*',
  4      ace  => xs$ace_type(privilege_list => xs$name_list('http'),
  5                          principal_name => 'PUBLIC',
  6                          principal_type => xs_acl.ptype_db),
  7      remove_empty_acl => TRUE);
  8  END;
  9  /

PL/SQL procedure successfully completed.

SQL> SET LINESIZE 100
SQL> COLUMN host FORMAT a14
SQL> COLUMN privilege FORMAT a10
SQL> COLUMN principal FORMAT a18
SQL> SELECT host, privilege, principal FROM dba_host_aces
  2  WHERE principal IN ('PUBLIC', 'HOTEL');

HOST           PRIVILEGE  PRINCIPAL
-------------- ---------- ------------------
srv-appli      HTTP       HOTEL
```

La ligne `PUBLIC` sur `*` a rendu le téléphone à tout le monde. Il ne reste que la météo.

**4. Les `SYS` sans mot de passe.** Une seule question à poser à Linux :

```console
root@srv-ora:~# getent group dba
dba:x:54322:oracle,bob
root@srv-ora:~# gpasswd -d bob dba
Removing user bob from group dba
root@srv-ora:~# getent group dba
dba:x:54322:oracle
```

`bob` est un simple compte du serveur. Il n'avait rien à faire là. Et vous n'auriez rien vu en cherchant dans la base : `DBA_USERS` ne connaît pas le groupe `dba`.

**5. Les fichiers.** La même recherche que tout à l'heure, sur tout le dossier d'Oracle :

```console
root@srv-ora:~# find /u01/app/oracle -type f -perm /o=r \( -name '*.dbf' -o -name '*.ctl' -o -name 'redo*.log' -o -name 'orapw*' -o -name '*.sso' -o -name '*.p12' \)
/u01/app/oracle/product/19c/dbhome_1/dbs/orapwORCL
root@srv-ora:~# chmod 640 /u01/app/oracle/product/19c/dbhome_1/dbs/orapwORCL
root@srv-ora:~# find /u01/app/oracle -type f -perm /o=r \( -name '*.dbf' -o -name '*.ctl' -o -name 'redo*.log' -o -name 'orapw*' -o -name '*.sso' -o -name '*.p12' \) | wc -l
0
```

`orapwORCL`, le fichier de mots de passe du chapitre 28. Il contient l'empreinte de celui de `SYS` : un voleur peut l'emporter, et essayer des millions de mots de passe chez lui, tranquillement, sans jamais bloquer le compte.

**6. La preuve.** D'abord ceux qui doivent travailler :

```console
root@srv-appli:~# /opt/reservations/arrivees.sh
NOM                  CHAMBRE_ID ARRIVEE        NUITS
-------------------- ---------- --------- ----------
Marc Lefort                 101 28-DEC-26          1
Sofia Rossi                 201 28-DEC-26          4
Jean Petit                  102 29-DEC-26          2
Anne Dupin                  301 13-FEB-27          7
Paul Roche                  104 05-MAR-27          2
```

```console
user@pc-admin:~$ sqlplus -L -s system/Refuge-Altitude-2450@srv-ora/ORCL <<< 'SHOW USER'
USER is "SYSTEM"
```

Puis celui qui ne doit pas entrer :

```console
user@pc-visiteur:~$ nmap -Pn -p 22,1521 192.168.60.10 | grep tcp
22/tcp   filtered ssh
1521/tcp filtered oracle-tns
user@pc-visiteur:~$ tnsping 192.168.60.10/ORCL | tail -n 1
TNS-12535: TNS:operation timed out
```

Vendredi, l'expert a branché son ordinateur dans le hall. Il a attendu une minute, puis il l'a rangé. « C'est la première fois cette année », a-t-il dit à Mme Sapin.

Il a seulement ajouté une question, en remettant son manteau : *« Et si quelqu'un entrait quand même, vous le sauriez ? »* C'est tout le sujet de la partie 7.

### En résumé

- La base est faite de fichiers Linux : celui qui les lit n'a pas besoin d'Oracle ;
- `640` pour les fichiers de la base, `700` et `600` pour le coffre ; jamais de `chmod -R` chez Oracle ;
- un fichier chiffré volé **avec** son `cwallet.sso` est un fichier lisible ;
- le groupe `dba` donne toute la base, sans mot de passe : on y met `oracle`, et presque personne d'autre ;
- une règle `sudo` désigne un programme précis, que son bénéficiaire ne peut ni modifier ni détourner ;
- ce qui ne sert pas s'arrête **et** se désactive : `systemctl disable --now` ;
- le pare-feu refuse tout, sauf une liste courte ; on autorise le port 22 avant de l'allumer ;
- deux barrières qui disent la même chose ne font pas double emploi : elles tombent rarement ensemble.

| Vous cherchez… | Regardez… |
|---|---|
| les fichiers trop ouverts | `find … -perm /o=r` |
| qui peut devenir `SYS` | `getent group dba` |
| ce que quelqu'un peut faire avec sudo | `sudo -l`, `/etc/sudoers.d` |
| les programmes qui écoutent | `ss -tulnp` |
| ce qui démarre tout seul | `systemctl list-unit-files --state=enabled` |
| les règles du pare-feu | `ufw status` |
| les visiteurs refoulés | `/var/log/ufw.log` |
