# Partie 1 : Les fondations {.part}

::: part-intro
Avant de taper la moindre commande de sauvegarde, il faut savoir *contre quoi* on se protège, et *ce que* l'on sauvegarde. Dans cette première partie, nous allons découvrir les dangers qui guettent une base de données, installer notre laboratoire, ouvrir le capot d'une base Oracle pour voir comment elle fonctionne, et nous terminerons en beauté par notre toute première sauvegarde avec RMAN.
:::

## Pourquoi sauvegarder ?

« Pourquoi sauvegarder ? » Voilà une question qui peut sembler un peu bête. Tout le monde sait qu'il faut faire des sauvegardes, non ?

Oui… et pourtant, tout le monde n'en fait pas, et parmi ceux qui en font, beaucoup ne sauraient pas s'en servir le jour où ils en auraient besoin. La raison est simple : on ne prend pas au sérieux un danger qu'on ne connaît pas. Alors, avant de nous lancer dans la technique, prenons le temps de regarder en face ce qui peut arriver à une base de données. Vous verrez que la liste est longue, et que certains dangers ne sont pas ceux auxquels on pense.

### Le Refuge des Quatre Pattes

Commençons par faire connaissance avec les données que nous allons protéger.

Le Refuge des Quatre Pattes accueille des animaux abandonnés et leur cherche une famille. Pour s'y retrouver, le refuge utilise une petite base de données Oracle, installée sur un serveur nommé `srv-ora`. Dans cette base, un **schéma** (un ensemble de tables appartenant à un même utilisateur) nommé `REFUGE` contient cinq tables :

| Table | Ce qu'elle contient |
|-------|---------------------|
| `ESPECES` | les espèces accueillies : chien, chat, lapin, furet, perroquet |
| `ANIMAUX` | chaque animal du refuge, son espèce, sa date d'arrivée et son statut (présent, en soins, adopté) |
| `ADOPTANTS` | les familles qui ont adopté (ou vont adopter) un animal |
| `ADOPTIONS` | qui a adopté quel animal, et quand |
| `DONS` | les dons reçus par le refuge |

Ça n'a l'air de rien, mais imaginez un instant que ces données disparaissent. Plus moyen de savoir quel chien est vacciné, quelle famille a adopté le chat Minouche (et à qui il faut envoyer le rappel de vaccin), ni combien d'argent le refuge a reçu cette année, alors que l'administration fiscale, elle, s'en souviendra très bien.

::: remember
Une base de données n'a de valeur que par les données qu'elle contient. Le serveur, le logiciel, la configuration : tout cela se rachète ou se réinstalle. Les données, non.
:::

### Les catastrophes, ça n'arrive qu'aux autres

Faisons maintenant le tour des malheurs qui peuvent frapper la base du Refuge. Je les ai classés du plus « évident » au plus sournois.

#### La panne matérielle

C'est la première à laquelle tout le monde pense : le disque dur qui rend l'âme. Un disque est une pièce mécanique (ou électronique, pour les SSD) qui s'use, et qui finit **toujours** par tomber en panne. La seule question est : quand ?

Mais le disque n'est pas le seul coupable. Une carte contrôleur défaillante peut écrire n'importe quoi sur un disque en parfait état. Une alimentation qui grille peut couper le serveur au beau milieu d'une écriture. Une barrette de mémoire fatiguée peut corrompre des données avant même qu'elles atteignent le disque.

#### L'erreur humaine

Voici la catastrophe la plus fréquente, et de très loin. Ce n'est pas le matériel qui détruit le plus de données, c'est **nous**.

Un exemple ? Un bénévole veut supprimer un animal enregistré deux fois par erreur. Il tape :

```sql
DELETE FROM refuge.animaux;
```

… et appuie sur Entrée une demi-seconde avant d'avoir écrit la clause `WHERE`. Douze animaux viennent de disparaître de la base. Et s'il tape `COMMIT` dans la foulée, par réflexe, la suppression est définitive.

D'autres classiques du genre : le `DROP TABLE` lancé sur la base de production au lieu de la base de test (les deux fenêtres se ressemblaient tellement…), le script de mise à jour qui contenait une petite erreur et qui a modifié dix mille lignes de trop, le fichier supprimé « parce qu'il prenait de la place ».

::: warning
Face à l'erreur humaine, le matériel le plus fiable du monde ne vous sert à rien : le disque a parfaitement fait son travail, il a fidèlement enregistré la suppression de vos données !
:::

