## Remonter le temps

Jusqu'ici, nos ennemis étaient des disques morts et des fichiers effacés. Dans tous les cas, nous voulions la même chose : revenir **au présent**, sans rien perdre. Et si c'était le présent lui-même, le problème ?

### La faute de frappe

Voici le registre des animaux, ce lundi matin :

{{step:ch19-avant}}

Bernard a remarqué une petite erreur : Caramel, le lapin numéro 3, s'écrit avec un K. Karamel. Il a le droit de modifier la table, il connaît un peu de SQL, et il se lance :

{{step:ch19-erreur}}

::: question
« 12 rows updated » ? Pour un seul lapin ?
:::

Vous l'avez vu avant lui. Il manque un petit bout à cette commande : `WHERE animal_id = 3`. Sans lui, `UPDATE` s'applique à **toutes** les lignes. Et comme Bernard a tapé `COMMIT` juste derrière, plus de `ROLLBACK` possible.

Bernard referme sa session, content de lui. La vie du refuge continue, et une demi-heure plus tard un don arrive :

{{step:ch19-don}}

Ce n'est qu'en fin de matinée que quelqu'un ouvre le registre :

{{step:ch19-constat}}

Douze animaux, douze Karamel. Même le perroquet.

### Pourquoi `RECOVER` n'y peut rien

Premier réflexe, après quatre chapitres d'entraînement : `RESTORE DATABASE`, `RECOVER DATABASE`. La sauvegarde du matin contient les bons noms, non ?

Elle, oui. Mais souvenez-vous de ce que fait `RECOVER` : il rejoue **tous** les journaux, jusqu'au dernier. Et dans les journaux, il y a l'`UPDATE` de Bernard. RMAN remettrait donc les bons noms, puis referait consciencieusement la bêtise. Pour les journaux, une erreur validée est une modification comme une autre.

Il faut donc rejouer les journaux, mais **s'arrêter juste avant** l'erreur :

```text
   sauvegarde                          erreur         maintenant
       |                                  |                |
  -----o==================================x----------------o--->
       |                                 ^
       '--- RESTORE     RECOVER ... UNTIL ici
```

C'est la récupération **incomplète**, celle du tableau du chapitre 16. On l'appelle aussi *point-in-time recovery* : la récupération à un instant donné.

::: warning
« Incomplète » veut bien dire ce que cela veut dire : tout ce qui a été enregistré **après** l'instant choisi disparaît, le bon comme le mauvais. Le don de la boulangerie est arrivé après l'erreur : nous allons le perdre. Notez toujours, avant de partir, ce qu'il faudra ressaisir.
:::

### Trouver l'instant

Tout repose sur une question : **quand**, exactement ? Demander à Bernard est une idée, mais il vous répondra « ce matin ». Demandons plutôt à la base.

Oracle se souvient du SCN de la dernière modification de chaque ligne. On le lit avec une colonne cachée, `ORA_ROWSCN`, et la fonction `SCN_TO_TIMESTAMP` traduit ce SCN en date :

{{step:ch19-quand}}

Nous y voilà : la table a été modifiée pour la dernière fois un peu avant 9 heures. C'est notre suspect.

::: info
Cette traduction est approximative, à trois secondes près, et Oracle n'en garde la mémoire que quelques jours. De plus, `ORA_ROWSCN` donne la date du dernier changement du **bloc**, pas forcément de la ligne. Autrement dit, elle peut annoncer une date trop tardive, jamais trop précoce. On s'en sert pour cadrer la recherche, puis on prend une marge.
:::

Nous viserons donc quelques minutes plus tôt : **8 h 55**. Avant de le faire, vérifions qu'il ne s'est rien passé d'important entre 8 h 55 et l'erreur. Ici, non.

### Un filet avant de sauter

Une récupération incomplète se rate facilement : on vise trop tôt, ou trop tard. Pour pouvoir recommencer, il faut que **tous** les journaux soient à l'abri, y compris les plus récents :

{{step:ch19-filet}}

::: remember
Avant toute récupération incomplète : sauvegardez les journaux archivés. Tant que vous avez la sauvegarde de la base **et** tous ses journaux, vous pouvez viser un autre instant.
:::

### Le voyage

La base doit être montée, et cette fois c'est toute la base qui voyage : pas question de renvoyer le fichier 5 à 8 h 55 en laissant les autres à midi. On indique l'instant une seule fois, avec `SET UNTIL TIME`, dans un bloc `RUN` ; `RESTORE` et `RECOVER` le respectent tous les deux :

