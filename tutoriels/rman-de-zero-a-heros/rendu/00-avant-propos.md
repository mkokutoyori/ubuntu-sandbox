# Avant-propos {.frontmatter}

Il est trois heures du matin. Votre téléphone vibre sur la table de nuit. Au bout du fil, une voix blanche : « Le serveur ne redémarre plus. La base de données ne s'ouvre pas. Il y a un message qui parle d'un fichier introuvable… Tu peux regarder ? »

Deux scénarios sont possibles à partir de là.

Dans le premier, vous vous levez, vous vous connectez, vous lisez le message d'erreur, vous tapez une poignée de commandes que vous connaissez par cœur, et une demi-heure plus tard la base est de nouveau ouverte, sans qu'une seule ligne de donnée ait été perdue. Vous vous recouchez. Le lendemain, on vous offre un café (au moins).

Dans le second, vous découvrez à trois heures du matin que les sauvegardes « qui tournaient pourtant tous les soirs » n'avaient jamais été testées, qu'il en manque la moitié, et que personne ne sait vraiment comment on s'en sert. Je vous laisse imaginer la suite.

**Ce cours a un seul objectif : faire de vous la personne du premier scénario.**

### À qui s'adresse ce cours ?

À vous, si vous avez une base Oracle à protéger, ou si vous allez bientôt en avoir une. Étudiant, développeur à qui l'on a confié « la base », administrateur système qui hérite d'un serveur Oracle, futur administrateur de bases de données : peu importe. Comme son nom l'indique, ce cours part de **zéro**.

Concrètement, voici ce que je suppose que vous savez déjà :

- ce qu'est une table, une ligne, une colonne, et à quoi ressemble une requête `SELECT` toute simple ;
- vous déplacer dans un terminal Linux : `cd`, `ls`, `cat`, ce genre de choses.

Et c'est tout. Vous n'avez **pas** besoin de savoir administrer Oracle : nous verrons ensemble, pas à pas, tout ce qu'il faut comprendre du fonctionnement interne d'une base Oracle pour la sauvegarder correctement. Vous n'avez pas non plus besoin d'avoir déjà entendu parler de RMAN : c'est précisément le sujet du cours.

::: question
Et « héros », alors, ça veut dire quoi ?
:::

Ça veut dire qu'à la fin de ce cours, vous saurez :

- mettre en place une stratégie de sauvegarde complète, automatisée et vérifiée ;
- restaurer un fichier perdu, une base entière, un fichier de contrôle disparu ;
- remonter le temps, jusqu'à la seconde qui précède l'erreur de manipulation ;
- reconstruire une base sur un serveur tout neuf quand l'ancien a pris feu ;
- et quelques autres tours de magie que je garde pour la fin.

Pas mal pour quelqu'un qui part de zéro, non ?

### Un laboratoire dans votre navigateur

Apprendre à restaurer une base de données, c'est bien. Mais pour apprendre à restaurer, il faut… avoir cassé quelque chose. Et casser une vraie base, même une base de test, ce n'est pas toujours possible : il faut un serveur, une licence, du temps pour tout réinstaller quand l'expérience a mal tourné.

Tout ce cours se pratique donc dans **Ubuntu Sandbox**, un simulateur de réseau et de machines qui fonctionne entièrement dans votre navigateur. Vous y trouverez des serveurs Linux reliés par un vrai réseau simulé, et, sur l'un d'eux, une base Oracle 19c avec SQL*Plus et RMAN. Vous pourrez y supprimer des fichiers, débrancher des câbles et effacer des tables sans aucun scrupule : un clic, et le laboratoire repart de zéro.

Toutes les commandes de ce cours ont été tapées dans ce laboratoire, et **toutes les sorties que vous lirez ont été produites par le simulateur**, dans l'ordre où vous allez les taper. Si vous suivez le cours pas à pas, vous devez obtenir exactement la même chose (aux dates, heures et numéros près, qui changent forcément d'une fois sur l'autre).

::: info
Le simulateur reproduit le comportement d'Oracle 19c aussi fidèlement que possible : mêmes commandes, mêmes messages, mêmes erreurs. Mais un simulateur reste un simulateur. Quand un détail diffère de ce que vous verriez sur un vrai serveur, je vous le signalerai. Et tout ce que vous apprendrez ici s'applique tel quel à une vraie base Oracle.
:::

### Comment lire ce cours

Le cours est découpé en quatre parties, qu'il vaut mieux lire dans l'ordre :

1. **Les fondations.** Pourquoi on sauvegarde, comment fonctionne une base Oracle sous le capot, et notre toute première sauvegarde avec RMAN.
2. **Sauvegarder comme un pro.** Tout ce qu'il faut savoir pour construire une vraie stratégie de sauvegarde : formats, configuration, incrémentales, rétention, vérification, automatisation.
3. **Restaurer et récupérer.** Le moment de vérité : nous allons casser la base de toutes les manières possibles, et la réparer à chaque fois.
4. **Vers l'héroïsme.** Le catalogue de restauration, le Flashback, la perte complète d'un serveur, la duplication de base et la base de secours.

Chaque chapitre se termine par un petit résumé, et chaque partie par un **TP** : un exercice plus long, que je vous encourage vivement à faire *avant* de lire la correction. C'est en se trompant qu'on apprend, et dans le laboratoire, se tromper ne coûte rien.

Tout au long du cours, vous croiserez ces encadrés :

::: info
Une information complémentaire, un détail intéressant, une précision.
:::

::: warning
Attention, piège ! Lisez bien ces encadrés : ils vous éviteront des nuits blanches.
:::

::: question
Une question que vous êtes sans doute en train de vous poser.
:::

::: error
Un message d'erreur que vous risquez de rencontrer, et ce qu'il veut dire.
:::

::: remember
Une chose à retenir absolument. Si vous ne deviez garder qu'une phrase du chapitre, ce serait celle-là.
:::

Les commandes sont présentées dans des cadres comme celui-ci, avec l'**invite** (le début de ligne que le terminal affiche avant ce que vous tapez) :

```console
[oracle@srv-ora ~]$ hostname
srv-ora
```

L'invite vous dit **où** taper la commande :

| Invite | Où êtes-vous ? |
|--------|----------------|
| `[root@srv-ora ~]#` | dans le terminal de la machine `srv-ora`, en tant qu'administrateur (`root`) |
| `[oracle@srv-ora ~]$` | dans le terminal de la machine `srv-ora`, en tant qu'utilisateur `oracle` |
| `SQL>` | dans SQL*Plus, l'outil en ligne de commande pour parler SQL à la base |
| `RMAN>` | dans RMAN, l'outil de sauvegarde et de restauration |

Vous ne tapez évidemment que ce qui suit l'invite ; le reste, c'est ce que la machine vous répond.

### Le fil rouge : Le Refuge

Un cours de sauvegarde sans données à sauvegarder, ce serait un peu triste. Tout au long de ce cours, nous allons donc veiller sur la base de données d'un refuge pour animaux, **Le Refuge des Quatre Pattes**. Chiens, chats, lapins, furets et même un perroquet y attendent une famille, et chaque adoption, chaque don, chaque visite chez le vétérinaire est enregistré dans une base Oracle.

Vous venez d'être recruté comme bénévole pour vous occuper de l'informatique. Votre première mission, confiée par la présidente du refuge : « Fais en sorte qu'on ne perde *jamais* ces données. »

Au travail !
