## TP : une panne, un chronomètre, et vous

Voilà six chapitres que je vous tiens la main. Je casse, j'explique, vous réparez. C'est confortable, et c'est exactement ce que vous n'aurez pas un vrai jour de panne : personne ne vous dira « aujourd'hui, nous allons parler du fichier de contrôle ». Vous aurez un message d'erreur, un téléphone qui sonne, et Bernard, debout derrière vous, qui demande si c'est grave.

Ce chapitre vous met dans cette situation. Trois appels, du plus simple au plus terrible. Aucune commande nouvelle : vous savez déjà tout ce qu'il faut.

### Les règles du jeu

1. Pour chaque appel, je vous donne **ce qui est arrivé** au serveur, à taper dans le terminal sans trop réfléchir, puis **ce que l'on vous dit au téléphone**. Rien d'autre.
2. Dès que vous avez raccroché, lancez un chronomètre. Un vrai : votre téléphone fera l'affaire.
3. Réparez. Arrêtez le chronomètre quand la base est **ouverte** et que vous avez **vérifié** les données.
4. Des indices suivent chaque appel. Les prendre n'est pas tricher, mais notez-le à côté de votre temps.
5. La solution vient après. Lisez-la même si vous avez réussi : il y a souvent plusieurs chemins.

::: question
Et si je m'enfonce ? Si je casse tout en essayant de réparer ?
:::

Alors vous aurez appris quelque chose, et sans rien coûter au Refuge. Allez voir la solution, comprenez où votre chemin s'est écarté du sien, et reprenez. Mieux encore : cliquez sur **Enregistrer** (chapitre 2) **avant** chaque appel, et vous pourrez rejouer la panne autant de fois que vous voudrez. C'est le grand luxe d'un simulateur : ici, on a le droit de se tromper. Profitez-en.

### Cinq questions avant de toucher au clavier

Le pire ennemi, ce n'est pas la panne. C'est la première commande, tapée trop vite, qui transforme un petit problème en gros. Avant de réparer, un bon administrateur se pose toujours les cinq mêmes questions, dans cet ordre :

| La question | Où trouver la réponse |
|---|---|
| 1. Dans quel état est l'instance ? | `SELECT status FROM v$instance;` |
| 2. Qu'est-ce qui manque, **exactement** ? | le message d'erreur, le journal d'alerte, `V$RECOVER_FILE`, `ls` |
| 3. Qu'est-ce qui a **survécu** ? | `ls` encore : l'autre fichier de contrôle, les journaux, les sauvegardes |
| 4. Quel est le plus petit geste qui suffit ? | un bloc, un fichier, un tablespace, la base ? |
| 5. Qu'est-ce que je vais perdre ? | jusqu'où vont les journaux que j'ai encore |

Recopiez ce tableau sur une feuille, une vraie, en papier. Le jour où le serveur est tombé, le fichier `procedure.txt` qui était dessus est tombé avec.

::: remember
On ne répare pas ce que l'on n'a pas identifié. Trente secondes à regarder en font gagner trente minutes.
:::

### Premier appel : « Les photos ne s'affichent plus »

*Difficulté : facile. Temps accordé : 15 minutes.*

Il est 15 heures. Le Garage des Lilas vient de faire un don, que l'on enregistre :

{{step:ch22-a-don}}

Puis, dans la salle des machines, le second disque du serveur rend l'âme. Tapez ceci, et oubliez-le aussitôt :

{{step:ch22-a-panne}}

Votre téléphone sonne. C'est Bernard : « Je n'ai touché à rien, mais les photos des animaux ne s'affichent plus. Et maintenant plus rien ne marche. C'est grave ? »

**Chronomètre !**

::: info
**Indice 1.** Deux fichiers habitaient ce disque, pas un seul. Oracle ne vous parlera que du premier qui le gêne.

**Indice 2.** L'un des deux a un jumeau, en parfaite santé, sur l'autre disque.
:::

#### Une solution

On commence par regarder. Bernard dit « plus rien ne marche » : voyons cela.

