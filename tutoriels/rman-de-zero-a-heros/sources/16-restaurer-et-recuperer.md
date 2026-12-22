# Partie 3 : Restaurer et récupérer {.part}

::: part-intro
Nous y voilà. Quinze chapitres à mettre des sauvegardes de côté, et pas une seule fois nous n'en avons eu besoin. C'est terminé : dans cette partie, nous allons casser la base du Refuge, exprès, de toutes les façons possibles. Un fichier effacé, puis tous. Le fichier de contrôle disparu. Un bloc abîmé au milieu d'une table. Une présidente qui supprime tous les dons un lundi matin. Et à chaque fois, nous remettrons tout en place.

Ne vous contentez pas de lire. Tapez les commandes, regardez la base tomber, relevez-la. Le jour où ça arrivera pour de vrai, vos doigts sauront quoi faire, et c'est ce jour-là que ça compte.
:::

## Restaurer, puis récupérer

Avant de sortir le marteau, il faut comprendre ce qui se passe quand Oracle répare une base. Bonne nouvelle : il n'y a que **deux gestes**, `RESTORE` et `RECOVER`, et tout le reste de cette partie n'est qu'une façon de les combiner. Encore mieux : l'un des deux, Oracle le fait déjà tout seul, sans vous, à chaque fois qu'une coupure de courant frappe le serveur.

Commençons donc par couper le courant.

### Une coupure de courant

Voici où en est le Refuge ce lundi matin : les animaux qui cherchent encore une famille, et le total des dons.

{{step:ch16-avant}}

Demandons un point de reprise. Vous vous en souvenez (chapitre 3) : à ce moment-là, Oracle écrit dans les fichiers de données tout ce qui n'était encore qu'en mémoire, et note le SCN dans l'en-tête de chaque fichier.

{{step:ch16-checkpoint}}

Et maintenant, une session SQL\*Plus un peu mouvementée. Filou, le furet, trouve enfin une famille : on enregistre l'adoption, on valide avec `COMMIT`. Dans la foulée, une fausse manœuvre : `DELETE FROM refuge.dons`, sans `WHERE`. Tous les dons, d'un coup. Et avant que quiconque ait eu le temps de taper `COMMIT` ou `ROLLBACK`, le courant saute.

Pour couper le courant sans se lever, il y a `SHUTDOWN ABORT` : l'instance meurt sur place, sans rien ranger.

{{step:ch16-coupure}}

::: warning
Sur une vraie base, `SHUTDOWN ABORT` n'est pas une façon normale d'éteindre : c'est le bouton rouge, à garder pour les cas où `SHUTDOWN IMMEDIATE` ne répond plus. Ici, c'est exactement l'effet recherché.
:::

Deux choses étaient dans la nature au moment de la coupure :

- l'adoption de Filou, **validée**, mais dont le bloc modifié n'était peut-être encore qu'en mémoire ;
- la suppression des dons, **jamais validée**, dont une partie avait peut-être déjà été écrite sur le disque.

Autrement dit, les fichiers de données sont peut-être en retard sur un point, et en avance sur un autre. Allons voir, en montant la base sans l'ouvrir :

{{step:ch16-monter}}

### Lire l'état des fichiers

Deux vues se ressemblent, et c'est justement leur **différence** qui est intéressante :

- **`V$DATAFILE`** dit ce que le **fichier de contrôle** sait de chaque fichier : où il devrait en être ;
- **`V$DATAFILE_HEADER`** va lire l'**en-tête du fichier lui-même**, sur le disque : où il en est vraiment.

{{step:ch16-entetes}}

