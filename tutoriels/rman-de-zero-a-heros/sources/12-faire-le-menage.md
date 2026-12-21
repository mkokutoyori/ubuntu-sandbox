## Faire le ménage : la politique de conservation

Depuis le chapitre 5, le Refuge n'a jamais rien effacé. Chaque sauvegarde complète, chaque copie, chaque niveau 0 et chaque niveau 1 est toujours là, sur `srv-sauv`. Allons voir l'état du disque :

{{step:ch12-disque}}

83 fichiers et 13 Go, en une poignée de chapitres. Au rythme d'une vraie entreprise, avec une sauvegarde par nuit, le disque serait plein en quelques semaines. Il faut faire le ménage.

La pire façon de le faire serait d'ouvrir le répertoire et de lancer un `rm` sur les fichiers qui ont l'air vieux. RMAN, lui, continuerait à croire qu'ils existent, et vous ne sauriez jamais si vous venez d'effacer la seule sauvegarde capable de remettre la base debout. La bonne façon, c'est de dire à RMAN **jusqu'où vous voulez pouvoir revenir en arrière**, et de le laisser calculer ce qui ne sert plus. C'est le rôle de la **politique de conservation** (*retention policy*).

### La politique actuelle

Nous l'avons croisée au chapitre 5 dans la sortie de `SHOW ALL`. Demandons-la seule :

{{step:ch12-politique}}

`REDUNDANCY 1`, et le commentaire `# default` nous rappelle que personne ne l'a choisie : c'est la valeur par défaut. Elle signifie : « garde **une** sauvegarde de chaque fichier ». Tout ce qui dépasse est dit **obsolète** : RMAN n'en a plus besoin pour restaurer la base.

### Ce qui est obsolète

RMAN ne supprime rien sans qu'on le lui demande. Avant d'effacer, on regarde avec `REPORT OBSOLETE` :

{{step:ch12-obsolete}}

La liste est longue : presque tout ce que nous avons fait depuis le début du livre. Chaque jeu de sauvegarde occupe deux lignes, une ligne `Backup Set` avec sa clé, puis une ligne `Backup Piece` par pièce, avec le nom du fichier. Cherchez aussi, au milieu de la liste, la ligne `Datafile Copy` : c'est la copie de `refuge_data` faite au chapitre 10. Une copie n'est pas un jeu, elle n'a pas de pièce, d'où son type à part.

Le plus instructif, c'est ce qui **manque** dans la liste. Cinq jeux n'y sont pas :

- **89**, le niveau 0 `DIMANCHE` du chapitre 11, la sauvegarde la plus récente des fichiers 1 à 5 et 7 ;
- **71**, la sauvegarde compressée `ARCHIVES_2025` du chapitre 10 : le niveau 0 du dimanche a sauté le fichier 6, en lecture seule, donc 71 reste sa sauvegarde la plus récente ;
- **91**, le niveau 1 `MERCREDI` ;
- **92**, la dernière sauvegarde automatique du fichier de contrôle et du SPFILE ;
- **45**, la sauvegarde du SPFILE faite au chapitre 9.

Pour décider, RMAN applique une règle en deux temps :

1. pour chaque fichier de données, il garde les *n* sauvegardes **complètes ou de niveau 0** (ou copies) les plus récentes, *n* étant la redondance ; toute sauvegarde plus ancienne de ce fichier est obsolète. Un jeu qui contient plusieurs fichiers n'est obsolète que lorsque **tous** ses fichiers le sont ;
2. les **niveaux 1** et les **journaux archivés** ne comptent pas dans ce calcul. RMAN les garde tant qu'ils peuvent encore s'appliquer à une sauvegarde conservée, c'est-à-dire tant qu'ils sont plus récents qu'elle ; plus vieux, ils deviennent obsolètes.

Le fichier de contrôle suit la même règle que les fichiers de données : avec `REDUNDANCY 1`, seule sa sauvegarde la plus récente, 92, est gardée.

