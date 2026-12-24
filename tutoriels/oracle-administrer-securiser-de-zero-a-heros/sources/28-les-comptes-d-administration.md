## Les comptes d'administration

Depuis le début du livre, nous entrons dans la base en tapant `/ as sysdba`. Une barre oblique, trois mots, et pas de mot de passe. Cela ne vous a jamais troublé ?

Il est temps d'expliquer ce qui se passe, car cette porte-là mène **au-dessus** de toutes les règles que nous venons d'écrire.

### Entrer quand la base est fermée

Les comptes, les mots de passe, les rôles sont rangés dans le dictionnaire, et le dictionnaire est dans la base. Mais pour démarrer une base arrêtée, il faut bien se connecter… à une base arrêtée. Le dictionnaire est fermé, personne ne peut vérifier quoi que ce soit !

Oracle a donc deux contrôles qui n'ont pas besoin du dictionnaire : le **système d'exploitation**, et un **fichier de mots de passe**.

### Le badge du système

{{step:ch28-groupe}}

L'utilisateur Linux `oracle` appartient au groupe `dba`. Quand il tape `/ as sysdba`, Oracle demande à Linux : « cette personne est-elle du groupe `dba` ? ». Si oui, elle devient `SYS`. La barre oblique signifie « regarde qui je suis dans le système, et n'en demande pas plus ».

Essayons avec un utilisateur Linux qui n'est pas du groupe :

{{step:ch28-pas-dba}}

Refusé. Vous voyez la conséquence : **quiconque appartient au groupe `dba` sur le serveur possède la base entière.** Et `root` aussi, puisqu'il peut devenir `oracle` quand il veut. On peut écrire les plus beaux profils du monde : si le serveur est mal gardé, ils ne servent à rien. Nous y consacrerons un chapitre de la partie 6.

### Le fichier de mots de passe

Le badge ne marche que sur le serveur lui-même. Et depuis le poste du DBA ? Il faut un mot de passe, rangé hors de la base, dans un petit fichier :

{{step:ch28-fichier}}

Ce fichier s'appelle `orapw` suivi du nom de l'instance. `V$PWFILE_USERS` montre ce qu'il contient : pour l'instant, seulement `SYS`. Avec lui, on entre à distance :

{{step:ch28-distance}}

::: info
Si le fichier est perdu, on le recrée avec l'outil `orapwd`, par exemple `orapwd file=$ORACLE_HOME/dbs/orapwORCL`. Le paramètre `REMOTE_LOGIN_PASSWORDFILE` permet de l'ignorer complètement : avec la valeur `NONE`, plus personne ne peut administrer la base à distance.
:::

### Des superpouvoirs à la carte

`SYSDBA` peut absolument tout. Or la personne qui lance les sauvegardes n'a pas besoin de lire les factures. Oracle propose des privilèges d'administration plus étroits :

| Privilège | Pour qui ? | Vous devenez |
|-----------|-----------|--------------|
| `SYSDBA` | l'administrateur : tout, y compris lire toutes les données | `SYS` |
| `SYSOPER` | l'astreinte : démarrer, arrêter, changer les journaux | `PUBLIC` |
| `SYSBACKUP` | les sauvegardes, avec RMAN | `SYSBACKUP` |
| `SYSDG` | la base de secours, avec Data Guard | `SYSDG` |
| `SYSKM` | les clés de chiffrement | `SYSKM` |

Créons un compte pour les sauvegardes, et un autre pour l'astreinte de nuit :

{{step:ch28-sauveur}}

Ils sont entrés dans le fichier de mots de passe **tout seuls**, au moment du `GRANT`. Que peut faire le premier ?

{{step:ch28-sysbackup}}

Il voit l'état de la base, il peut la sauvegarder, mais les cartes de crédit lui restent invisibles. Et le second ?

{{step:ch28-sysoper}}

`USER is "PUBLIC"` : pour la base, il n'est personne. Il ne peut pas lire une table, ni même une vue d'administration. En revanche, il peut l'arrêter et la redémarrer à trois heures du matin, et c'est tout ce qu'on lui demande.

::: question
Si je donne `SYSBACKUP` à quelqu'un, il pourra emporter une sauvegarde complète chez lui, non ? Et tout lire tranquillement ?
:::

Excellente objection. Oui : une sauvegarde contient toutes les données. Ne pas les voir à l'écran n'est qu'un premier pas. Le second consiste à **chiffrer** les fichiers et les sauvegardes. Ce sera l'objet du chapitre 34.

### SYS a droit à un coffre à part

Même un compte qui possède `SELECT ANY TABLE` ne peut pas lire les tables de `SYS`. Prêtons ce privilège à Nadia, le temps d'un essai :

{{step:ch28-dictionnaire}}

Toutes les tables, oui, sauf celles du dictionnaire. Oracle les met à l'écart pour qu'un droit en `ANY` ne permette pas de lire les empreintes des mots de passe. Pour consulter le dictionnaire, il faut `SELECT ANY DICTIONARY`, ou le rôle `SELECT_CATALOG_ROLE`, que l'on réserve aux outils de surveillance.

### En résumé

- `/ as sysdba` : c'est le **système** qui vous reconnaît, grâce au groupe `dba`.
- `sys/… as sysdba` à distance : c'est le **fichier de mots de passe** `orapwORCL`.
- `SYSOPER`, `SYSBACKUP`, `SYSDG`, `SYSKM` découpent les superpouvoirs.
- Au quotidien, un administrateur travaille avec son compte à lui, et ne devient `SYSDBA` que lorsqu'il le faut.
- Le meilleur mot de passe de `SYS` ne protège rien si le serveur est ouvert.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| qui a un privilège d'administration | `V$PWFILE_USERS` |
| si l'accès distant est permis | le paramètre `REMOTE_LOGIN_PASSWORDFILE` |
| qui est du groupe `dba` sur le serveur | `/etc/group` |