Pour l'instant, les deux vues sont d'accord sur `CHECKPOINT_CHANGE#`, le SCN du dernier point de reprise. (Le fichier 6 a un SCN plus ancien : c'est celui du tablespace en lecture seule, figé depuis le chapitre 9.) Mais deux colonnes trahissent la coupure :

- `FUZZY` vaut `YES` (« flou ») : le fichier était ouvert en écriture quand tout s'est arrêté, et rien ne garantit que ses blocs datent tous du même instant ;
- `LAST_CHANGE#` est vide : Oracle note là le SCN de fin quand il ferme un fichier proprement. Vide veut dire « personne ne l'a refermé ».

C'est à cela qu'Oracle reconnaît une base arrêtée brutalement. Après un `SHUTDOWN IMMEDIATE`, `FUZZY` vaudrait `NO`, et `LAST_CHANGE#` serait égal à `CHECKPOINT_CHANGE#`.

### Oracle se répare tout seul

Ouvrons la base, comme si de rien n'était :

{{step:ch16-ouvrir}}

{{step:ch16-apres}}

Filou est bien adopté, et les 3 305 dons sont toujours là. Rien de ce qui était validé n'est perdu, rien de ce qui ne l'était pas n'est resté. Et vous n'avez **rien** fait d'autre que d'ouvrir la base.

::: question
Mais alors, qui a remis les choses en ordre ?
:::

Oracle, pendant les quelques instants où vous attendiez `Database altered.`. Il a tout noté dans le **journal d'alerte**, le carnet de bord de l'instance, que nous retrouverons souvent dans cette partie :

{{step:ch16-alerte}}

C'est une **récupération après incident** (*crash recovery*). Elle se fait en deux temps :

1. **on rejoue** (*roll forward*). Oracle repart du dernier point de reprise et relit le journal en ligne (`Recovery of Online Redo Log`) jusqu'à la dernière ligne. Il refait toutes les modifications, *toutes*, validées ou pas. À la fin, les fichiers sont exactement dans l'état où ils étaient, mémoire comprise, à la seconde de la coupure ;
2. **on annule** (*roll back*). Dans cet état, il reste des transactions que personne n'avait validées. Oracle les défait, grâce aux anciennes valeurs gardées dans le tablespace d'annulation (`undotbs01.dbf`).

Souvenez-vous du chapitre 4 : un `COMMIT` n'est confirmé qu'une fois le journal écrit sur le disque. Toute la magie vient de là. Les fichiers de données peuvent être en retard autant qu'ils veulent : tant que le journal est là, on sait refaire le chemin.

### Et si le fichier venait d'une sauvegarde ?

Voici l'idée la plus importante de cette partie, alors prenons notre temps.

Un fichier restauré depuis une sauvegarde de ce matin, qu'est-ce que c'est ? Un fichier **en retard**. Il ne connaît pas les modifications faites depuis. Mais ces modifications sont dans le journal… donc on sait refaire le chemin. C'est exactement la même opération qu'après une coupure de courant, en plus long : au lieu de repartir du dernier point de reprise, on repart de la sauvegarde ; au lieu de relire la fin du journal en ligne, on relit d'abord les **journaux archivés**.

Vérifions-le. D'abord, faisons vivre un peu la base après la sauvegarde de ce matin. Coco, le perroquet, est adopté à son tour, et l'activité de la journée remplit quelques journaux :

{{step:ch16-journee}}

Puis arrêtons la base proprement, montons-la, et remplaçons le fichier du Refuge par celui de la sauvegarde, alors que rien n'est cassé :

{{step:ch16-arret-propre}}

{{step:ch16-restore}}

`RESTORE` a remis en place le fichier `refuge01.dbf` **tel qu'il était dans la sauvegarde**. Demandons maintenant aux en-têtes où en est chacun :

{{step:ch16-entetes-restaure}}

Le fichier 5 est resté en arrière : son SCN est plus petit que celui des autres. La colonne `RECOVER` le dit en un mot : ce fichier-là a besoin d'être récupéré.

Plutôt que de comparer des SCN à l'œil, on interroge deux vues faites pour ça. **`V$RECOVER_FILE`** ne montre que les fichiers à récupérer, avec le SCN d'où il faut repartir (`CHANGE#`) :

{{step:ch16-recover-file}}

Et **`V$RECOVERY_LOG`** répond à la question suivante : quels journaux archivés faudra-t-il ?

{{step:ch16-recovery-log}}

Trois journaux. Pourtant, nous avons changé de journal quatre fois. Où sont les autres ? Regardez les journaux en ligne :

{{step:ch16-groupes}}

Les journaux 35, 36 et 37 sont encore dans les groupes en ligne, sur le disque, prêts à être relus. Oracle n'a donc besoin des archives que pour ce qui n'est **plus** en ligne.

Que se passe-t-il si on tente d'ouvrir quand même ?

{{step:ch16-ouvrir-refus}}

::: error
`ORA-01113: file 5 needs media recovery` : le fichier est présent, il est sain, mais il est en retard. Oracle refuse d'ouvrir une base dont un fichier vit dans le passé : le Refuge aurait des adoptions sans les animaux correspondants, des index qui pointent vers des lignes absentes… Ce message veut dire une seule chose : « il manque un `RECOVER` ».
:::

Faisons-lui plaisir :

{{step:ch16-recover}}

Lisez la sortie dans l'ordre, tout y est :

- RMAN fait l'inventaire des journaux nécessaires. Quatre sont déjà sur le disque (`is already on disk`) ;
- le journal 32 n'y est plus : la sauvegarde de ce matin l'a emporté, puis effacé (`DELETE INPUT`, chapitre 8). RMAN va le rechercher tout seul dans la sauvegarde ;
- il applique les trois journaux archivés que `V$RECOVERY_LOG` nous avait annoncés, puis la suite depuis les journaux en ligne, sans prendre la peine de le dire ;
- `media recovery complete`.

{{step:ch16-ouvrir-ok}}

La base s'ouvre, et Coco n'est plus dans la liste des animaux à adopter. Cette adoption n'était **pas** dans la sauvegarde : c'est le journal qui l'a rendue.

::: remember
**`RESTORE`** remet en place un fichier de la sauvegarde : il ramène le passé. **`RECOVER`** rejoue les journaux par-dessus : il ramène au présent. L'un sans l'autre ne sert (presque) à rien.
:::

### Trois récupérations, un seul principe

Rejouer le journal, c'est toujours la même mécanique. Seul change le point de départ, et le point d'arrivée :

| Récupération | On part de… | On va jusqu'à… | Qui la lance ? |
|---|---|---|---|
| **après incident** (*crash recovery*) | le dernier point de reprise | la dernière ligne du journal | Oracle, tout seul, à l'ouverture |
| **complète** (*media recovery*) | un fichier restauré | la dernière ligne du journal | vous, avec `RECOVER` |
| **incomplète** (*point-in-time*) | une base entière restaurée | un instant choisi dans le passé | vous, avec `UNTIL` |

La première ne demande aucune sauvegarde, mais elle a besoin des fichiers : si l'un d'eux a disparu, il n'y a plus rien sur quoi rejouer le journal. La deuxième ne perd **aucune** donnée validée, à condition d'avoir la sauvegarde *et* tous les journaux depuis. C'est elle que nous pratiquerons dans les deux prochains chapitres. La troisième sacrifie volontairement tout ce qui s'est passé après l'instant choisi : c'est la machine à remonter le temps du chapitre 19.

::: question
Et si un journal archivé manque au milieu ?
:::

Alors la chaîne est rompue, et la récupération s'arrête juste avant le trou. On ne peut pas sauter une étape : impossible de rejouer mardi si on a perdu lundi soir. Voilà pourquoi nous avons passé un chapitre entier à protéger les journaux archivés, et pourquoi `CROSSCHECK ARCHIVELOG ALL` mérite sa place dans vos vérifications.

### Les vues du dépanneur

Voici votre trousse à outils pour toute cette partie. Six questions, à poser à la base **montée** (ces vues lisent le fichier de contrôle et les en-têtes : pas besoin que la base soit ouverte).

| La question | La vue |
|---|---|
| Quels fichiers ont un problème, et lequel ? | **`V$RECOVER_FILE`** |
| Où en est vraiment chaque fichier, sur le disque ? | **`V$DATAFILE_HEADER`** |
| Où chaque fichier devrait-il en être ? | **`V$DATAFILE`** |
| De quels journaux archivés aurai-je besoin ? | **`V$RECOVERY_LOG`** |
| Quels journaux sont encore en ligne ? | **`V$LOG`** |
| Où en est la récupération en cours, ou la dernière ? | **`V$RECOVERY_PROGRESS`** |

La dernière prend tout son intérêt quand la récupération dure une heure, et que quelqu'un, derrière vous, demande toutes les cinq minutes si c'est bientôt fini. Sur la nôtre, terminée en une seconde, elle garde simplement une trace :

{{step:ch16-progress}}

### Exercice

Il existe un moyen simple de mettre un fichier « en retard » sans rien restaurer : le mettre hors ligne pendant que le reste de la base continue. À vous de jouer, base **ouverte** :

1. mettez hors ligne le fichier 4 (`users01.dbf`), avec `ALTER DATABASE DATAFILE 4 OFFLINE;` ;
2. regardez ce qu'en disent `V$DATAFILE` et `V$RECOVER_FILE` ;
3. essayez de le remettre en ligne. Que manque-t-il ? ;
4. réparez, sans RMAN ni sauvegarde. Aviez-vous besoin d'un `RESTORE` ?

#### Correction

{{step:ch16-ex-offline}}

Le statut du fichier est `RECOVER` : il est sorti du jeu sans qu'on lui laisse le temps de se mettre à jour, et il faudra le récupérer avant de le rappeler. `V$RECOVER_FILE` dit la même chose, avec le SCN d'où repartir.

{{step:ch16-ex-online}}

Notre ami `ORA-01113`. Le fichier n'a pas été perdu, il est même intact : il lui manque seulement les dernières minutes. Pas besoin de `RESTORE`, donc : un `RECOVER` suffit, et SQL\*Plus sait aussi le faire.

{{step:ch16-ex-recover}}

La base est restée ouverte tout du long. Retenez bien ce détail : on peut récupérer un fichier pendant que tout le monde travaille sur les autres. C'est exactement ce que nous allons faire au chapitre suivant… mais cette fois, le fichier aura vraiment disparu.

::: summary
- **`RESTORE`** remet en place un fichier tel qu'il était dans la sauvegarde ; **`RECOVER`** rejoue les journaux pour le ramener au présent.
- Après une coupure (`SHUTDOWN ABORT`), Oracle fait seul la **récupération après incident** à l'ouverture : il **rejoue** tout le journal depuis le dernier point de reprise, puis **annule** ce qui n'était pas validé. Le journal d'alerte raconte l'opération.
- Un fichier restauré n'est qu'un fichier en retard : la **récupération complète** suit le même principe, en repartant de la sauvegarde et en relisant les journaux archivés puis les journaux en ligne.
- **`ORA-01113: file n needs media recovery`** : le fichier est là, mais en retard. Il manque un `RECOVER`.
- **`V$DATAFILE`** dit ce que croit le fichier de contrôle, **`V$DATAFILE_HEADER`** ce que contient vraiment le fichier. `FUZZY` à `YES` et `LAST_CHANGE#` vide, base montée : la base n'a pas été fermée proprement.
- **`V$RECOVER_FILE`** liste les fichiers à récupérer, **`V$RECOVERY_LOG`** les journaux archivés nécessaires, **`V$RECOVERY_PROGRESS`** l'avancement.
- RMAN va chercher tout seul dans les sauvegardes les journaux archivés qui ne sont plus sur le disque.
- Un journal manquant au milieu de la chaîne arrête la récupération : on ne rejoue pas mardi sans lundi.
:::