{{step:ch19-voyage}}

Regardez la commande de près :

- `SET UNTIL TIME` ne fonctionne que dans un bloc `RUN`, et vaut pour tout le bloc ;
- la date est écrite avec `TO_DATE` et son format, le tout entre guillemets **doubles**, puisqu'il y a déjà des apostrophes à l'intérieur ;
- `RESTORE` choisit une sauvegarde **antérieure** à l'instant demandé, et `RECOVER` s'arrête à cet instant.

::: question
Pourquoi le dire à `RESTORE` aussi ? Il suffirait d'arrêter `RECOVER` au bon moment.
:::

Parce que `RECOVER` ne sait qu'avancer. Si `RESTORE` prenait une sauvegarde faite à 10 heures, l'erreur serait déjà dedans, et aucun journal ne permettrait de revenir à 8 h 55. Oublier le `SET UNTIL` devant le `RESTORE` est l'erreur classique.

### Une nouvelle vie : `RESETLOGS`

Ouvrons :

{{step:ch19-ouvrir}}

Oracle refuse, et il nous demande de choisir. C'est normal. Les fichiers de données sont à 8 h 55, mais les journaux en ligne, eux, contiennent encore la suite de l'ancienne histoire, avec la bêtise de Bernard dedans. Il ne faut surtout pas que ces deux-là se remélangent. `RESETLOGS` tranche : les journaux repartent à zéro, à partir de maintenant.

{{step:ch19-resetlogs}}

Et le registre ?

{{step:ch19-verif}}

Tout le monde a retrouvé son nom. Quant aux dons, il y en a 3307 : celui de la boulangerie a disparu, comme prévu. On le ressaisit :

{{step:ch19-ressaisir}}

Et on n'oublie pas Karamel, avec son `WHERE` cette fois :

{{step:ch19-corriger}}

### Les incarnations

En ouvrant avec `RESETLOGS`, nous avons fait bien plus que vider des journaux. Nous avons créé un embranchement dans l'histoire de la base. Oracle appelle cela une nouvelle **incarnation** :

{{step:ch19-incarnations}}

```text
  incarnation 1                 8 h 55   erreur        11 h 30
  ----------------------------------o------x--------------o   (abandonnée)
                                    \
  incarnation 2                      '------------------------->  aujourd'hui
```

L'ancienne branche est marquée `PARENT`, la nouvelle `CURRENT`. La colonne `Reset SCN` donne le point exact où elles se séparent. Depuis SQL\*Plus, la même information se lit dans `V$DATABASE_INCARNATION` :

{{step:ch19-vue}}

Et les journaux ? Leur numérotation repart de 1 :

{{step:ch19-journaux}}

::: question
Il va donc y avoir deux journaux numéro 1, l'ancien et le nouveau ?
:::

Oui, et Oracle ne les confond pas : le nom de chaque journal archivé contient aussi un identifiant de l'incarnation, le `%r` que nous avions croisé dans `LOG_ARCHIVE_FORMAT` au chapitre 4. Vous savez maintenant à quoi il sert.

Dernière chose, et pas la moindre : une sauvegarde toute neuve. Les anciennes restent utilisables : RMAN sait suivre l'histoire de la base, et il s'arrête de lui-même à l'embranchement. Mais repartir d'une base saine, dans la nouvelle incarnation, simplifiera la prochaine panne :

{{step:ch19-sauvegarde}}

### Les autres façons de dire « jusque-là »

L'heure n'est pas la seule manière de désigner un instant :

| Clause | S'arrête… | Quand l'utiliser |
|---|---|---|
| `UNTIL TIME "TO_DATE(…)"` | à une date | la plupart du temps |
| `UNTIL SCN 1000968` | juste **avant** ce SCN | quand on connaît le SCN exact |
| `UNTIL SEQUENCE 41` | juste **avant** ce journal | quand un journal est perdu ou illisible |
| `UNTIL RESTORE POINT nom` | à un repère posé d'avance | avant une opération risquée |

Notez le « juste avant » : le SCN et le journal que vous citez ne sont **pas** rejoués. Si `ORA_ROWSCN` vous a donné le SCN de l'erreur, c'est donc bien lui qu'il faut écrire.