#### La corruption

Plus sournoise : la corruption. Un bloc de données est abîmé, à cause d'un bug logiciel, d'un défaut matériel ou d'une coupure de courant au mauvais moment. Le pire, c'est qu'une corruption peut rester **invisible** pendant des semaines : tant que personne ne lit le bloc abîmé, tout semble fonctionner. Et le jour où une requête tombe dessus…

::: error
`ORA-01578: ORACLE data block corrupted (file # 5, block # 131)`

Vous rencontrerez ce message dans la partie 3. Il signifie qu'Oracle a lu un bloc et que son contenu est incohérent. Et si la corruption date de trois semaines, une sauvegarde d'hier ne vous sera d'aucun secours : elle contient le même bloc abîmé.
:::

#### Le sinistre

Incendie, dégât des eaux, inondation, cambriolage. Le jour où le local technique du Refuge prend l'eau, le serveur **et** le disque de sauvegarde posé juste à côté partent ensemble. C'est pour cette raison qu'une sauvegarde doit toujours avoir au moins une copie **ailleurs**.

#### L'acte malveillant

Enfin, il y a ceux qui détruisent vos données exprès. Le cas le plus répandu aujourd'hui s'appelle le **rançongiciel** (*ransomware* en anglais) : un logiciel malveillant chiffre tous les fichiers qu'il trouve, y compris ceux de la base de données, et réclame une rançon pour les déchiffrer. Et les rançongiciels modernes cherchent activement les sauvegardes pour les chiffrer aussi, histoire d'être sûrs que vous paierez.

::: question
Bon, j'ai compris, je vais faire des sauvegardes. Mais combien ? À quelle fréquence ? Avec quel outil ?
:::

Patience ! Avant de choisir un outil, il faut savoir ce qu'on attend de lui. Et pour cela, il existe deux chiffres magiques.

### Deux chiffres pour tout décider : RPO et RTO

Le jour où la catastrophe arrive, deux questions vont se poser immédiatement :

1. **Combien de données a-t-on perdu ?**
2. **Combien de temps va-t-on rester sans base ?**

Les informaticiens, qui adorent les sigles, ont donné un nom à la réponse acceptable à chacune de ces questions.

#### Le RPO : combien de données peut-on perdre ?

Le **RPO** (*Recovery Point Objective*, objectif de point de reprise) est la quantité maximale de données que l'on accepte de perdre, exprimée en temps.

Prenons un exemple. Si vous sauvegardez la base du Refuge tous les soirs à 22 h, et que le disque lâche le lendemain à 18 h, vous pourrez restaurer la sauvegarde de la veille… et tout ce qui a été saisi entre 22 h et 18 h sera perdu. Vingt heures de travail. Votre RPO est donc de 24 heures (au pire, la panne survient juste avant la sauvegarde suivante).

Pour le Refuge, est-ce acceptable ? Perdre une journée d'adoptions, c'est embêtant : il faudrait rappeler les familles, ressaisir les fiches, retrouver les reçus des dons… La présidente du refuge vous répondra sans doute que non, ce n'est pas acceptable. Elle voudrait un RPO de **zéro** : ne jamais perdre la moindre donnée.

Bonne nouvelle : avec Oracle et RMAN, c'est possible ! Nous verrons comment au chapitre 4.

#### Le RTO : combien de temps peut-on attendre ?

Le **RTO** (*Recovery Time Objective*, objectif de temps de reprise) est la durée maximale pendant laquelle on accepte que la base soit indisponible.

Pour une banque, le RTO se compte en minutes. Pour le Refuge, quelques heures d'interruption sont supportables : les animaux ne vont pas s'enfuir parce que la base est arrêtée. Mais une semaine, ce serait trop.

Le RTO dépend de beaucoup de choses : le temps de remarquer la panne, le temps de trouver la bonne sauvegarde, le temps de la copier, le temps de la restaurer… et surtout **le temps que vous allez perdre à chercher comment faire** si vous ne vous êtes jamais entraîné. C'est d'ailleurs pour cela que la partie 3 de ce cours existe.

::: remember
Le RPO mesure les données perdues, le RTO mesure le temps perdu. Toute stratégie de sauvegarde commence par fixer ces deux objectifs.
:::

### Ce qu'une sauvegarde n'est pas