{{step:ch22-a-constat}}

La première requête répond encore, puis l'instance s'effondre sous nos yeux : `ORA-03113`, la connexion est coupée. Une instance qui meurt toute seule, c'est presque toujours un fichier **vital** qui manque. Essayons de la relancer :

{{step:ch22-a-startup}}

`ORA-00205` : vous le reconnaissez, c'est le chapitre 20. Le fichier de contrôle. Lequel des deux ? Le message nous envoie au journal d'alerte :

{{step:ch22-a-alerte}}

`control02.ctl`, sur `/u02`. Avant de courir chercher une sauvegarde, la question 3 : qu'est-ce qui a survécu ?

{{step:ch22-a-copie}}

Le disque est vide, mais `control01.ctl` est là. Une copie suffit : le fichier de contrôle est réparé, il est à jour, et l'on n'a rien restauré.

Deuxième marche, la montée, puis l'ouverture :

{{step:ch22-a-seconde}}

Et voilà le piège de cet appel. **Une panne peut en cacher une autre.** Le fichier de contrôle manquait, donc Oracle n'est jamais allé jusqu'aux fichiers de données. Maintenant qu'il y arrive, il découvre que `photos01.dbf` manque aussi. Celui-là n'a pas de jumeau, c'est un travail pour RMAN :

{{step:ch22-a-rman}}

Un seul fichier restauré, pas toute la base. Et la vérification, sans laquelle on n'arrête pas le chronomètre :

{{step:ch22-a-verif}}

3310 dons : celui du Garage des Lilas est là. Rien n'est perdu, et `V$RECOVER_FILE` est vide.

::: warning
Le disque de `/u02` était mort. Dans notre lab, il est revenu tout de suite, vide et en bonne santé. En vrai, il faudrait d'abord le remplacer, ou bien restaurer ailleurs avec `SET NEWNAME` (chapitre 17) et retirer `control02.ctl` du paramètre `CONTROL_FILES`.
:::

### Deuxième appel : « J'ai fait un peu de ménage »

*Difficulté : moyenne. Temps accordé : 20 minutes.*

Une heure plus tard. Un nouveau don, et une sauvegarde des journaux archivés, comme on le fait de temps en temps en cours de journée :

{{step:ch22-b-don}}

{{step:ch22-b-journaux}}

Bernard a reçu un message : le disque de la base est plein à 80 %. Bernard est serviable. Bernard a le mot de passe d'`oracle`, et il faudra vraiment que l'on en reparle.

{{step:ch22-b-panne}}

Le téléphone : « C'est moi. J'ai libéré plein de place ! J'ai supprimé les vieux fichiers qui ne servaient à rien, ceux avec des numéros. Et deux autres, je ne sais plus lesquels. Par contre, la fiche de Filou ne s'ouvre plus. »

**Chronomètre !** Et une contrainte de plus : la secrétaire est en train de travailler. **Interdiction d'arrêter la base.**

::: info
**Indice 1.** La vue `V$DATAFILE_HEADER` va relire l'en-tête de chaque fichier. Elle sait tout de suite lesquels ne répondent plus.

**Indice 2.** Un fichier qui n'appartient ni à `SYSTEM` ni à l'annulation peut être mis hors ligne pendant que le reste travaille.

**Indice 3.** Vous vous inquiétez pour les journaux archivés ? Demandez-vous où il en existe une autre copie, et qui sait aller la chercher.
:::

#### Une solution

Question 1, question 2 :

{{step:ch22-b-constat}}

L'instance est `OPEN`. Il manque **deux** fichiers, le 5 et le 8. La panne signalée par Bernard n'en aurait révélé qu'un : c'est pour cela qu'on interroge la vue au lieu de se fier au message d'erreur.

On les met hors ligne, on les répare, on les remet en ligne. La secrétaire ne s'arrête pas de travailler :

{{step:ch22-b-offline}}

{{step:ch22-b-rman}}

::: question
Mais Bernard avait effacé **tous** les journaux archivés ! Comment `RECOVER` a-t-il pu les rejouer ?
:::

