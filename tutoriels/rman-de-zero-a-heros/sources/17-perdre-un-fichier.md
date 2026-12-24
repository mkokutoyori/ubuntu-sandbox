## Perdre un fichier de données

Bernard, bénévole au Refuge, est quelqu'un de très serviable. Ce matin, il a remarqué que le disque du serveur se remplissait, alors il a fait un peu de place. « J'ai supprimé un gros fichier, il finissait en `.dbf`, je ne savais pas ce que c'était. »

Vous, vous savez. Respirez, posez votre café : nous allons remettre ce fichier en place **sans arrêter la base**, et sans perdre un seul don.

### L'accident

Regardons ce qu'il y a dans le dossier de la base, puis jouons le rôle de Bernard :

{{step:ch17-accident}}

::: warning
C'est le moment de vérifier que vous êtes bien sur votre lab, et pas sur le serveur de l'entreprise. Vraiment.
:::

Dans la foulée, un visiteur fait un don. La personne à l'accueil l'enregistre :

{{step:ch17-insert-refuse}}

Lisez ce message de haut en bas, il est très bien fait :

- `ORA-01116` : Oracle n'a pas pu ouvrir un fichier de la base, le numéro 5 ;
- `ORA-01110` : voici son nom et son chemin ;
- `ORA-27041` et la ligne `Linux-x86_64 Error: 2` : c'est Linux qui répond, et il dit `No such file or directory`. Le fichier n'existe pas.

::: info
Sur un vrai serveur Linux, l'erreur peut se faire attendre. Un processus Oracle qui avait **déjà** ouvert le fichier continue de le voir, même après un `rm` : Linux ne libère vraiment un fichier que lorsque plus personne ne le tient ouvert. Certaines sessions travaillent donc comme si de rien n'était, pendant que d'autres tombent en erreur. Ne vous laissez pas rassurer par celles qui marchent encore.
:::

### Le constat

Avant de réparer, on mesure les dégâts. Y a-t-il **un** fichier perdu, ou plusieurs ? C'est le travail de `V$RECOVER_FILE`, que vous connaissez depuis le chapitre précédent :

{{step:ch17-constat}}

La colonne `ERROR` dit cette fois `FILE NOT FOUND`. Au chapitre précédent, elle était vide : le fichier était là, simplement en retard. Une seule ligne, donc un seul fichier à réparer. Tout le reste va bien.

::: remember
Le premier réflexe n'est pas `RESTORE`. C'est `SELECT … FROM v$recover_file`. On ne soigne bien que ce qu'on a compris.
:::

### Réparer sans arrêter la base

::: question
On sait déjà faire : `RESTORE`, puis `RECOVER`. Qu'est-ce qu'on attend ?
:::

Essayons :

{{step:ch17-restore-refuse}}

::: error
`ORA-19573: cannot obtain exclusive enqueue for datafile 5` : pour réécrire un fichier, RMAN a besoin de l'avoir **pour lui tout seul**. Or la base est ouverte, et ce fichier est en ligne : Oracle le considère comme en service. On ne change pas la roue d'une voiture qui roule.
:::

Il faut donc d'abord sortir ce fichier de la circulation, avec `OFFLINE`. Seulement lui :

{{step:ch17-offline}}

Voilà le grand avantage de cette méthode. Les animaux, qui vivent dans le fichier 5, sont momentanément inaccessibles (`ORA-00376`). Mais les dons de 2025, rangés dans un autre tablespace, se lisent toujours. Au Refuge, ça ne change pas grand-chose ; dans une entreprise où la base sert à vingt services, dix-neuf d'entre eux ne se rendront compte de rien.

Et maintenant, les deux gestes, encadrés par la mise hors ligne et le retour en ligne :

{{step:ch17-reparer}}

Rien de nouveau dans cette sortie : c'est celle du chapitre 16. RMAN remet le fichier de ce matin, puis rejoue les journaux jusqu'à maintenant. Vérifions en enregistrant enfin notre don :

{{step:ch17-verifier}}

