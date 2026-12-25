## Des murs qui ont des oreilles

À la fin du chapitre 36, nous avons fouillé tout le serveur. Le numéro de carte de Mme Dupin n'apparaissait plus nulle part : ni dans les fichiers, ni dans les exports, ni dans `/tmp`. Et la base ne le montre plus qu'à une seule personne, la directrice.

Il lui arrive de le consulter, bien sûr. Depuis un poste du bureau, `PC-ADMIN`. Le numéro quitte donc la cave, passe dans un câble, traverse un switch, puis un autre câble, et s'affiche. Et pendant ce voyage… à quoi ressemble-t-il ?

### Écouter aux portes

Pour le savoir, il existe un outil sur tous les Linux : `tcpdump`. Il recopie dans un fichier **tout ce qui passe par la carte réseau**. C'est l'oreille collée au mur.

Devenons `root` sur `srv-ora`, et écoutons le port 1521 :

```console
root@srv-ora:~# tcpdump -i eth0 -w /tmp/couloir.pcap port 1521 &
[1] 101
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

- `-i eth0` : la carte réseau à écouter ;
- `-w /tmp/couloir.pcap` : le fichier où écrire l'enregistrement ;
- `port 1521` : seulement les conversations avec le listener ;
- `&` : continue en arrière-plan, et rends-moi la main.

L'enregistrement tourne. Pendant ce temps, dans son bureau, Mme Sapin ouvre la fiche de Mme Dupin :

```console
user@pc-admin:~$ sqlplus -L -s 'odile/"trois sapins dans la brume"'@srv-ora/ORCL <<'FIN'
SELECT nom, carte FROM hotel.clients
WHERE client_id = 1;
FIN
NOM                  CARTE
-------------------- -------------------
Anne Dupin           4970-1012-3456-7890
```

Rien que de très normal. Arrêtons l'enregistrement : `kill %1` demande à la tâche n° 1 de s'arrêter, et `wait` attend qu'elle ait fini.

Cherchons maintenant dans le fichier ce qu'un humain peut lire. La commande `strings`, que nous avons utilisée au chapitre 34 contre un fichier de données, extrait les morceaux de texte :

```console
root@srv-ora:~# kill %1; wait
root@srv-ora:~# 27 packets captured
27 packets received by filter
0 packets dropped by kernel
strings /tmp/couloir.pcap | grep -oE 'SELECT nom.*clients|4970-[0-9-]+'
SELECT nom, carte FROM hotel.clients
4970-1012-3456-7890
[1]+  Done                    tcpdump -i eth0 -w /tmp/couloir.pcap port 1521
```

La question de la directrice, puis la réponse de la base. **Le numéro de carte complet.**

Prenez une seconde pour mesurer l'ironie. Nous avons chiffré les fichiers (chapitre 34), masqué la colonne (chapitre 33), nettoyé le disque (chapitre 36). Et la donnée se promène, en toutes lettres, dans le couloir. Un coffre-fort dont on lirait le contenu à voix haute par la fenêtre.

::: question
**Vous avez écouté depuis le serveur, en étant `root`. Le client de la chambre 104, lui, ne peut pas !**

Bonne remarque. Un switch n'envoie en principe chaque message qu'à son destinataire : le portable de la chambre 104 ne voit donc pas passer cette conversation *tout seul*. Mais il existe des techniques connues, et des outils tout prêts, pour convaincre deux machines voisines que l'on est l'autre, et recevoir leurs messages à leur place. Ajoutez le switch lui-même, dont on peut recopier un port, la borne wifi, la fibre louée entre deux bâtiments… Vous ne surveillez pas tous les câbles. Partez du principe que **quelqu'un écoute**.
:::

### Et le mot de passe ?

Mme Sapin a aussi envoyé son mot de passe. Cherchons-le :

```console
root@srv-ora:~# strings /tmp/couloir.pcap | grep -io odile | sort -u
ODILE
odile
root@srv-ora:~# strings /tmp/couloir.pcap | grep -c 'trois sapins'
0
```

Zéro. Son **nom** est dans l'enregistrement, mais pas son mot de passe. Oracle ne l'envoie jamais tel quel : au début de la connexion, les deux programmes fabriquent un secret commun, valable une seule fois, et s'en servent pour le cacher. C'est automatique, dans toutes les versions récentes, et vous n'avez rien à régler.

::: warning
**« Le mot de passe est chiffré » ne veut pas dire « la connexion est chiffrée ».** C'est l'erreur la plus courante sur ce sujet. Le mot de passe est protégé pendant deux messages ; tout le reste, vos `SELECT` et leurs réponses, voyage en clair. Attention aussi à la commande `ALTER USER karim IDENTIFIED BY "…"` : c'est un ordre SQL comme un autre, et le nouveau mot de passe y est écrit en toutes lettres !
:::

### Demander à la base si elle murmure

Écouter le réseau est une preuve solide, mais lourde. La base sait aussi répondre. Chaque connexion a sa liste de services réseau, dans la vue `V$SESSION_CONNECT_INFO`. Il faut un compte qui a le droit de la lire ; prenons `system`, depuis `PC-ADMIN` :

```console
user@pc-admin:~$ sqlplus -L -s 'system/Refuge-Altitude-2450'@srv-ora/ORCL <<'FIN'
SET PAGESIZE 0 LINESIZE 100
SELECT network_service_banner FROM v$session_connect_info
WHERE sid = SYS_CONTEXT('USERENV', 'SID');
FIN
TCP/IP NT Protocol Adapter for Linux: Version 19.0.0.0.0 - Production
Encryption service for Linux: Version 19.0.0.0.0 - Production
Crypto-checksumming service for Linux: Version 19.0.0.0.0 - Production
```

Trois lignes, et une lecture un peu piégeuse :

- `TCP/IP NT Protocol Adapter` : la conversation passe par le réseau ;
- `Encryption service` : le service de chiffrement **existe**. Il ne dit pas qu'il travaille !
- `Crypto-checksumming service` : même chose pour le contrôle d'intégrité.

Quand le chiffrement travaille vraiment, une ligne supplémentaire donne le nom de l'algorithme. Ici, il n'y en a pas : l'employé est à son poste, les bras croisés.

### Deux services, deux questions

Avant de les mettre au travail, comprenons ce qu'ils font. Ce sont deux protections différentes.

Le **chiffrement** répond à « quelqu'un peut-il *lire* ? ». Imaginez une valise fermée à clé.

La **somme de contrôle** répond à « quelqu'un a-t-il *modifié* ? ». C'est le scellé de cire sur la valise. Avant l'envoi, on calcule une empreinte du message, mélangée à un secret ; à l'arrivée, on refait le calcul. Si un seul caractère a changé en route, les deux empreintes diffèrent et la conversation est coupée. Sans elle, un intrus pourrait transformer un virement de 100 en 900, sans même savoir le lire.

::: info
**Faut-il payer ?** Non. Le chiffrement du réseau faisait autrefois partie d'une option payante, l'*Advanced Security*. Depuis 2013, il est compris dans toutes les éditions de la base, comme les certificats. TDE, le chiffrement des *fichiers* du chapitre 34, reste payant, lui.
:::

### Tourner la clé

Tout se règle dans `sqlnet.ora`, que vous connaissez depuis le chapitre 37 :

```console
oracle@srv-ora:~$ cat >> $ORACLE_HOME/network/admin/sqlnet.ora <<'EOF'
SQLNET.ENCRYPTION_SERVER = REQUIRED
SQLNET.ENCRYPTION_TYPES_SERVER = (AES256)
SQLNET.CRYPTO_CHECKSUM_SERVER = REQUIRED
SQLNET.CRYPTO_CHECKSUM_TYPES_SERVER = (SHA256)
EOF
oracle@srv-ora:~$ grep CRYPT $ORACLE_HOME/network/admin/sqlnet.ora
SQLNET.ENCRYPTION_SERVER = REQUIRED
SQLNET.ENCRYPTION_TYPES_SERVER = (AES256)
SQLNET.CRYPTO_CHECKSUM_SERVER = REQUIRED
SQLNET.CRYPTO_CHECKSUM_TYPES_SERVER = (SHA256)
```

Deux paires de lignes, une par service :

- `SQLNET.ENCRYPTION_SERVER = REQUIRED` : le chiffrement est **exigé** ;
- `SQLNET.ENCRYPTION_TYPES_SERVER = (AES256)` : avec cet algorithme, et aucun autre ;
- `SQLNET.CRYPTO_CHECKSUM_SERVER` et `SQLNET.CRYPTO_CHECKSUM_TYPES_SERVER` : la même chose pour la somme de contrôle, avec SHA256.

Et c'est tout. Pas de clé à créer, pas de mot de passe, pas de fichier à recopier sur les postes : les deux côtés fabriquent une clé neuve à chaque connexion. Pas même de `lsnrctl reload`, cette fois : ce fichier est relu par chaque nouveau processus serveur. Les conversations **déjà ouvertes**, en revanche, continuent comme elles ont commencé.

Que dit la base ?

```console
user@pc-admin:~$ sqlplus -L -s 'system/Refuge-Altitude-2450'@srv-ora/ORCL <<'FIN'
SET PAGESIZE 0 LINESIZE 100
SELECT network_service_banner FROM v$session_connect_info
WHERE sid = SYS_CONTEXT('USERENV', 'SID');
FIN
TCP/IP NT Protocol Adapter for Linux: Version 19.0.0.0.0 - Production
Encryption service for Linux: Version 19.0.0.0.0 - Production
AES256 Encryption service adapter for Linux: Version 19.0.0.0.0 - Production
Crypto-checksumming service for Linux: Version 19.0.0.0.0 - Production
SHA256 Crypto-checksumming service adapter for Linux: Version 19.0.0.0.0 - Production
```

Deux lignes de plus : `AES256` et `SHA256`. L'employé travaille. Mais vous connaissez la règle de la maison : on ne croit pas, on vérifie. Recommençons l'écoute, et la même question de la directrice :

```console
root@srv-ora:~# tcpdump -i eth0 -w /tmp/couloir2.pcap port 1521 &
[1] 107
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
user@pc-admin:~$ sqlplus -L -s 'odile/"trois sapins dans la brume"'@srv-ora/ORCL <<'FIN'
SELECT nom, carte FROM hotel.clients
WHERE client_id = 1;
FIN
NOM                  CARTE
-------------------- -------------------
Anne Dupin           4970-1012-3456-7890
```

```console
root@srv-ora:~# kill %1; wait
root@srv-ora:~# 33 packets captured
33 packets received by filter
0 packets dropped by kernel
strings /tmp/couloir2.pcap | grep -cE 'SELECT|4970'
0
[1]+  Done                    tcpdump -i eth0 -w /tmp/couloir2.pcap port 1521
```

Zéro question, zéro numéro. Mme Sapin, elle, a vu exactement la même chose que tout à l'heure. Elle n'a rien changé sur son poste, et elle ne saura jamais que nous sommes passés.

L'oreille au mur n'entend plus que ceci :

```console
root@srv-ora:~# strings /tmp/couloir2.pcap | grep -oE 'SERVICE_NAME=[A-Z]+|PROGRAM=[a-z]+|USER=[a-z]+'
SERVICE_NAME=ORCL
PROGRAM=sqlplus
USER=user
```

Le tout premier message, celui qui dit au standardiste « passez-moi `ORCL` », est envoyé avant que les deux côtés se soient mis d'accord. Il reste donc lisible, avec le nom du programme et de l'utilisateur Linux. Comme l'adresse sur une enveloppe cachetée.

### Quatre mots pour négocier

Pourquoi `REQUIRED` d'un côté suffit-il ? Parce que chaque côté arrive avec une opinion, et qu'il y en a quatre :

| Mot | Ce qu'il veut dire |
|---|---|
| `REJECTED` | « jamais » |
| `ACCEPTED` | « si vous y tenez » (le réglage d'origine, des deux côtés) |
| `REQUESTED` | « j'aimerais bien, mais je n'insiste pas » |
| `REQUIRED` | « sinon, je raccroche » |

Et voici ce que donne leur rencontre :

| Client ↓ / Serveur → | REJECTED | ACCEPTED | REQUESTED | REQUIRED |
|---|---|---|---|---|
| **REJECTED** | clair | clair | clair | **refus** |
| **ACCEPTED** | clair | clair | chiffré | chiffré |
| **REQUESTED** | clair | chiffré | chiffré | chiffré |
| **REQUIRED** | **refus** | chiffré | chiffré | chiffré |

Regardez la case du milieu, `ACCEPTED` et `ACCEPTED` : deux personnes polies qui attendent que l'autre propose. Personne ne propose, et tout passe en clair. C'est l'état d'une base que personne n'a réglée, et c'était le nôtre ce matin.

Regardez aussi la colonne `REQUESTED`. Elle a l'air parfaite : on chiffre avec tout le monde… sauf avec celui qui refuse, **et sans rien vous dire**. Elle est utile pendant une migration, le temps de trouver les vieux programmes. Pour protéger, il n'y a que `REQUIRED`.

### Oh non, la réception est muette !

Mardi matin, le téléphone sonne : l'écran des arrivées ne marche plus. Sur `srv-appli` :

```console
root@srv-appli:~# echo 'SQLNET.ENCRYPTION_CLIENT = REJECTED' >> /u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora
root@srv-appli:~# tail -n 1 /u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora
SQLNET.ENCRYPTION_CLIENT = REJECTED
```

```console
root@srv-appli:~# /opt/reservations/arrivees.sh
ERROR:
ORA-12660: Encryption or crypto-checksumming parameters incompatible

