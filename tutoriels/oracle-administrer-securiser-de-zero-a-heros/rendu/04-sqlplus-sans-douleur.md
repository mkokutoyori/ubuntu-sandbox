## SQL*Plus sans douleur

Soyons honnêtes : au premier abord, SQL*Plus est rébarbatif. Il date d'une époque où les écrans étaient verts, et cela se voit. Mais il a deux qualités immenses : il est **partout** où il y a une base Oracle, et il fonctionne même quand tout le reste est en panne. Le jour où l'interface graphique ne répond plus, c'est lui qui vous sauvera.

Alors apprivoisons-le.

### Deux sortes de commandes

Il y a deux langages mélangés dans SQL*Plus, et les confondre est la première source d'agacement :

- les instructions **SQL**, comme `SELECT` ou `ALTER USER`. Elles sont envoyées à la base. Elles peuvent s'étaler sur plusieurs lignes, et se terminent par un **point-virgule** ;
- les commandes **de SQL*Plus lui-même**, comme `SET`, `COLUMN`, `SHOW` ou `DESC`. Elles règlent l'outil, la base n'en sait rien. Elles tiennent sur une ligne, et le point-virgule y est inutile.

::: warning
Vous avez tapé une requête, appuyé sur Entrée, et rien ne se passe, à part un `2` qui s'affiche ? Rien n'est cassé : SQL*Plus attend la suite. Tapez `;` et Entrée.
:::

### Un affichage qui tient dans l'écran

Interrogeons la table des clients, sans rien régler :

```sqlplus
SQL> SELECT * FROM hotel.clients WHERE client_id <= 2;

 CLIENT_ID NOM                  COURRIEL                     CARTE
---------- -------------------- ---------------------------- -------------------
         1 Anne Dupin           anne.dupin@exemple.fr        4970-1012-3456-7890
         2 Paul Roche           paul.roche@exemple.fr        4970-2023-4567-8901
```

C'est lisible, mais tout juste : une colonne de plus, et chaque ligne aurait été coupée en deux. SQL*Plus croit en effet que votre écran fait 80 caractères de large et que chaque page a 14 lignes. On lui explique la vérité :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 50
SQL> COLUMN client_id FORMAT 999 HEADING "No"
SQL> COLUMN courriel FORMAT a26
SQL> SELECT * FROM hotel.clients WHERE client_id <= 2;

  No NOM                  COURRIEL                   CARTE
---- -------------------- -------------------------- -------------------
   1 Anne Dupin           anne.dupin@exemple.fr      4970-1012-3456-7890
   2 Paul Roche           paul.roche@exemple.fr      4970-2023-4567-8901
```

Voici les réglages que vous utiliserez tous les jours :

| Commande | Effet |
|----------|-------|
| `SET LINESIZE 100` | la largeur de la page, en caractères |
| `SET PAGESIZE 50` | le nombre de lignes avant de répéter les titres (0 : jamais de titres) |
| `COLUMN courriel FORMAT a26` | affiche cette colonne de texte sur 26 caractères |
| `COLUMN client_id FORMAT 999` | affiche ce nombre sur trois chiffres |
| `COLUMN client_id HEADING "No"` | change le titre de la colonne |
| `SET FEEDBACK OFF` | n'affiche plus « 8 rows selected » |

::: error
Si une colonne de nombres affiche `####`, ce n'est pas une erreur dans vos données : le nombre est trop grand pour le format demandé. Élargissez avec `COLUMN … FORMAT 999999`.
:::

Et pour connaître les colonnes d'une table, une commande que vous taperez tous les jours, `DESC` (pour *describe*, décrire) :

```sqlplus
SQL> DESC hotel.reservations
 Name                                      Null?    Type
 ----------------------------------------- -------- ----------------------------
 RESERVATION_ID                            NOT NULL NUMBER
 CLIENT_ID                                 NOT NULL NUMBER
 CHAMBRE_ID                                NOT NULL NUMBER
 ARRIVEE                                   NOT NULL DATE
 NUITS                                     NOT NULL NUMBER(3)
```

La colonne `Null?` indique si la case peut rester vide : ici, `NOT NULL` partout. On ne peut pas enregistrer une réservation sans date d'arrivée, et c'est heureux.