Le don de Bernard (c'est lui qui a payé, il se sentait un peu coupable) est enregistré, et tous les précédents sont là.

::: remember
Perdre un fichier de données, base ouverte, c'est **quatre commandes**, toujours dans le même ordre :

1. `ALTER DATABASE DATAFILE n OFFLINE;`
2. `RESTORE DATAFILE n;`
3. `RECOVER DATAFILE n;`
4. `ALTER DATABASE DATAFILE n ONLINE;`
:::

### Tout un tablespace d'un coup

Un tablespace peut compter dix fichiers. S'ils sont sur le disque qui vient de lâcher, on ne va pas taper quarante commandes. RMAN accepte aussi un nom de tablespace, et le bloc `RUN` du chapitre 14 permet de tout enchaîner. Bernard ? Encore une fois, s'il te plaît.

{{step:ch17-accident-2}}

{{step:ch17-tablespace}}

Notez le mot `IMMEDIATE`. Un simple `OFFLINE` demande à Oracle de ranger le tablespace avant de le fermer, donc d'**écrire** dans ses fichiers : impossible, il n'y en a plus. `OFFLINE IMMEDIATE` ferme la porte sans ranger. Le prix à payer, c'est qu'il faudra un `RECOVER` avant de la rouvrir. Ça tombe bien, c'était prévu.

### Quand c'est SYSTEM qui disparaît

::: question
Et si Bernard avait supprimé `system01.dbf` ?
:::

Bonne question. `SYSTEM` contient le **dictionnaire** : la liste des tables, des utilisateurs, des droits… Sans lui, Oracle ne sait plus rien de lui-même. Essayons quand même notre recette :

{{step:ch17-system-accident}}

{{step:ch17-system-offline}}

Refusé, et le message donne la marche à suivre : *shut down if necessary*. On n'opère pas le cerveau pendant que le patient fait son jogging. Cette fois, il faut arrêter la base :

{{step:ch17-system-arret}}

::: question
Même l'arrêt est refusé ?
:::

Oui. `SHUTDOWN IMMEDIATE` est un arrêt propre : Oracle veut écrire un dernier point de reprise dans **tous** les fichiers, y compris celui qui n'existe plus. C'est l'un des rares cas où le bouton rouge est le bon :

{{step:ch17-system-abort}}

Le démarrage s'arrête en chemin. L'instance est lancée, le fichier de contrôle est lu (`Database mounted.`), mais Oracle ne trouve pas le fichier 1 et n'ouvre pas : `ORA-01157`. C'est exactement l'état qu'il nous faut. Base **montée**, aucun fichier n'est en service, et RMAN peut tous les réécrire. Pas besoin d'`OFFLINE` :

{{step:ch17-system-reparer}}

Au passage, regardez les `restoring section 1 of 3` : au chapitre 15, nous avions découpé le « piano » en trois morceaux pour le sauvegarder plus vite. RMAN s'en souvient, et le restaure lui aussi en trois morceaux, sur deux canaux.

Voici donc la règle, qui tient en un tableau :

| Fichier perdu | Base ouverte ? | La recette |
|---|---|---|
| un tablespace ordinaire (`USERS`, `REFUGE_DATA`…) | oui, elle le reste | `OFFLINE`, `RESTORE`, `RECOVER`, `ONLINE` |
| `SYSTEM` | non | `SHUTDOWN ABORT`, `STARTUP MOUNT`, `RESTORE`, `RECOVER`, `OPEN` |
| le tablespace d'annulation en service (`UNDOTBS1`) | non | la même que pour `SYSTEM` |

### Le disque est mort : restaurer ailleurs

Jusqu'ici, le fichier avait disparu, mais son dossier existait toujours. Dans la vraie vie, c'est souvent le **disque** qui meurt, et il n'y a plus d'endroit où remettre le fichier. Il faut le restaurer ailleurs.

Préparons un nouvel emplacement, `/u02`, comme si l'on venait d'installer un disque neuf, puis perdons le fichier des photos :

{{step:ch17-u02}}

{{step:ch17-photos-accident}}

Deux nouvelles commandes entrent en scène :

- **`SET NEWNAME FOR DATAFILE 7 TO '…'`** dit à RMAN : « quand tu restaureras le fichier 7, écris-le ici » ;
- **`SWITCH DATAFILE ALL`** dit à la base : « et désormais, c'est là que tu le trouveras ».

{{step:ch17-newname}}

::: question
Pourquoi deux commandes ? Si je dis à RMAN d'écrire ailleurs, il pourrait prévenir la base lui-même !
:::

Parce que ce sont deux choses différentes. `SET NEWNAME` ne concerne que RMAN, et seulement pendant ce bloc `RUN` : il pose un fichier à un endroit. La base, elle, lit les chemins dans son **fichier de contrôle**, et rien ne l'a prévenue. `SWITCH` y corrige l'adresse. Sans lui, `RECOVER` chercherait encore le fichier à l'ancien endroit… et ne le trouverait pas.

C'est aussi pour cela que l'ordre compte : `RESTORE`, puis `SWITCH`, puis `RECOVER`.

{{step:ch17-newname-verif}}

Le fichier 7 habite désormais dans `/u02`. Les tables qu'il contient n'ont pas bougé : pour les utilisateurs, rien n'a changé.

::: info
Si c'est tout un disque qui est mort, on n'écrit pas une ligne par fichier. `SET NEWNAME FOR DATABASE TO '/u02/oradata/ORCL/%b';` déplace tous les fichiers d'un coup : `%b` est remplacé par le nom de chaque fichier, sans son dossier.
:::

### La roue de secours

Restaurer notre fichier a pris une seconde. Un fichier de 2 To, lui, prendra des heures, même avec quatre canaux. Et si le fichier de rechange était déjà là, prêt à l'emploi ?

C'est le retour de la **copie image**, rencontrée au chapitre 10. Contrairement à un jeu de sauvegarde, c'est une copie exacte du fichier : Oracle peut s'en servir **telle quelle**. Posons-en une sur le nouveau disque :

{{step:ch17-copie}}

La vie continue, Bella trouve une famille… et Bernard passe par là.

{{step:ch17-bella}}

{{step:ch17-accident-3}}

Pas de `RESTORE` cette fois. On dit simplement à la base d'utiliser la copie :

{{step:ch17-switch-copy}}

`SWITCH DATAFILE 5 TO COPY` n'a rien copié du tout : il a changé une adresse dans le fichier de contrôle. Que le fichier fasse 50 Mo ou 2 To, c'est instantané. Il ne reste qu'à rejouer ce qui s'est passé depuis la copie :

{{step:ch17-bella-verif}}

La copie datait d'**avant** l'adoption de Bella, et Bella est bien adoptée : le journal a encore fait son travail.

::: question
Mais maintenant, je roule avec ma roue de secours. Et si elle crève ?
:::

Excellent réflexe ! Refaites-vous vite une copie. Le plus élégant est de la faire à l'emplacement d'origine, puis de basculer dans l'autre sens, à un moment calme :

{{step:ch17-retour}}

Regardez la fin de la sortie : l'ancien fichier, dans `/u02`, est maintenant enregistré comme une copie. Les deux fichiers ont simplement échangé leurs rôles, et vous avez de nouveau une roue de secours dans le coffre.

::: info
Cette copie, on peut la garder presque à jour avec les sauvegardes incrémentales du chapitre 11 : `BACKUP INCREMENTAL LEVEL 1 FOR RECOVER OF COPY`, suivi de `RECOVER COPY OF DATABASE`, y applique chaque nuit les seuls blocs modifiés. Le jour de l'accident, il n'y a presque plus rien à rejouer. C'est la stratégie préférée des grosses bases pressées.
:::

### Le fichier qu'on n'a jamais sauvegardé

Voici un cas qui donne des sueurs froides. Ce midi, vous créez un tablespace pour suivre les soins des animaux. La première ligne est pour Gribouille, qui a eu son vaccin :

{{step:ch17-soins-creer}}

{{step:ch17-soins-accident}}

La prochaine sauvegarde est cette nuit. Il n'existe donc **aucune** sauvegarde de ce fichier. RMAN vous l'aurait dit, si vous le lui aviez demandé :

{{step:ch17-soins-besoin}}

::: question
Alors là, c'est fichu ?
:::

Tentons quand même notre recette, sans trop y croire :

{{step:ch17-soins-reparer}}

{{step:ch17-soins-verif}}

Gribouille est bien vacciné ! Que s'est-il passé ? Tout est dans cette ligne :

`creating datafile file number=8 name=…/soins01.dbf`

RMAN n'a rien trouvé à restaurer, alors il a **recréé** le fichier, vide, tel qu'il était à sa naissance : le fichier de contrôle connaît sa taille et sa date de création. Puis `RECOVER` a rejoué **toute** sa vie depuis le journal : la création de la table, l'insertion, tout.

::: remember
Tant que vous avez **tous les journaux** depuis la création d'un fichier, ce fichier n'est pas perdu, même sans aucune sauvegarde. Les journaux archivés ne sont pas un complément de la sauvegarde : ils en sont la moitié.
:::

::: warning
Ce n'est pas une raison pour s'en contenter. Rejouer un vaccin, c'est rapide ; rejouer trois mois d'activité, non. Et cela ne marche que si la création du fichier est postérieure au plus ancien journal conservé, et si le fichier de contrôle est toujours là. Après avoir ajouté un fichier, faites une sauvegarde.
:::

### Le fichier temporaire

Il reste un fichier dont nous n'avons jamais parlé, et que RMAN n'a jamais sauvegardé : `temp01.dbf`. C'est le brouillon d'Oracle, l'endroit où il pose les tris trop gros pour la mémoire. Rien de durable n'y est jamais écrit. S'il disparaît ?

{{step:ch17-temp-accident}}

{{step:ch17-temp-redemarrage}}

Aucune erreur. Le journal d'alerte raconte la suite :

{{step:ch17-temp-alerte}}

À l'ouverture, Oracle a vu que son brouillon manquait et en a pris un neuf. Voilà pourquoi RMAN ne s'en occupe pas : on ne sauvegarde pas une feuille de brouillon.

::: info
Pas envie de redémarrer ? Base ouverte, on ajoute un brouillon neuf et on retire l'ancien :
`ALTER TABLESPACE temp ADD TEMPFILE '…/temp02.dbf' SIZE 100M;` puis `ALTER TABLESPACE temp DROP TEMPFILE '…/temp01.dbf';`.
:::

### Exercice

Bernard a suivi vos conseils : il ne supprime plus qu'**un** fichier à la fois. Enfin, presque. Ce soir, il en manque deux : `users01.dbf` et `soins01.dbf`.

Préparez l'accident :

{{step:ch17-ex-accident}}

Puis, base ouverte du début à la fin :

1. trouvez, avec une seule requête, les fichiers perdus ;
2. réparez les deux avec **un seul** bloc `RUN` (indice : `RESTORE DATAFILE 4, 8;` est permis) ;
3. avant de regarder la sortie, devinez : lequel sera restauré, lequel sera recréé ? ;
4. prouvez que plus aucun fichier n'a de problème ;
5. faites ce qu'il aurait fallu faire dès midi.

#### Correction

{{step:ch17-ex-constat}}

{{step:ch17-ex-reparer}}

Le fichier 4 vient de la sauvegarde de ce matin. Le fichier 8, lui, n'a toujours pas été sauvegardé (nous l'avions réparé, pas sauvegardé !) : RMAN le recrée une deuxième fois. Le `RECOVER`, lui, s'occupe des deux en une seule passe sur les journaux.

