## Tout perdre

Lundi, fin de matinée. Le contrôleur de disques du serveur rend l'âme et emporte tout ce qui était rangé derrière lui : les huit fichiers de données de la base. Tous. Le téléphone sonne, et c'est pour vous.

C'est le scénario qui fait peur, celui pour lequel on fait des sauvegardes. La bonne nouvelle, c'est que vous savez déjà presque tout. La mauvaise, c'est que ces pannes-là préfèrent arriver à trois heures du matin, et qu'à cette heure-là, on ne réfléchit pas bien. Alors faisons-le maintenant, une première fois, au calme.

### La catastrophe

Avant l'accident, un dernier don arrive, un gros :

{{step:ch18-don}}

Retenez-le bien : il n'est dans **aucune** sauvegarde, puisque la dernière date d'avant. Nous verrons s'il survit. Et maintenant, adieu les fichiers, sur les deux disques :

{{step:ch18-catastrophe}}

Plus un seul `.dbf`. Regardez tout de même ce qui reste : les fichiers de contrôle (`control01.ctl`, `control02.ctl`) et les journaux en ligne (`redo01.log` et ses frères). Ce sont eux qui vont nous sauver la mise.

::: question
Et s'ils avaient disparu aussi ?
:::

Alors l'histoire serait différente, et un peu plus longue. Le fichier de contrôle aura droit à son propre chapitre, le 20. Quant aux journaux en ligne, ils contiennent les toutes dernières modifications, celles qui ne sont encore archivées nulle part : les perdre, c'est perdre ces modifications-là.

::: remember
Voilà pourquoi, sur une vraie base, on ne range **jamais** tout au même endroit. Les fichiers de données d'un côté ; une copie du fichier de contrôle et des journaux en ligne sur un autre disque ; les sauvegardes sur une autre machine. Notre `srv-sauv` n'est pas un luxe.
:::

### Constater

L'instance tourne encore, mais elle n'a plus rien sous les pieds. On coupe, puis on redémarre pour voir jusqu'où elle arrive :

{{step:ch18-arret}}

Montée, mais pas ouverte. Oracle s'arrête au premier fichier manquant, le numéro 1. Le premier, mais pas le seul :

{{step:ch18-constat}}

Huit fichiers, huit `FILE NOT FOUND`. Le diagnostic est vite fait.

### Regarder avant de sauter

Avant de lancer une restauration qui peut durer des heures, prenons une minute pour demander à RMAN ce qu'il **compte** faire. Vous avez croisé `PREVIEW` au chapitre 13 ; le voici dans son vrai rôle :

{{step:ch18-preview}}

Trois lignes méritent qu'on s'y arrête :

- la première partie de la liste (`F` dans la colonne `LV`) : les jeux qui contiennent les fichiers de données. Il y en a trois. Deux datent de tout à l'heure ; le troisième, plus ancien, contient le fichier 6, celui des dons de 2025. Il est en lecture seule, l'optimisation l'a donc sauté depuis (chapitre 9), et c'est très bien ainsi ;
- les lignes `A` : les journaux archivés à relire ;
- `Media recovery start SCN` : le point d'où la récupération partira.

Attention tout de même : `PREVIEW` ne lit que le fichier de contrôle. Il dit ce que RMAN **croit** avoir, sans aller vérifier que les pièces sont bien là. Pour cela, il existe `VALIDATE HEADER`, qui ouvre chaque pièce et en lit l'en-tête. C'est l'affaire de quelques secondes :

{{step:ch18-header}}

Toutes les pièces répondent présent. On peut y aller.

### Restaurer

La base est montée, les fichiers ne servent à personne : une seule commande.

{{step:ch18-restore}}

Deux canaux travaillent en parallèle, chacun avec son jeu de sauvegarde. Et chaque fichier retourne chez lui, sur son propre disque : `photos01.dbf` revient bien dans `/u02`, où nous l'avions installé au chapitre précédent. Le fichier de contrôle se souvient de tout.