### Corriger sans tout retaper

SQL*Plus garde en mémoire votre **dernière** instruction SQL, dans ce qu'il appelle le tampon (*buffer*). Trois petites commandes permettent d'en profiter :

```sqlplus
SQL> SELECT nom FROM hotel.clients
  2  WHERE client_id = 3;

NOM
--------------------
Ines Moreau

SQL> LIST
  1  SELECT nom FROM hotel.clients
  2* WHERE client_id = 3
SQL> CHANGE /3/4
  2* WHERE client_id = 4
SQL> /

NOM
--------------------
Marc Lefort
```

- `LIST` (ou `L`) réaffiche l'instruction. L'étoile marque la ligne courante ;
- `CHANGE /3/4` (ou `C`) remplace, sur cette ligne, `3` par `4` ;
- `/` relance l'instruction.

Avouez que pour une vieille dame, elle a encore de beaux restes.

### Des variables

Quand on pose souvent la même question avec une valeur différente, on utilise une **variable de substitution**, reconnaissable à son `&` :

```sqlplus
SQL> SET VERIFY OFF
SQL> DEFINE chambre = 301
SQL> SELECT categorie, prix_nuit FROM hotel.chambres WHERE chambre_id = &chambre;

CATEGORIE     PRIX_NUIT
------------ ----------
SUITE               210
```

`DEFINE` donne sa valeur à la variable. Si vous l'oubliez, SQL*Plus vous demandera la valeur au moment d'exécuter la requête, ce qui est souvent encore plus pratique. Quant à `SET VERIFY OFF`, il évite d'afficher la requête avant et après le remplacement.

::: warning
La substitution se fait **avant** l'envoi à la base : SQL*Plus remplace bêtement `&chambre` par le texte que vous donnez, quel que soit ce texte. C'est pratique pour un administrateur, et dangereux dans une application. Nous verrons au chapitre 35 tout le mal qu'un visiteur malintentionné peut faire avec un remplacement de ce genre.
:::

### Des scripts

Karim aimerait avoir, chaque matin, la liste des chambres occupées. Plutôt que de retaper la requête, écrivons-la dans un fichier, un **script**, et exécutons-le :

```console
oracle@srv-ora:~$ cat > ~/scripts/occupation.sql <<'FIN'
SET LINESIZE 80 PAGESIZE 50 FEEDBACK OFF
COLUMN nom FORMAT a16
SPOOL /home/oracle/logs/occupation.txt
SELECT r.chambre_id, c.nom, r.arrivee, r.arrivee + r.nuits AS depart
FROM hotel.reservations r JOIN hotel.clients c ON c.client_id = r.client_id
WHERE DATE '2026-12-28' BETWEEN r.arrivee AND r.arrivee + r.nuits
ORDER BY r.chambre_id;
SPOOL OFF
EXIT
FIN
oracle@srv-ora:~$ sqlplus -s / as sysdba @scripts/occupation.sql
CHAMBRE_ID NOM              ARRIVEE   DEPART
---------- ---------------- --------- ---------
       101 Marc Lefort      28-DEC-26 29-DEC-26
       103 Paul Roche       26-DEC-26 28-DEC-26
       201 Sofia Rossi      28-DEC-26 01-JAN-27
       203 Ines Moreau      27-DEC-26 03-JAN-27
       301 Anne Dupin       24-DEC-26 29-DEC-26
```

Les commandes entre `<<'FIN'` et `FIN` sont écrites dans le fichier `occupation.sql`. Vous pouvez aussi, bien sûr, utiliser votre éditeur de texte préféré. Ensuite :

- l'arobase `@` demande à SQL*Plus d'exécuter le script ;
- l'option `-s` (*silent*) supprime la bannière et les invites, ce qui donne un résultat propre ;
- `EXIT`, à la fin du script, referme SQL*Plus. Sans lui, le script vous laisserait devant l'invite.

Notez au passage un petit calcul dans la requête : `r.arrivee + r.nuits`. Chez Oracle, ajouter un nombre à une date, c'est ajouter des jours.

Et la commande `SPOOL`, dans tout cela ? Elle recopie dans un fichier tout ce qui s'affiche, jusqu'à `SPOOL OFF` :