Avant de voir ce qu'est une bonne sauvegarde, tordons le cou à trois idées reçues qui ont causé bien des drames.

#### Le RAID n'est pas une sauvegarde

Le **RAID** est une technique qui consiste à répartir les données sur plusieurs disques, de sorte que la panne d'un disque ne fasse rien perdre : un disque lâche, les autres prennent le relais. Très bien contre la panne matérielle.

Mais reprenez notre `DELETE` sans `WHERE` : le RAID va très consciencieusement supprimer les douze animaux… sur tous les disques à la fois. Même chose pour la corruption logicielle, le rançongiciel ou l'incendie.

#### La réplication n'est pas une sauvegarde

Même raisonnement pour la **réplication**, qui consiste à recopier en permanence la base sur un second serveur. Excellente idée contre la perte d'un serveur entier, mais une erreur humaine est répliquée aussi vite que le reste. Quelques millisecondes après votre `DELETE`, il a eu lieu sur les deux serveurs.

::: info
Nous verrons dans la partie 4 qu'Oracle sait maintenir une base de secours (avec Data Guard) et qu'on peut s'en servir de manière très astucieuse. Mais elle complète les sauvegardes, elle ne les remplace pas.
:::

#### Copier les fichiers n'est pas (forcément) une sauvegarde

Une base Oracle, physiquement, ce sont des fichiers sur un disque. On pourrait donc se dire : « Je copie les fichiers avec `cp` sur un autre disque, et le tour est joué. »

Imaginez que vous voulez photographier une foule qui marche, avec un appareil qui met dix secondes à prendre la photo. Le haut de l'image est pris au début, le bas à la fin. Résultat : une image floue, où une même personne apparaît à moitié à deux endroits. C'est exactement ce qui arrive quand on copie les fichiers d'une base **ouverte**. Pendant que `cp` lit le début d'un fichier, Oracle continue d'écrire à la fin. La copie obtenue est un mélange de plusieurs instants : elle est **incohérente**, et Oracle refusera de l'ouvrir telle quelle.

On peut contourner le problème en arrêtant la base avant de copier les fichiers, mais alors la base est indisponible pendant toute la copie. Sur une base de quelques téraoctets, ça peut prendre des heures !

Vous l'aurez compris : sauvegarder une base de données, ce n'est pas simplement copier des fichiers. Il faut un outil qui comprenne ce qu'il copie.

### Les grandes familles de sauvegardes

Il existe plusieurs façons de sauvegarder une base Oracle. On les classe selon trois critères.

#### Logique ou physique ?

Une **sauvegarde logique** recopie le *contenu* de la base : les tables, leurs lignes, les utilisateurs, les droits… sous la forme d'un fichier d'export. Chez Oracle, l'outil s'appelle **Data Pump** (commandes `expdp` et `impdp`). C'est un peu comme si on recopiait tous les fichiers d'un classeur à la main dans un nouveau classeur.

Une **sauvegarde physique** recopie les *fichiers* de la base, bloc par bloc, tels qu'ils sont sur le disque. C'est comme photocopier le classeur page par page.

Les deux sont utiles, mais pas pour la même chose. Une sauvegarde logique est pratique pour déplacer une table ou un schéma d'une base à l'autre. Mais elle ne sait restaurer que l'état de la base *au moment de l'export* : tout ce qui a été fait ensuite est perdu. Une sauvegarde physique, combinée au journal des modifications (que nous découvrirons au chapitre 4), permet de revenir **à n'importe quel instant**, jusqu'à la dernière transaction validée.

#### À froid ou à chaud ?

Une sauvegarde **à froid** (*cold backup*, ou sauvegarde *cohérente*) se fait base arrêtée : rien ne bouge, la photo est nette. Une sauvegarde **à chaud** (*hot backup*, ou sauvegarde *incohérente*) se fait base ouverte, pendant que les utilisateurs travaillent : la photo est floue, mais Oracle sait la rendre nette au moment de la restauration, à condition d'avoir gardé le journal des modifications.

#### Complète ou incrémentale ?

Une sauvegarde **complète** recopie tout. Une sauvegarde **incrémentale** ne recopie que ce qui a changé depuis une sauvegarde précédente. Sur une base de plusieurs téraoctets où seuls quelques gigaoctets changent chaque jour, la différence est énorme, en temps comme en place disque. Nous y consacrerons tout le chapitre 10.