{{step:ch17-ex-verif}}

`no rows selected` : la plus belle réponse que puisse donner `V$RECOVER_FILE`. Et pour finir, la sauvegarde que nous aurions dû faire à midi :

{{step:ch17-ex-sauvegarde}}

Les nouveaux emplacements, le nouveau tablespace : tout y est. La base est prête pour le chapitre suivant. Et c'est tant mieux, parce que cette fois, nous n'allons pas perdre un fichier. Nous allons les perdre **tous**.

::: summary
- Premier réflexe devant un fichier perdu : **`V$RECOVER_FILE`**. `FILE NOT FOUND` dans la colonne `ERROR` veut dire disparu ; une colonne vide, simplement en retard.
- Base ouverte, un fichier ordinaire se répare en quatre temps : **`OFFLINE`, `RESTORE`, `RECOVER`, `ONLINE`**. Le reste de la base continue de travailler.
- Oublier l'`OFFLINE` donne `ORA-19573` : RMAN ne réécrit pas un fichier en service.
- **`SYSTEM`** et le tablespace d'annulation ne se mettent pas hors ligne : `SHUTDOWN ABORT`, `STARTUP MOUNT`, puis on répare base montée.
- **`SET NEWNAME`** restaure à un autre endroit, **`SWITCH DATAFILE ALL`** met l'adresse à jour dans le fichier de contrôle.
- **`SWITCH DATAFILE n TO COPY`** met une copie image en service sans rien copier : c'est la réparation la plus rapide qui soit.
- Un fichier **jamais sauvegardé** est recréé vide par `RESTORE`, puis reconstruit par `RECOVER`, si tous les journaux depuis sa création existent encore.
- Un **fichier temporaire** perdu est recréé tout seul à l'ouverture.
:::