SP2-0306: Invalid option.
Usage: CONN[ECT] [{logon|/|proxy} [AS {SYSDBA|SYSOPER|SYSASM|SYSBACKUP|SYSDG|SYSKM|SYSRAC}] [edition=value]]
where <logon> ::= <username>[/<password>][@<connect_identifier>]
      <proxy> ::= <proxyuser>[<username>][/<password>][@<connect_identifier>]
SP2-0306: Invalid option.
Usage: CONN[ECT] [{logon|/|proxy} [AS {SYSDBA|SYSOPER|SYSASM|SYSBACKUP|SYSDG|SYSKM|SYSRAC}] [edition=value]]
where <logon> ::= <username>[/<password>][@<connect_identifier>]
      <proxy> ::= <proxyuser>[<username>][/<password>][@<connect_identifier>]
SP2-0157: unable to CONNECT to ORACLE after 3 attempts, exiting SQL*Plus
```

`ORA-12660: Encryption or crypto-checksumming parameters incompatible`. Vous avez de la chance, ce message dit la vérité : les deux côtés ne sont pas d'accord. Cherchez la case dans le tableau : ligne `REJECTED`, colonne `REQUIRED`.

En reniflant un peu, on trouve l'explication. La veille, l'application semblait lente. Bruno a lu quelque part que « le chiffrement ralentit tout », et a ajouté cette ligne sur le serveur d'application. Oui, chiffrer demande un peu de travail au processeur. Non, ce n'est pas ce qui rend un écran lent, vous l'avez vu dans toute la partie 3 : on mesure avant d'accuser.

Le plus intéressant est ce qui se serait passé avec `REQUESTED` côté serveur. Rien ! L'écran aurait marché, Bruno aurait été content, et toutes les données des clients auraient recommencé à voyager en clair, sans une ligne nulle part. `REQUIRED` a transformé une fuite silencieuse en panne bruyante, et c'est exactement ce qu'on lui demande.

```console
root@srv-appli:~# sed -i '/ENCRYPTION_CLIENT/d' /u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora
root@srv-appli:~# /opt/reservations/arrivees.sh
NOM                  CHAMBRE_ID ARRIVEE        NUITS
-------------------- ---------- --------- ----------
Marc Lefort                 101 28-DEC-26          1
Sofia Rossi                 201 28-DEC-26          4
Jean Petit                  102 29-DEC-26          2
Anne Dupin                  301 13-FEB-27          7
Paul Roche                  104 05-MAR-27          2
```

::: info
**Les autres messages de la même famille**

- `ORA-12650: No common encryption or data integrity algorithm` : les deux sont d'accord pour chiffrer, mais aucun algorithme n'est sur les deux listes. C'est typique d'un vieux client qui ne connaît pas AES. Mettez à jour le client ; ne rouvrez pas la porte à `DES` ou `RC4`, que l'on sait casser.
- `ORA-12537: TNS:connection closed`, pour tout le monde et d'un seul coup : cherchez une faute de frappe dans le `sqlnet.ora` du serveur. Un mot inconnu à la place de `REQUIRED`, et plus personne n'entre.
:::

### Le mot de passe dans le script

Il nous reste une dette. Au chapitre 29, nous avons donné à l'application son propre compte, `APPLI`, et fermé son script avec `chmod 700`. Relisons-le :

```console
root@srv-appli:~# grep sqlplus /opt/reservations/arrivees.sh
sqlplus -s appli/Traineau-Rapide-1224@srv-ora:1521/ORCL <<'SQL'
```

Le mot de passe est toujours là, en toutes lettres. Fermé à clé, certes. Mais ce fichier sera sauvegardé, copié sur un serveur de test, envoyé par courriel à un prestataire « pour qu'il regarde ». Un script est fait pour voyager ; un mot de passe, non. Il faut les séparer.

Oracle propose pour cela un **portefeuille** (*wallet*), le même genre de fichier que le coffre de TDE. On y range des couples : *pour telle adresse, tel compte et tel mot de passe*. L'outil s'appelle `mkstore`. Créons le portefeuille de l'application :

```console
root@srv-appli:~# mkstore -wrl /opt/reservations/coffre -create
Oracle Secret Store Tool Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