::: question
Le niveau 1 du mercredi est plus récent que le niveau 0 du dimanche. Pourquoi RMAN ne garde-t-il pas seulement le mercredi ?
:::

Parce qu'un niveau 1 ne contient que les blocs qui ont changé depuis son parent. Seul, il ne permet de rien restaurer : il faut d'abord remettre le niveau 0, puis appliquer le niveau 1 par-dessus. C'est pourquoi la règle ne compte que les sauvegardes complètes, de niveau 0 ou les copies : ce sont les seules qui peuvent servir de point de départ. Le niveau 1 du mercredi est gardé parce qu'il s'applique au dimanche. À l'inverse, le jeu 87, le niveau 1 du chapitre 11 pris *avant* le dimanche, est dans la liste : il ne s'applique plus à rien de ce qu'on garde.

### Compter en jours plutôt qu'en sauvegardes

La redondance compte des sauvegardes, pas du temps. Faites trois sauvegardes complètes dans la même matinée avec `REDUNDANCY 1`, et les deux premières deviennent obsolètes : vous ne pouvez plus revenir avant la dernière, même si elle date d'il y a dix minutes.

Or la question que se pose le responsable du Refuge n'est pas « combien de sauvegardes ? », c'est « jusqu'à quand puis-je revenir en arrière ? ». Si un bénévole efface les dons du mois par erreur et qu'on ne s'en aperçoit que six jours plus tard, il faut pouvoir remettre la base dans l'état d'avant l'erreur. C'est ce que dit la **fenêtre de restauration** (*recovery window*) :

{{step:ch12-fenetre}}