Relisez la sortie du `RECOVER`. Il lui fallait un journal qui n'était plus sur le disque. Il a cherché dans son catalogue, l'a trouvé **dans une sauvegarde**, l'en a sorti, et l'a rejoué. Vous n'avez rien eu à demander. Quant aux journaux les plus récents, ils étaient encore dans les redo logs en ligne, que Bernard n'a pas trouvés.

Cette sauvegarde-là, c'est la vôtre : celle que vous avez lancée à la fin du chapitre 21, avec `PLUS ARCHIVELOG`. Deux mots de plus, et Bernard peut effacer ce qu'il veut.

{{step:ch22-b-verif}}

3311 dons. Chronomètre !

#### Le ménage après le ménage

La base est réparée, mais l'histoire n'est pas finie. Après un incident, on refait toujours une sauvegarde. Essayez :

{{step:ch22-b-06059}}

`RMAN-06059`. Vous rencontrerez ce message, je vous le promets : c'est ce qui arrive **chaque fois** que quelqu'un efface des journaux archivés à la main. Pour RMAN, ces journaux existent, son catalogue le dit. Il ne les trouve pas, et il refuse de faire comme si de rien n'était : un journal qui manque, c'est un trou dans l'histoire de la base.

::: warning
Remarquez ce que cela veut dire pour les nuits à venir. La sauvegarde de 2 h 30 aurait échoué, elle aussi. Et la suivante. Et toutes les autres, jusqu'à ce que quelqu'un lise le journal. Bernard a libéré quelques mégaoctets, et supprimé les sauvegardes du Refuge.
:::

La cure, vous la connaissez depuis le chapitre 13 : on demande à RMAN de confronter son catalogue à la réalité, puis d'oublier ce qui n'existe plus.

{{step:ch22-b-crosscheck}}

Et cette fois :

{{step:ch22-b-sauvegarde}}

::: info
Il existe une clause `SKIP INACCESSIBLE`, qui saute les fichiers introuvables avec un simple avertissement (`RMAN-06061`). Elle dépanne, une fois. Ne la mettez **jamais** dans un script de nuit : elle ferait taire l'alarme que vous venez d'entendre.
:::

La bonne façon de faire de la place, celle que Bernard aurait dû utiliser, c'est `DELETE ARCHIVELOG`, ou `BACKUP … DELETE INPUT` : RMAN efface alors lui-même les fichiers, et il le sait.

### Troisième appel : « Il y a eu de la fumée »

*Difficulté : redoutable. Temps accordé : 45 minutes.*

Il est 18 heures. Un donateur anonyme vient de laisser mille euros :

{{step:ch22-c-don}}

Puis le serveur grille. Pas un disque : tout. On vous en a remis un autre, avec Oracle installé et des disques vides. Il ne reste **que** le partage `/sauvegardes`, parce qu'il est sur une autre machine :

{{step:ch22-c-panne}}

Au téléphone, cette fois, c'est la présidente. Sa voix est très calme, ce qui n'est pas bon signe. « Il y a eu de la fumée. Bernard n'y est pour rien. Dites-moi deux choses : quand est-ce que ça remarche, et qu'est-ce qu'on a perdu ? »

**Chronomètre !**

::: info
**Indice 1.** Remontez les trois marches dans l'ordre : ce qu'il faut pour `NOMOUNT`, puis pour `MOUNT`, puis pour `OPEN`.

**Indice 2.** Sans fichier de contrôle, RMAN ne sait pas de quelle base on parle. Le numéro est écrit dans le nom de certains fichiers de `/sauvegardes`.

**Indice 3.** Le `RECOVER` va se terminer par une erreur. Lisez-la jusqu'au bout avant de paniquer : que lui manque-t-il, et ce journal existe-t-il encore quelque part ?
:::

#### Une solution

Le constat est rapide :

{{step:ch22-c-constat}}

Même le SPFILE a disparu. Il nous faut le DBID ; les autobackups le portent dans leur nom :