::: question
Et si la restauration est interrompue au bout de deux heures ? Une coupure, un `Ctrl+C` malheureux… il faut tout recommencer ?
:::

Excellente question, et la réponse va vous plaire. Relancez exactement la même commande :

{{step:ch18-restore-encore}}

RMAN lit l'en-tête de chaque fichier déjà en place, le compare à la sauvegarde, et saute ceux qui sont déjà bons. Il ne restaurerait que les manquants. Alors, en cas d'interruption, pas de panique : flèche du haut, `Entrée`.

### Récupérer

Les fichiers sont là, mais ils datent tous du moment de leur sauvegarde. Tous, sauf un :

{{step:ch18-etat}}

Le fichier 6 n'est pas dans la liste. Il est en lecture seule : rien n'y a changé depuis sa sauvegarde, il est donc déjà à jour. Pour les sept autres, il faut rejouer le journal :

{{step:ch18-recover}}

Et le moment de vérité :

{{step:ch18-verifier}}

Le don de la mairie est là. Il n'était dans aucune sauvegarde, il n'était même pas encore archivé : `RECOVER` l'a retrouvé dans les journaux en ligne, ceux que la panne avait épargnés. Pas un euro de perdu.

::: remember
Perdre tous les fichiers de données, c'est **quatre commandes** :