Avec une fenêtre de 7 jours, RMAN garde de quoi remettre la base dans l'état où elle était à **n'importe quel instant** des 7 derniers jours. Pour cela, il lui faut, pour chaque fichier, une sauvegarde faite **avant** le début de la fenêtre (sinon, impossible de reconstruire le fichier tel qu'il était il y a 7 jours), puis tout ce qui suit : les niveaux 1 et les journaux archivés pour avancer jusqu'à l'instant voulu. Cette sauvegarde d'avant la fenêtre, la plus récente de toutes celles qui sont plus vieilles que 7 jours, est l'**ancre** du fichier. Tout ce qui est plus ancien que l'ancre est obsolète.

Que dit RMAN avec cette nouvelle règle ?

{{step:ch12-fenetre-obsolete}}

Plus rien n'est obsolète ! Toutes nos sauvegardes datent d'aujourd'hui : aucune n'est antérieure au début de la fenêtre, aucun fichier n'a d'ancre, et RMAN garde donc tout. `REPORT NEED BACKUP` confirme qu'il nous manque quelque chose :

{{step:ch12-fenetre-besoin}}

Les sept fichiers sont listés : aucun n'a de sauvegarde assez ancienne pour remonter 7 jours en arrière. Ce n'est pas grave, et c'est logique : on ne peut pas revenir à un instant antérieur à sa toute première sauvegarde. Le problème se réglera de lui-même avec le temps.

### Faire passer le temps

Encore faut-il que le temps passe. Dans le laboratoire, nous allons tricher : avancer l'horloge de `srv-ora` de quinze jours, en root.

{{step:ch12-quinze-jours}}

::: warning
Ne faites **jamais** cela sur un vrai serveur. La base, les tâches planifiées, les journaux du système, les certificats et l'authentification réseau se fient tous à l'horloge ; l'avancer de quinze jours dérègle tout cela d'un coup. Ici, c'est un simulateur, et c'est le seul moyen de vivre deux semaines en cinq secondes.
:::

La base voit bien la nouvelle date :

{{step:ch12-sysdate}}

Et pour RMAN, nos sauvegardes ont maintenant quinze jours, toutes plus vieilles que le début de la fenêtre :

{{step:ch12-obsolete-fenetre}}

On retrouve la même liste qu'avec `REDUNDANCY 1`, et pour cause : l'ancre de chaque fichier est sa sauvegarde la plus récente d'avant la fenêtre, c'est-à-dire, ici, sa sauvegarde la plus récente tout court. 89 et 71 sont les ancres, 91 s'applique à 89, 92 est l'ancre du fichier de contrôle. Et `REPORT NEED BACKUP` n'a plus rien à signaler :

{{step:ch12-besoin-apres}}

### Supprimer : DELETE OBSOLETE

La commande qui fait le ménage reprend exactement la liste de `REPORT OBSOLETE`, et demande confirmation avant d'effacer quoi que ce soit. Répondons d'abord `NO`, pour voir :

{{step:ch12-supprimer-non}}

Rien n'a été supprimé. Cette fois, répondons `YES` :

{{step:ch12-supprimer}}

Pour chaque pièce, RMAN efface le fichier **et** sa ligne dans le fichier de contrôle : `deleted backup piece`, suivi du nom du fichier. La copie du chapitre 10 est supprimée de la même façon, avec les mots `deleted datafile copy`. Le bilan tient en une ligne : `Deleted 90 objects`. Côté `srv-sauv` :

{{step:ch12-disque-apres}}

De 13 Go à 1,4 Go, de 83 fichiers à 5. Et voici ce que RMAN a gardé :

{{step:ch12-reste}}

Exactement les cinq jeux qui manquaient à la liste.

::: info
`DELETE OBSOLETE` accepte, comme `REPORT OBSOLETE`, une autre règle que celle configurée, pour une fois : `DELETE OBSOLETE REDUNDANCY 2;` ou `DELETE OBSOLETE RECOVERY WINDOW OF 30 DAYS;`. Et dans un script, où personne n'est là pour répondre `YES`, on écrit `DELETE NOPROMPT OBSOLETE;`. Nous nous en servirons pour automatiser les sauvegardes, au chapitre 14.
:::

### Garder une sauvegarde hors des règles

Fin d'année : le trésorier du Refuge doit pouvoir consulter les comptes tels qu'ils sont aujourd'hui pendant toute une année, quoi qu'il arrive aux sauvegardes ordinaires. Avec une fenêtre de 7 jours, la sauvegarde de ce soir sera obsolète dans une semaine. Il nous faut une sauvegarde qui échappe à la politique de conservation : une **sauvegarde d'archivage**, faite avec l'option `KEEP`.

{{step:ch12-bilan}}

Plusieurs choses ont changé par rapport à une sauvegarde ordinaire :

- RMAN annonce tout de suite `backup will be obsolete on date`, la date que nous avons choisie, dans un an ;
- le fichier 6, en lecture seule, n'est **pas** sauté : une sauvegarde d'archivage doit pouvoir remettre la base debout à elle seule, l'optimisation ne s'y applique pas ;
- RMAN fait archiver le journal courant (`current log archived`) et sauvegarde les journaux archivés nécessaires pour rendre cette sauvegarde cohérente : c'est le sens de `archived logs required to recover from this backup will be backed up` ;
- il sauvegarde aussi le SPFILE et le fichier de contrôle, chacun dans son propre jeu.

Quatre jeux, le même tag, et tous dans `/sauvegardes`. `LIST BACKUP` affiche leur échéance :

{{step:ch12-bilan-liste}}

`Keep: BACKUP_LOGS` rappelle que les journaux nécessaires font partie de la sauvegarde, `Until` donne sa date d'échéance. D'ici là, aucune politique ne la rendra obsolète :

{{step:ch12-bilan-obsolete}}

Le jour de l'échéance passé, elle redeviendra une sauvegarde comme les autres, obsolète, et le prochain `DELETE OBSOLETE` l'emportera.

::: info
On peut aussi changer d'avis après coup : `CHANGE BACKUPSET 93 KEEP UNTIL TIME 'SYSDATE+730';` prolonge une sauvegarde existante, et `CHANGE BACKUPSET 93 NOKEEP;` la remet sous la politique de conservation.
:::

Et si l'on veut garder une sauvegarde **pour toujours** ?

{{step:ch12-pour-toujours}}

`KEEP FOREVER` est refusé : une sauvegarde éternelle doit être enregistrée ailleurs que dans le fichier de contrôle, dont les lignes les plus anciennes finissent par être recyclées. Il faut un **catalogue de restauration**, une petite base dédiée que nous installerons dans la quatrième partie.

### Exercice

Une semaine plus tard, le Refuge reprend son rythme :

1. faites le niveau 0 du dimanche, sur toute la base, avec le tag `DIMANCHE` ;
2. demandez à RMAN ce qui est obsolète. Avant de taper la commande, essayez de prévoir sa réponse ;
3. avancez l'horloge de `srv-ora` de huit jours ;
4. redemandez ce qui est obsolète, en essayant encore de prévoir ;
5. faites le ménage sans confirmation, puis vérifiez ce qui reste.

#### Correction

Le niveau 0 :

{{step:ch12-tp-dimanche}}

Le fichier 6 est encore sauté. Avec une fenêtre de restauration, sur disque, il suffit d'**une** sauvegarde identique pour que l'optimisation saute un fichier en lecture seule, même si cette sauvegarde est plus vieille que la fenêtre : la politique la gardera de toute façon, puisqu'elle en a besoin.

Ce qui est obsolète :

{{step:ch12-tp-obsolete}}

Rien. Le début de la fenêtre est sept jours en arrière, avant notre nouveau dimanche : 89 reste l'ancre des fichiers 1 à 5 et 7, 71 celle du fichier 6, et 91 s'applique à 89. Le nouveau niveau 0 est dans la fenêtre, il ne remplace encore rien.

Huit jours plus tard :

{{step:ch12-tp-huit-jours}}

{{step:ch12-tp-obsolete-2}}

Le nouveau dimanche est maintenant antérieur au début de la fenêtre : il devient l'ancre des fichiers 1 à 5 et 7. L'ancien dimanche, 89, plus vieux que l'ancre, est obsolète, et son niveau 1, 91, ne s'applique plus à rien de ce qu'on garde. Les anciennes sauvegardes automatiques du fichier de contrôle partent aussi. 71, lui, reste : c'est toujours la seule sauvegarde du fichier 6, donc son ancre. La sauvegarde du bilan n'apparaît pas : elle est hors des règles pour un an.

Le ménage :

{{step:ch12-tp-menage}}

{{step:ch12-tp-reste}}

Il reste le SPFILE du chapitre 9, la sauvegarde 71 du fichier 6, les quatre jeux du bilan, le nouveau dimanche et la dernière sauvegarde automatique : de quoi revenir à n'importe quel instant de la semaine écoulée, et aux comptes du bilan pendant un an.

::: summary
- La **politique de conservation** dit jusqu'où on veut pouvoir revenir en arrière ; `SHOW RETENTION POLICY` l'affiche, `CONFIGURE RETENTION POLICY TO …` la change.
- **`REDUNDANCY n`** garde, pour chaque fichier, les *n* sauvegardes complètes, de niveau 0 ou copies les plus récentes. **`RECOVERY WINDOW OF n DAYS`** garde de quoi revenir à n'importe quel instant des *n* derniers jours : pour chaque fichier, la dernière sauvegarde d'avant la fenêtre (l'ancre) et tout ce qui suit.
- Les **niveaux 1** et les **journaux archivés** ne comptent pas comme des sauvegardes : ils sont gardés tant qu'ils s'appliquent à une sauvegarde conservée.
- **`REPORT OBSOLETE`** liste ce qui ne sert plus, **`REPORT NEED BACKUP`** les fichiers qui manquent de sauvegardes, **`DELETE OBSOLETE`** efface les fichiers et leurs lignes dans le fichier de contrôle, après confirmation (ou sans, avec `NOPROMPT`).
- Une sauvegarde **`KEEP UNTIL TIME`** échappe à la politique jusqu'à sa date ; elle sauvegarde aussi les journaux nécessaires, le SPFILE et le fichier de contrôle. **`KEEP FOREVER`** exige un catalogue de restauration.
- On n'efface jamais une sauvegarde avec `rm` : RMAN ne le saurait pas.
:::