{{step:ch22-c-dbid}}

**Première marche** : une instance de fortune, le SPFILE, puis la vraie instance (chapitre 20).

{{step:ch22-c-spfile}}

**Deuxième marche** : le fichier de contrôle, et avec lui toute la mémoire de RMAN. La base est montée ; on enchaîne sur la restauration de tous les fichiers.

{{step:ch22-c-controle}}

**Troisième marche** : rejouer les journaux.

{{step:ch22-c-recover}}

::: question
Une erreur ! J'ai raté quelque chose ?
:::

Non. Relisez-la calmement : `media recovery requesting unknown archived log`. Oracle a rejoué tous les journaux qu'il a trouvés, jusqu'au dernier. Puis il a demandé le suivant, parce qu'il ne sait pas où l'histoire s'arrête. Ce journal suivant n'a jamais été sauvegardé : il était dans les redo logs en ligne, sur le disque qui a brûlé.

Ce n'est donc pas un échec, c'est **la fin de la pellicule**. Et l'on sait précisément à quelle heure elle s'arrête :

{{step:ch22-c-fin}}

La première colonne est la fin du dernier journal sauvegardé. La seconde, l'heure qu'il est. Entre les deux, tout ce qui a été saisi est perdu. Il n'y a rien d'autre à rejouer ; on ouvre, en commençant une nouvelle histoire :

{{step:ch22-c-ouvrir}}

{{step:ch22-c-verif}}

Le Garage des Lilas est là, la fleuriste aussi. Le don anonyme de mille euros, lui, n'a jamais existé.

::: warning
N'utilisez jamais `OPEN RESETLOGS` par réflexe après une erreur de `RECOVER`. Vérifiez **d'abord** que le journal réclamé est introuvable : s'il traîne sur un autre disque, un `CATALOG START WITH` (chapitre 20) le fera connaître à RMAN, et vous ne perdrez rien. Après le `RESETLOGS`, il est trop tard pour changer d'avis à bon compte.
:::

Et, comme après chaque `RESETLOGS`, une sauvegarde neuve. Attention : la mémoire de RMAN est celle d'**avant** l'incendie. Il croit encore aux journaux archivés qui ont brûlé, et vous savez maintenant ce que cela provoque. On lui fait d'abord constater les dégâts :

{{step:ch22-c-sauvegarde}}

### Le débriefing

La présidente avait deux questions. Nous pouvons y répondre, avec des chiffres.

**Quand est-ce que ça remarche ?** Demandons à RMAN combien de temps ont pris nos réparations de l'après-midi :

{{step:ch22-duree}}