Enter password:
Enter password again:
```

Le mot de passe demandé est celui **du portefeuille**, pas celui de la base. Il servira à le modifier. Rangeons-y maintenant celui d'`APPLI` :

```console
root@srv-appli:~# mkstore -wrl /opt/reservations/coffre -createCredential srv-ora:1521/ORCL appli
Oracle Secret Store Tool Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

Your secret/Password is missing in the command line
Enter your secret/Password:
Re-enter your secret/Password:
Enter wallet password:
```

`-createCredential` attend l'adresse, puis le compte. Nous n'avons pas donné le mot de passe sur la ligne de commande : `mkstore` le demande, et il ne reste ni dans l'historique du shell, ni dans la liste des processus. Vérifions ce qui est rangé :

```console
root@srv-appli:~# mkstore -wrl /opt/reservations/coffre -listCredential
Oracle Secret Store Tool Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

Enter wallet password:
List credential (index: connect_string username)
1: srv-ora:1521/ORCL appli
```

Il faut encore dire à SQL*Plus où se trouve le portefeuille, et qu'il doit s'en servir :

```console
root@srv-appli:~# cat >> /u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora <<'EOF'
WALLET_LOCATION = (SOURCE = (METHOD = FILE)(METHOD_DATA = (DIRECTORY = /opt/reservations/coffre)))
SQLNET.WALLET_OVERRIDE = TRUE
EOF
root@srv-appli:~# grep WALLET /u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora
WALLET_LOCATION = (SOURCE = (METHOD = FILE)(METHOD_DATA = (DIRECTORY = /opt/reservations/coffre)))
SQLNET.WALLET_OVERRIDE = TRUE
```

- `WALLET_LOCATION` : le dossier, dans cette syntaxe à parenthèses qu'Oracle affectionne ;
- `SQLNET.WALLET_OVERRIDE = TRUE` : « quand on se connecte sans donner de nom, utilise le portefeuille ». Sans cette ligne, `/` voudrait dire « je suis l'utilisateur Linux », et la base répondrait `ORA-01017`.

Et voici le nouveau script, réduit à une barre oblique et une adresse :

```console
root@srv-appli:~# sed -i 's#appli/Traineau-Rapide-1224@#/@#' /opt/reservations/arrivees.sh
root@srv-appli:~# grep sqlplus /opt/reservations/arrivees.sh
sqlplus -s /@srv-ora:1521/ORCL <<'SQL'
root@srv-appli:~# /opt/reservations/arrivees.sh
NOM                  CHAMBRE_ID ARRIVEE        NUITS
-------------------- ---------- --------- ----------
Marc Lefort                 101 28-DEC-26          1
Sofia Rossi                 201 28-DEC-26          4
Jean Petit                  102 29-DEC-26          2
Anne Dupin                  301 13-FEB-27          7
Paul Roche                  104 05-MAR-27          2
```

`/@srv-ora:1521/ORCL` : rien avant l'arobase, tout est dans le portefeuille. L'écran des arrivées marche, et **il n'y a plus aucun mot de passe à lire** dans le script.

::: warning
**L'adresse est l'étiquette.** SQL*Plus cherche dans le portefeuille la chaîne *exactement* telle que vous la tapez (aux majuscules près). Essayez avec une autre façon d'écrire la même base :

```console
root@srv-appli:~# sqlplus -L -s /@srv-ora/ORCL
ERROR:
ORA-01017: invalid username/password; logon denied

SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus
```

`srv-ora/ORCL` désigne bien la même base, mais aucune étiquette ne porte ce nom : `ORA-01017`. Quand un portefeuille « ne marche pas », commencez par comparer les deux chaînes.
:::

### Un portefeuille se vole aussi

Regardons ce que `mkstore` a fabriqué :

```console
root@srv-appli:~# ls -ld /opt/reservations/coffre
drwx------ 2 root root 4096 Dec 28 08:05 /opt/reservations/coffre
root@srv-appli:~# ls -l /opt/reservations/coffre
total 8
-rw------- 1 root root 645 Dec 28 08:05 cwallet.sso
-rw------- 1 root root   0 Dec 28 08:05 cwallet.sso.lck
-rw------- 1 root root 645 Dec 28 08:05 ewallet.p12
-rw------- 1 root root   0 Dec 28 08:05 ewallet.p12.lck
root@srv-appli:~# grep -c Traineau /opt/reservations/coffre/*
/opt/reservations/coffre/cwallet.sso:0
/opt/reservations/coffre/cwallet.sso.lck:0
/opt/reservations/coffre/ewallet.p12:0
/opt/reservations/coffre/ewallet.p12.lck:0
```

- `ewallet.p12` : le portefeuille, fermé par son mot de passe ;
- `cwallet.sso` : sa copie à **ouverture automatique**. C'est elle que lit SQL*Plus. Il faut bien que le script puisse travailler à trois heures du matin, sans personne pour taper un mot de passe !

Les deux fichiers vides en `.lck` sont de simples verrous, pour que deux `mkstore` n'écrivent pas en même temps.

Les mots de passe n'y sont pas lisibles : `grep` ne trouve rien. Mais soyons honnêtes : celui qui **vole le dossier** peut l'utiliser tel quel, sans rien déchiffrer. Le portefeuille ne supprime pas le secret, il le change de place :

- il n'est plus dans un fichier que l'on partage sans y penser ;
- on peut changer le mot de passe à un seul endroit, avec `mkstore -modifyCredential`, sans toucher aux scripts ;
- le dossier est fermé aux autres comptes (`drwx------`), et doit le rester. Ne le mettez jamais dans la même sauvegarde que le reste, ni dans un dépôt de code.

### Et TCPS ?

Notre chiffrement a une limite. Il cache la conversation, mais il ne prouve pas **à qui l'on parle**. Si un imposteur répond à la place de `srv-ora`, le client fabriquera de bon cœur une clé secrète… avec l'imposteur.

La réponse s'appelle **TCPS** : la même technique que le cadenas de votre navigateur, TLS. Le serveur présente un **certificat**, une carte d'identité signée par une autorité que le client connaît. Voici de quoi choisir :

| | Chiffrement natif | TCPS |
|---|---|---|
| cache les échanges | oui | oui |
| prouve l'identité du serveur | non | oui |
| à préparer | quatre lignes sur le serveur | un certificat, un portefeuille sur chaque machine, un second port (2484 d'habitude) |
| à surveiller | presque rien | la date d'expiration du certificat |

Dans un petit hôtel, sur un réseau que l'on tient, le chiffrement natif est un excellent point de départ : quatre lignes, et rien à faire sur les postes. Si la base est appelée depuis un autre site ou depuis Internet, il faut TCPS.

::: error
Ne cumulez pas les deux sans réfléchir. En 19.3, une connexion TCPS vers un serveur où `SQLNET.ENCRYPTION_SERVER` vaut `REQUESTED` est refusée avec `ORA-12696: Double Encryption Turned On, login disallowed` : Oracle ne veut pas chiffrer deux fois. Le jour où vous passerez à TCPS, relisez ce fichier.
:::

### À vous de jouer

1. Tout repose sur les quatre lignes du serveur. Et si quelqu'un les effaçait ? Faites en sorte que `PC-ADMIN` **refuse de lui-même** une conversation en clair, puis vérifiez que la directrice peut toujours travailler.
2. Prouvez, en écoutant le réseau, que l'écran des arrivées de `srv-appli` ne livre plus le nom des clients.
3. Il reste une bombe à désamorcer sur `srv-ora`. Laquelle ?

#### Correction

**1.** Les paramètres du client portent le suffixe `_CLIENT` :

```console
user@pc-admin:~$ sudo sh -c "echo 'SQLNET.ENCRYPTION_CLIENT = REQUIRED' >> /u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora"
user@pc-admin:~$ tail -n 1 /u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora
SQLNET.ENCRYPTION_CLIENT = REQUIRED
```

```console
user@pc-admin:~$ sqlplus -L -s 'odile/"trois sapins dans la brume"'@srv-ora/ORCL <<'FIN'
SELECT nom, carte FROM hotel.clients
WHERE client_id = 1;
FIN
NOM                  CARTE
-------------------- -------------------
Anne Dupin           4970-1012-3456-7890
```

Si un jour le serveur se mettait à répondre `REJECTED`, `PC-ADMIN` raccrocherait au lieu de parler en clair. Exigez des deux côtés quand vous le pouvez.

**2.** On écoute, on lance l'écran, on cherche un nom que l'écran affiche :

```console
root@srv-ora:~# tcpdump -i eth0 -w /tmp/ecran.pcap port 1521 &
[1] 113
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@srv-appli:~# /opt/reservations/arrivees.sh | grep Lefort
Marc Lefort                 101 28-DEC-26          1
```

```console
root@srv-ora:~# kill %1; wait
root@srv-ora:~# 33 packets captured
33 packets received by filter
0 packets dropped by kernel
ls -l /tmp/ecran.pcap
-rw-r--r-- 1 root root 5790 Dec 28 08:05 /tmp/ecran.pcap
[1]+  Done                    tcpdump -i eth0 -w /tmp/ecran.pcap port 1521
root@srv-ora:~# strings /tmp/ecran.pcap | grep -c Lefort
0
```

Le nom est sur l'écran, et pas dans le câble.

**3.** Notre premier enregistrement ! `/tmp/couloir.pcap` contient le numéro de carte de Mme Dupin, en clair, sur le disque du serveur : tout ce que le chapitre 36 avait nettoyé. Un fichier de `tcpdump` est aussi sensible que ce qu'il a entendu :

```console
root@srv-ora:~# shred -u /tmp/couloir.pcap
root@srv-ora:~# rm /tmp/couloir2.pcap /tmp/ecran.pcap
root@srv-ora:~# grep -rl '4970-1012-3456-7890' /home /tmp /u01 2>/dev/null || echo 'Plus aucune trace'
Plus aucune trace
```

### En résumé

- Sans réglage, **les requêtes et leurs réponses voyagent en clair** ; seul le mot de passe de connexion est protégé ;
- `tcpdump` écoute, `strings` lit : la preuve tient en deux commandes ;
- le chiffrement empêche de lire, la somme de contrôle empêche de modifier : il faut les deux ;
- quatre lignes dans le `sqlnet.ora` du serveur suffisent, sans toucher aux postes ;
- `REQUESTED` laisse passer sans le dire celui qui refuse ; **seul `REQUIRED` protège** ;
- un portefeuille (`mkstore`) sort les mots de passe des scripts : `sqlplus /@adresse` ;
- le chiffrement natif ne prouve pas l'identité du serveur ; TCPS, si ;
- un enregistrement du réseau est un document confidentiel : on l'efface.

| Vous cherchez… | Regardez… |
|---|---|
| si ma connexion est chiffrée | `V$SESSION_CONNECT_INFO`, un nom d'algorithme |
| ce qui passe vraiment | `tcpdump -w`, puis `strings` |
| les règles du serveur | son `sqlnet.ora`, paramètres `_SERVER` |
| les règles d'un poste | son `sqlnet.ora`, paramètres `_CLIENT` |
| pourquoi ORA-12660 | un `REJECTED` face à un `REQUIRED` |
| pourquoi ORA-12650 | les listes d'algorithmes `_TYPES_` |
| les adresses d'un portefeuille | `mkstore -wrl <dossier> -listCredential` |