### Et RMAN dans tout ça ?

Nous y voilà ! **RMAN**, pour *Recovery Manager* (gestionnaire de récupération), est l'outil de sauvegarde et de restauration fourni avec Oracle depuis la version 8, en 1997. Il est installé avec la base, et il est **gratuit** : aucune licence supplémentaire n'est nécessaire pour l'utiliser.

RMAN fait des sauvegardes **physiques**, à froid comme à chaud, complètes comme incrémentales. Mais ce n'est pas un simple outil de copie. Voici ce qu'il sait faire et que `cp` ne fera jamais :

- **Il sait quoi sauvegarder.** Inutile de lui donner la liste des fichiers : il la lit dans la base elle-même. Vous lui dites « sauvegarde la base », il se débrouille.
- **Il vérifie chaque bloc.** En lisant les fichiers, RMAN contrôle chaque bloc de données et vous prévient s'il en trouve un corrompu. Une copie de fichiers, elle, recopierait sagement le bloc abîmé.
- **Il ne copie que l'utile.** Les blocs qui n'ont jamais contenu de données ne sont pas sauvegardés, et en mode incrémental, seuls les blocs modifiés le sont.
- **Il tient un registre.** Chaque sauvegarde est enregistrée : quand, quoi, où. Le jour où vous en avez besoin, RMAN sait exactement quelle sauvegarde utiliser.
- **Il automatise la restauration.** Vous lui dites ce que vous voulez récupérer, il trouve tout seul les sauvegardes et les journaux nécessaires, dans le bon ordre.

Ce dernier point est le plus important. Le jour de la catastrophe, vous serez stressé, fatigué, avec quelqu'un qui vous demande toutes les cinq minutes « Alors, ça avance ? ». C'est exactement le moment où l'on ne veut **pas** avoir à réfléchir à l'ordre dans lequel restaurer quarante fichiers. Avec RMAN, une restauration complète tient en deux commandes. Vous les découvrirez dans la partie 3.

::: question
RMAN sauvegarde tout seul, alors ? Je n'ai plus rien à faire ?
:::

Hélas, non. RMAN est un outil formidable, mais c'est à vous de lui dire *quand* sauvegarder, *où* ranger les sauvegardes, *combien de temps* les garder, et surtout de **vérifier** qu'elles sont utilisables. Un outil de sauvegarde mal configuré donne une fausse impression de sécurité, ce qui est presque pire que pas de sauvegarde du tout.

### La règle du 3-2-1

Pour finir ce chapitre, voici une règle toute simple que les spécialistes de la sauvegarde répètent depuis des années. Elle tient en trois chiffres :

- **3** copies des données : l'original et deux sauvegardes ;
- sur **2** supports différents : par exemple le disque du serveur et un serveur de sauvegarde ;
- dont **1** copie hors site : dans un autre bâtiment, une autre ville, ou chez un hébergeur.

Si l'une des copies est détruite, il en reste au moins une autre, même en cas d'incendie. Aujourd'hui, face aux rançongiciels, on ajoute volontiers une exigence : qu'une des copies soit **hors ligne** ou impossible à modifier, pour qu'un logiciel malveillant ne puisse pas l'atteindre.

Dans notre laboratoire, le Refuge dispose justement d'un second serveur, `srv-sauv`, prévu pour recevoir les sauvegardes. Nous l'utiliserons dès la partie 2.

::: summary
- Le danger le plus fréquent pour une base de données n'est pas la panne matérielle, c'est **l'erreur humaine**. Viennent ensuite la corruption, le sinistre et l'acte malveillant.
- Le **RPO** est la quantité de données que l'on accepte de perdre ; le **RTO** est la durée d'interruption que l'on accepte de subir. Toute stratégie de sauvegarde part de ces deux objectifs.
- Le RAID et la réplication protègent contre la panne d'un équipement, **pas** contre l'erreur humaine ni la corruption.
- Copier les fichiers d'une base ouverte produit une copie **incohérente**.
- Une sauvegarde peut être logique ou physique, à froid ou à chaud, complète ou incrémentale.
- **RMAN** est l'outil de sauvegarde physique fourni gratuitement avec Oracle. Il sait quoi sauvegarder, vérifie les blocs, tient un registre de ses sauvegardes et automatise la restauration.
- Règle du **3-2-1** : trois copies, sur deux supports, dont une hors site.
:::