1. `STARTUP MOUNT` (après un `SHUTDOWN ABORT` si l'instance tourne encore) ;
2. `RESTORE DATABASE;`
3. `RECOVER DATABASE;`
4. `ALTER DATABASE OPEN;`

Tant que le fichier de contrôle et les journaux ont survécu, **rien** de ce qui était validé n'est perdu.
:::

### Combien de temps ?

Quand tout est réparé, la première question de la présidente sera : « Et ça a pris combien de temps ? ». La seconde : « Et la prochaine fois ? ». RMAN tient le compte dans une vue que vous connaissez, `V$RMAN_STATUS` :

{{step:ch18-duree}}

Voici un chiffre qui vaut de l'or. Au chapitre 1, nous avions parlé du **RTO** : le temps maximal que l'on s'accorde pour redémarrer. Tant qu'on n'a jamais restauré, ce n'est qu'un vœu. Maintenant, vous avez une **mesure**. Notez-la, refaites l'exercice tous les six mois sur une machine de test, et regardez-la grandir avec la base.

::: info
Pour raccourcir ce temps, vous avez déjà tous les leviers en main : davantage de canaux (chapitre 15), des sauvegardes incrémentales pour rejouer moins de journaux (chapitre 11), des copies images prêtes à l'emploi (chapitre 17). Et s'il faut vraiment redémarrer en deux minutes, il existe une base jumelle toujours prête : nous l'installerons sur `srv-secours` dans la dernière partie.
:::

### Et si les disques sont vraiment morts ?

Nous avons restauré les fichiers à leur place, parce que leurs dossiers existaient encore. Si `/u01` n'est plus qu'un souvenir, on combine avec les outils du chapitre 17 :

```rman
RUN {
  SET NEWNAME FOR DATABASE TO '/u02/oradata/ORCL/%b';
  RESTORE DATABASE;
  SWITCH DATAFILE ALL;
  RECOVER DATABASE;
}
```

Rien de neuf : la même idée, appliquée à toute la base au lieu d'un seul fichier.

### Exercice

Une heure plus tard. Un technicien a remplacé le contrôleur de disques, et il a redémarré quelques petites choses au passage. Résultat : les fichiers ont de nouveau disparu. Préparez la scène, d'abord en `root` :

{{step:ch18-ex-demonter}}

puis en `oracle` :

{{step:ch18-ex-catastrophe}}

1. Montez la base et lancez la restauration. Cette fois, elle va échouer, et très bruyamment. Lisez ce qu'elle affiche **depuis le début**, pas seulement la fin.
2. Avant d'accuser RMAN, regardez dans `/sauvegardes`. Que manque-t-il ?
3. Réparez, puis terminez la restauration.
4. Quelle ligne ajouteriez-vous à votre fiche de procédure ?

#### Correction

Peut-on démarrer directement depuis RMAN ? Oui, et `STARTUP FORCE MOUNT` fait même le `SHUTDOWN ABORT` à notre place :

{{step:ch18-ex-refus}}

Quelle avalanche ! Nous n'en montrons que le début et la fin. Prenons les choses dans l'ordre :

- RMAN demande la sauvegarde la plus récente, dans `/sauvegardes`, et le système lui répond `No such file or directory` ;
- il ne se décourage pas : `failover to previous backup`, il se **replie** sur la sauvegarde précédente. Puis sur celle d'avant, et ainsi de suite ;
- au bout du compte, il ne reste plus rien à essayer pour certains fichiers, et il abandonne : `no backup or copy of datafile … found to restore`.

Cette dernière phrase est effrayante, et c'est la seule que l'on voit à l'écran. Mais elle ne dit pas que les sauvegardes sont détruites : seulement que RMAN n'en trouve aucune de lisible. La vraie cause est tout en haut : **toutes** les pièces introuvables sont dans `/sauvegardes`. Allons voir :

{{step:ch18-ex-voir}}

Le dossier est vide, et `df` nous dit pourquoi : `/sauvegardes` n'est plus le partage de `srv-sauv`, mais un simple dossier du disque local. Le partage n'a pas été remonté.

::: warning
Surtout, dans cette situation, ne lancez pas `CROSSCHECK` suivi de `DELETE EXPIRED` ! RMAN marquerait toutes les pièces comme disparues, puis les effacerait de son répertoire. Les sauvegardes, elles, vont très bien : c'est le chemin qui est coupé.
:::

{{step:ch18-ex-remonter}}

Le partage est revenu. Il suffit de relancer la même commande :

{{step:ch18-ex-reparer}}

Et la ligne à ajouter en haut de votre fiche, avant toute autre commande : **vérifier que les sauvegardes sont accessibles** (`df -h /sauvegardes`, puis un `RESTORE DATABASE VALIDATE HEADER`). Dix secondes, qui en économisent beaucoup.

{{step:ch18-ex-verifier}}

Nous avons perdu la base deux fois dans la même journée, et pas un don ne manque. Mais jusqu'ici, nous avons toujours voulu revenir **au présent**. Que faire quand c'est le présent qui pose problème ? Quand quelqu'un, avec tous les droits et beaucoup d'assurance, vient de vider la mauvaise table ? Il va falloir remonter le temps.

::: summary
- Tous les fichiers de données perdus : **`STARTUP MOUNT`, `RESTORE DATABASE`, `RECOVER DATABASE`, `ALTER DATABASE OPEN`**.
- Si le fichier de contrôle et les journaux en ligne ont survécu, la récupération est **complète** : aucune donnée validée n'est perdue, même celles d'après la sauvegarde.
- **`RESTORE DATABASE PREVIEW`** annonce les sauvegardes et les journaux qui serviront, d'après le fichier de contrôle seulement ; **`RESTORE DATABASE VALIDATE HEADER`** vérifie que les pièces sont bien là.
- Une restauration interrompue se relance telle quelle : RMAN saute les fichiers **`already restored`**.
- Un fichier en **lecture seule** restauré est déjà à jour : pas de `RECOVER` pour lui.
- **`V$RMAN_STATUS`** donne la durée réelle : c'est votre RTO mesuré, et non plus espéré.
- **`failover to previous backup`** : la meilleure sauvegarde est illisible, RMAN se replie sur la précédente. Si tout échoue, `no backup or copy of datafile n found to restore` ne veut pas dire que les sauvegardes sont détruites : bien souvent, c'est leur partage qui n'est pas monté. On vérifie l'accès **avant** tout `CROSSCHECK`.
:::