La machine a travaillé une vingtaine de secondes au pire : notre base est toute petite. (Le dernier `RECOVER` est marqué `FAILED`, et vous savez pourquoi : c'est la fin de la pellicule.) Regardez maintenant votre chronomètre. La différence, c'est **vous** : le temps de comprendre, de chercher la bonne commande, de relire le chapitre 20. C'est cette part-là que l'entraînement fait fondre. Refaites le troisième appel demain, sans le livre : vous diviserez votre temps par trois.

**Qu'est-ce qu'on a perdu ?** Un peu plus de deux heures de saisie, dont un don de mille euros. Au chapitre 1, la présidente voulait un RPO de zéro. Et jusqu'à cet après-midi, nous avions toujours tenu parole. Que s'est-il passé ?

| La panne | Ce qui a survécu | Perdu |
|---|---|---|
| Un disque de données | journaux archivés et redo logs en ligne | rien |
| Des fichiers et tous les journaux archivés | redo logs en ligne, sauvegardes | rien |
| Tout le serveur | les sauvegardes | tout ce qui suit la **dernière sauvegarde des journaux** |

::: remember
Quand le serveur entier disparaît, votre RPO est l'âge de la dernière sauvegarde de journaux archivés rangée **ailleurs**.
:::

La conclusion s'impose : il faut les sauvegarder beaucoup plus souvent. Une fois par nuit ne suffit pas. Et cela ne coûte presque rien, car un journal archivé est petit, et on ne sauvegarde chacun qu'une fois.

### Exercice

La présidente accepte de perdre **une heure** de travail, pas davantage. Complétez l'automatisation du chapitre 14 :

1. écrivez un fichier de commandes `journaux.rman` qui sauvegarde les journaux archivés, mais seulement ceux qui ne l'ont pas déjà été ;
2. faites-le lancer par `sauvegarde.sh` à chaque heure pleine, de 8 h à 19 h, **sans perdre** les deux lignes déjà présentes dans la crontab ;
3. prouvez, une heure plus tard, que cela fonctionne.

#### Correction

`NOT BACKED UP 1 TIMES` (chapitre 8) fait le tri. Et pour ne rien perdre de la crontab, on la relit, on lui ajoute une ligne, et on réinstalle le tout :

{{step:ch22-ex-cron}}

`8-19` dans le champ des heures : toutes les heures de cet intervalle. Attendons 19 heures, puis allons voir le tableau de bord :

{{step:ch22-ex-preuve}}

Et l'heure jusqu'à laquelle le Refuge est maintenant couvert :

{{step:ch22-ex-couvert}}

::: question
Et si même une heure, c'est trop ?
:::

Alors les sauvegardes ne suffisent plus, si fréquentes soient-elles. Il faut que chaque journal parte vers une autre machine **au moment même** où il s'écrit. Cette machine s'appelle une base de secours, elle nous attend dans la dernière partie, et c'est `srv-secours` qui jouera le rôle.

### Ce que vous savez faire maintenant

Prenez une minute pour mesurer le chemin. Au début de cette partie, vous n'aviez jamais rien restauré. Voici la carte complète des pannes que vous savez réparer :

| Ce qui est perdu | Le geste | La base | Perte | Chapitre |
|---|---|---|---|---|
| L'instance (coupure de courant) | `STARTUP` | redémarre seule | aucune | 16 |
| Un fichier de données | `RESTORE` + `RECOVER DATAFILE` | ouverte | aucune | 17 |
| Tous les fichiers de données | `RESTORE` + `RECOVER DATABASE` | montée | aucune | 18 |
| Des données effacées par erreur | `SET UNTIL`, puis `RESTORE` + `RECOVER DATABASE` | montée | ce qui suit l'instant choisi | 19 |
| Un fichier de contrôle sur deux | `cp` du jumeau | arrêtée | aucune | 20 |
| Tous les fichiers de contrôle, le SPFILE | `RESTORE … FROM AUTOBACKUP` | montée | aucune | 20 |
| Un bloc | `RECOVER … BLOCK` | ouverte | aucune | 21 |
| Le serveur entier | tout cela, dans l'ordre | reconstruite | depuis la dernière sauvegarde des journaux | 22 |

::: summary
- Avant de réparer, **cinq questions** : quel état, qu'est-ce qui manque, qu'est-ce qui a survécu, quel est le plus petit geste, que vais-je perdre.
- **Une panne peut en cacher une autre** : Oracle s'arrête au premier fichier qui manque. `V$RECOVER_FILE` et `V$DATAFILE_HEADER` les montrent tous.
- `RECOVER` va chercher **tout seul** les journaux archivés dans les sauvegardes.
- **`RMAN-06059`** : un journal archivé a été effacé à la main, et plus aucune sauvegarde de journaux ne passe. `CROSSCHECK ARCHIVELOG ALL`, `DELETE EXPIRED ARCHIVELOG ALL`, puis une sauvegarde.
- **`RMAN-06054`** après la perte du serveur n'est pas un échec : c'est la fin des journaux connus. On vérifie que le journal réclamé n'existe plus, puis `OPEN RESETLOGS`.
- Si tout le serveur brûle, le **RPO** est l'âge de la dernière sauvegarde de journaux rangée ailleurs. Une sauvegarde des journaux **toutes les heures** coûte peu et change tout.
- On ne connaît son RTO qu'en s'entraînant, chronomètre en main.
:::