```console
oracle@srv-ora:~$ cat ~/logs/occupation.txt
CHAMBRE_ID NOM              ARRIVEE   DEPART
---------- ---------------- --------- ---------
       101 Marc Lefort      28-DEC-26 29-DEC-26
       103 Paul Roche       26-DEC-26 28-DEC-26
       201 Sofia Rossi      28-DEC-26 01-JAN-27
       203 Ines Moreau      27-DEC-26 03-JAN-27
       301 Anne Dupin       24-DEC-26 29-DEC-26
```

Le résultat est prêt à être imprimé, envoyé, ou archivé. `SPOOL` est aussi votre meilleur témoin : avant une opération délicate, ouvrez un spool. Le jour où quelqu'un vous demandera « tu as tapé quoi, exactement ? », vous aurez la réponse.

### Garder ses réglages

Retaper `SET LINESIZE` à chaque connexion finit par lasser. Commençons par regarder les réglages d'origine :

```sqlplus
SQL> SHOW PAGESIZE
pagesize 14
SQL> SHOW LINESIZE
linesize 80
SQL> SHOW FEEDBACK
FEEDBACK ON for 6 or more rows SQL_ID OFF
```

Pour les remplacer une fois pour toutes, on écrit un fichier nommé `login.sql`, et on indique à SQL*Plus où le chercher, grâce à la variable d'environnement `ORACLE_PATH` :

```console
oracle@srv-ora:~$ cat > ~/scripts/login.sql <<'FIN'
SET LINESIZE 120 PAGESIZE 50
FIN
oracle@srv-ora:~$ export ORACLE_PATH=/home/oracle/scripts
oracle@srv-ora:~$ sqlplus -s / as sysdba <<'FIN'
SHOW LINESIZE
SHOW PAGESIZE
FIN
linesize 120
pagesize 50
```

SQL*Plus a lu notre fichier au démarrage : la largeur et la longueur de page sont bien les nôtres.

::: info
Autrefois, SQL*Plus lisait aussi le `login.sql` qui se trouvait dans le dossier courant. C'était un piège redoutable : il suffisait de déposer un fichier de ce nom dans un dossier partagé, et l'administrateur qui passait par là exécutait sans le savoir les commandes de quelqu'un d'autre, avec tous ses pouvoirs. Depuis la version 12.2, seul `ORACLE_PATH` compte. Un bel exemple de détail anodin qui cachait une faille.
:::

Il existe aussi un fichier commun à tous les utilisateurs du serveur, `glogin.sql`, dans `$ORACLE_HOME/sqlplus/admin`. Il est lu à chaque connexion. Pensez à vérifier de temps en temps que personne n'y a rien ajouté !

### Les commandes à retenir

| Commande | À quoi elle sert |
|----------|------------------|
| `SHOW USER` | sous quel compte suis-je connecté ? |
| `CONNECT compte/motdepasse` | changer de compte sans quitter SQL*Plus |
| `DESC table` | les colonnes d'une table |
| `@script.sql` | exécuter un script |
| `SPOOL fichier` / `SPOOL OFF` | garder une trace de l'écran |
| `HOST commande` ou `!commande` | exécuter une commande Linux sans quitter SQL*Plus |
| `EXIT` | quitter (et valider les modifications en cours !) |

::: warning
`EXIT` fait un `COMMIT` ! Si vous avez supprimé des lignes par erreur et que vous quittez SQL*Plus « pour ne pas valider », c'est exactement le contraire qui se produit. Tapez `ROLLBACK;` d'abord.
:::

### En résumé

- SQL*Plus mélange du SQL (envoyé à la base, terminé par `;`) et ses propres commandes (qui règlent l'outil).
- `SET LINESIZE`, `SET PAGESIZE` et `COLUMN … FORMAT` rendent l'affichage lisible.
- `LIST`, `CHANGE` et `/` permettent de corriger et relancer la dernière requête.
- `&variable` insère une valeur ; `@script` exécute un fichier ; `SPOOL` garde une trace.
- `login.sql`, trouvé grâce à `ORACLE_PATH`, conserve vos réglages.
- `EXIT` valide les modifications en cours.