La dernière ligne mérite qu'on s'y arrête. Un **point de restauration** est un simple marque-page : un nom que l'on donne à l'instant présent. On le pose **avant** de faire quelque chose de risqué, et le jour où il faut revenir, plus besoin de chercher l'heure. Vous allez en poser un tout de suite.

### Exercice

Une bénévole doit faire du ménage dans les tables cet après-midi. Échaudé par l'histoire du matin, vous prenez les devants.

1. Posez un point de restauration nommé `avant_menage`, puis retrouvez-le dans `V$RESTORE_POINT`.
2. Le ménage commence, et il tourne mal :

{{step:ch19-ex-accident}}

3. Ramenez la base au point de restauration.
4. Combien d'incarnations compte maintenant la base ?
5. Et si vous essayiez de retourner encore plus loin, à 8 h 30 ce matin ?

#### Correction

Le repère, posé avant le ménage :

{{step:ch19-ex-repere}}

Puis, après la catastrophe, le même voyage que ce matin. Seule la façon de désigner l'instant change :

{{step:ch19-ex-retour}}

Pas d'heure à chercher, pas de fonction de date à recopier sans se tromper de guillemet. Les dons et les adoptions sont revenus, et Karamel a gardé son K :

{{step:ch19-ex-verif}}

Combien d'incarnations ? **Trois**, une par `RESETLOGS`, plus celle d'origine :

{{step:ch19-ex-incarnations}}

Reste la dernière question. Essayons 8 h 30 :

{{step:ch19-ex-trop-loin}}

`UNTIL TIME … is before RESETLOGS time` : l'instant demandé est **avant** la naissance de l'incarnation actuelle. À 8 h 30, la base vivait encore dans l'incarnation 1, et RMAN ne quitte pas sa branche sans qu'on le lui demande.

::: question
Et si je le lui demande ?
:::

C'est possible, base montée, avec `RESET DATABASE` :

```text
RMAN> RESET DATABASE TO INCARNATION 1;
RMAN> RUN {
2>   SET UNTIL TIME "TO_DATE('18/01/2027 08:30:00', 'DD/MM/YYYY HH24:MI:SS')";
3>   RESTORE DATABASE;
4>   RECOVER DATABASE;
5> }
RMAN> ALTER DATABASE OPEN RESETLOGS;
```

La base repartirait de l'incarnation 1 et en créerait une quatrième. Les incarnations 2 et 3, elles, deviendraient `ORPHAN`, « orphelines » : des branches que plus personne ne suit. C'est la corde de rappel de celui qui a visé trop tard dès la première fois. Et c'est pour cela que nous avions mis **tous** les journaux à l'abri avant de sauter.

Nous n'en avons pas besoin aujourd'hui. RMAN a refusé avant de toucher au moindre fichier : on rouvre tout simplement, et on termine par la sauvegarde qui suit tout `RESETLOGS` :

{{step:ch19-ex-rouvrir}}

Vous savez maintenant revenir au présent, et revenir au passé. Dans les deux cas, une chose n'a jamais manqué : le fichier de contrôle, celui qui dit à RMAN où sont les sauvegardes. Et s'il disparaissait, lui aussi ?

::: summary
- Une erreur **validée** est dans les journaux : une récupération complète la rejoue. Il faut s'arrêter **avant** : c'est la récupération **incomplète**.
- Tout ce qui a été enregistré après l'instant choisi est perdu. On note avant de partir ce qu'il faudra ressaisir.
- **`ORA_ROWSCN`** et **`SCN_TO_TIMESTAMP`** aident à dater l'erreur. On garde une marge.
- Avant de sauter : **`BACKUP ARCHIVELOG ALL`**, pour pouvoir recommencer.
- Base montée, puis **`RUN { SET UNTIL TIME "TO_DATE(…)"; RESTORE DATABASE; RECOVER DATABASE; }`**. Le `SET UNTIL` doit précéder le `RESTORE`.
- On ouvre avec **`ALTER DATABASE OPEN RESETLOGS`** : la base entre dans une nouvelle **incarnation**, et ses journaux repartent de 1. Ensuite, on sauvegarde.
- **`LIST INCARNATION`** et **`V$DATABASE_INCARNATION`** montrent l'arbre ; `RESET DATABASE TO INCARNATION n` permet de changer de branche.
- **`CREATE RESTORE POINT nom`** avant une opération risquée, et `SET UNTIL RESTORE POINT nom` s'il faut revenir. **`V$RESTORE_POINT`** en donne la liste.
:::
