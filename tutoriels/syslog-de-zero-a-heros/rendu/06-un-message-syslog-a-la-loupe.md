## Un message syslog à la loupe

Depuis le début du cours, nous lisons des journaux : des lignes de texte dans `/var/log`, un tampon dans la mémoire d'un routeur, des fiches dans les journaux de Windows. Mais nous n'avons encore jamais vu un **message syslog**, le vrai, celui qu'un programme envoie au démon de journalisation. Ce que nous lisions dans `/var/log/syslog`, c'est ce que rsyslog a **écrit** après l'avoir reçu, et il l'a un peu arrangé au passage.

Or c'est ce message, et non la ligne du fichier, qui voyagera sur le réseau dans la partie 2. Avant de centraliser quoi que ce soit, il faut donc savoir le lire. C'est le but de ce chapitre, le dernier de la première partie : prendre un message syslog, le poser sous la loupe, et le démonter pièce par pièce.

Tout se passe sur `SRV-WEB`, que vous connaissez bien.

### Ce que logger envoie vraiment

Vous connaissez `logger`, qui écrit un message dans le journal. Il a une option bien pratique pour notre enquête : `-s` (comme *stderr*, la sortie d'erreur), qui lui fait **afficher** le message qu'il envoie, en plus de l'envoyer. Essayons, et regardons dans la foulée la ligne que rsyslog en a tirée :

```console
root@srv-web:~# logger -s -t brulerie "Torrefaction du lot 43 terminee"
<13>Dec 23 13:20:10 brulerie: Torrefaction du lot 43 terminee
root@srv-web:~# tail -n 1 /var/log/syslog
Dec 23 13:20:10 srv-web brulerie: Torrefaction du lot 43 terminee
```

Comparez les deux lignes. Elles se ressemblent beaucoup, mais pas tout à fait :

- le message envoyé commence par un drôle de `<13>`, que le fichier ne montre pas ;
- la ligne du fichier contient le nom de la machine, `srv-web`, que le message ne contient pas.

Pour le nom de la machine, rien de mystérieux : `logger` parlait au démon de **sa propre machine**. Inutile de lui dire où il se trouve, il le sait ! C'est rsyslog qui a ajouté `srv-web` en écrivant la ligne. Le `<13>`, lui, a fait le chemin inverse : rsyslog l'a lu, s'en est servi… et ne l'a pas recopié. Ce petit nombre entre chevrons est pourtant la pièce la plus importante du message. Il porte un nom : le **PRI**, pour *priority*.

### Le PRI : deux étiquettes dans un seul nombre

Souvenez-vous du chapitre 3 : chaque message syslog porte deux étiquettes, une **catégorie** (la *facility* : de quelle partie du système vient le message) et une **gravité** (la *severity* : à quel point c'est grave). Par défaut, `logger` envoie ses messages en `user.notice`. Et pourtant, le message ne contient ni le mot `user`, ni le mot `notice`. Tout est dans le `<13>`.

Le principe est d'une simplicité redoutable. Chaque catégorie et chaque gravité a un **numéro**, et le PRI se calcule ainsi :

**PRI = catégorie × 8 + gravité**

Les numéros des gravités, vous les avez déjà vus au chapitre 4, sur le routeur Cisco :

| Gravité | Nom | Signification |
|---------|-----|---------------|
| 0 | `emerg` | le système est inutilisable |
| 1 | `alert` | il faut agir immédiatement |
| 2 | `crit` | situation critique |
| 3 | `err` | erreur |
| 4 | `warning` | avertissement |
| 5 | `notice` | normal, mais notable |
| 6 | `info` | pour information |
| 7 | `debug` | messages de mise au point |

Ceux des catégories sont nouveaux. Les voici, avec le nom que leur donne `logger`, et l'usage que prévoit la norme :

| Catégorie | Nom | Usage |
|-----------|-----|-------|
| 0 | `kern` | le noyau |
| 1 | `user` | les programmes ordinaires |
| 2 | `mail` | la messagerie |
| 3 | `daemon` | les services du système |
| 4 | `auth` | sécurité et authentification |
| 5 | `syslog` | le démon syslog lui-même |
| 6 | `lpr` | l'impression |
| 7 | `news` | les forums Usenet |
| 8 | `uucp` | UUCP, un ancêtre des échanges de fichiers |
| 9 | `cron` | les tâches planifiées |
| 10 | `authpriv` | sécurité et authentification (informations sensibles) |
| 11 | `ftp` | le serveur FTP |
| 12 à 15 | — | horloge, audit, alertes : réservées, sans nom dans `logger` |
| 16 à 23 | `local0` à `local7` | libres, à la disposition de l'administrateur |

Faisons le calcul pour notre message : la catégorie `user` vaut 1 et la gravité `notice` vaut 5, donc 1 × 8 + 5 = **13**. C'est bien notre `<13>` !

Vérifions avec un autre message, en choisissant nous-mêmes les étiquettes : la catégorie libre `local0` et la gravité `warning`, pour notre fameux badge refusé.

```console
root@srv-web:~# logger -s -p local0.warning -t brulerie "Badge refuse a la porte de l'atelier"
<132>Dec 23 13:20:10 brulerie: Badge refuse a la porte de l'atelier
```

`local0` vaut 16 et `warning` vaut 4 : 16 × 8 + 4 = 128 + 4 = **132**. Le compte est bon.

::: question
Et dans l'autre sens ? Si je lis `<132>` dans un message, comment je retrouve les deux étiquettes ?
:::

On fait la division par 8. Le **quotient** donne la catégorie, et le **reste** la gravité : 132 = 16 × 8 + 4, donc catégorie 16 (`local0`), gravité 4 (`warning`). C'est pour cela que la multiplication se fait par 8 : comme il y a exactement huit gravités, de 0 à 7, le reste de la division ne peut jamais déborder sur la catégorie. Les deux étiquettes sont rangées dans le même nombre sans jamais se mélanger.

Amusons-nous à chercher les extrêmes. Le plus grand PRI possible, c'est la dernière catégorie avec la gravité la plus faible, `local7.debug`. Et le plus petit, `kern.emerg`, qui devrait donner 0 × 8 + 0 = 0. Pour ne pas encombrer le journal de messages d'essai, ajoutons l'option `--no-act`, qui demande à `logger` de tout préparer sans rien envoyer : avec `-s`, il nous montre le message, et c'est tout.

```console
root@srv-web:~# logger --no-act -s -p local7.debug -t brulerie "Essai"
<191>Dec 23 13:20:10 brulerie: Essai
root@srv-web:~# logger --no-act -s -p kern.emerg -t brulerie "Essai"
<8>Dec 23 13:20:10 brulerie: Essai
```

Le premier donne bien 23 × 8 + 7 = **191** : la norme le confirme, un PRI va de 0 à 191, jamais plus. Mais le second nous réserve une surprise : `<8>`, et non `<0>` ! 8, c'est 1 × 8 + 0, c'est-à-dire `user.emerg`. `logger` a remplacé `kern` par `user`. Ce n'est pas un caprice : la catégorie `kern` est réservée au noyau, et aucun programme ordinaire n'a le droit de s'en servir. Sa documentation le dit en toutes lettres, la catégorie `kern` *cannot be generated from userspace process*. Sans cette précaution, n'importe quel programme pourrait se faire passer pour le noyau.

::: remember
Le PRI, c'est le nombre entre chevrons au début d'un message : **catégorie × 8 + gravité**. Pour le décoder, on divise par 8 : le quotient est la catégorie, le reste la gravité. Il va de 0 à 191.
:::

### Le format BSD (RFC 3164)

Revenons au message complet. Ce que `logger` envoyait à son propre démon était une version abrégée, sans nom de machine. Quand un message doit partir **sur le réseau**, vers un autre serveur, il doit être complet. Et là, deux formats existent, décrits par deux documents de l'IETF, l'organisme qui rédige les normes d'Internet : la **RFC 3164** et la **RFC 5424**.

Commençons par l'ancien. `logger` sait le produire avec l'option `--rfc3164`. Ajoutons `--id` pour qu'il y glisse un numéro de processus (ici 4242, choisi par nous), et toujours `--no-act`, puisque nous n'avons pas encore de serveur à qui l'envoyer :

```console
root@srv-web:~# logger --no-act -s --rfc3164 --id=4242 -p local0.err -t brulerie "Four numero 2 en surchauffe"
<131>Dec 23 13:20:10 srv-web brulerie[4242]: Four numero 2 en surchauffe
```

Démontons-le :

| Morceau | Exemple | Rôle |
|---------|---------|------|
| PRI | `<131>` | catégorie et gravité : 16 × 8 + 3, `local0.err` |
| horodatage | `Dec 23 13:20:10` | la date et l'heure, en heure locale |
| nom d'hôte | `srv-web` | la machine qui a produit le message |
| étiquette | `brulerie[4242]:` | le programme, son numéro de processus entre crochets, et deux-points |
| contenu | `Four numero 2 en surchauffe` | le texte libre du message |

Vous reconnaissez la ligne de `/var/log/syslog` : c'est exactement ce format, moins le PRI. rsyslog écrit ses fichiers dans le format du vieux syslog des années 1980, celui des systèmes BSD, d'où son nom de « format BSD ».

::: question
Pourquoi « décrit par » une RFC, et pas « défini par » ?
:::

Parce que la RFC 3164 est arrivée **après** la bataille. Syslog est né au début des années 1980, sans norme, et chacun l'a implanté à sa façon. En 2001, la RFC 3164 s'est contentée de décrire ce que faisaient les programmes de l'époque : elle le dit elle-même, elle décrit *the observed behavior of the syslog protocol*. Ce n'est pas une norme, mais un simple document d'information. Et cela se voit à ses défauts, que nous avons déjà croisés :

- l'horodatage n'a **pas d'année**, pas de fuseau horaire, pas de fraction de seconde (et un jour inférieur à 10 s'écrit avec une espace devant, `Dec  5`) ;
- l'étiquette ne doit pas dépasser 32 caractères ;
- un message entier ne doit pas dépasser 1024 octets ;
- et le texte s'en tient, par tradition, à l'ASCII sur sept bits : pas d'accents.

### Le format moderne (RFC 5424)

En 2009, l'IETF a enfin publié une véritable norme pour syslog, la **RFC 5424**, qui remplace officiellement la 3164. Son format est plus rigoureux, et beaucoup plus riche. `logger` le produit avec l'option `--rfc5424`. Profitons-en pour remplir un champ qui n'existe que dans ce format, le **MSGID**, avec l'option `--msgid` :

```console
root@srv-web:~# logger --no-act -s --rfc5424 --msgid BADGE -p local0.warning -t brulerie "Badge refuse a la porte de l'atelier"
<132>1 2026-12-23T13:20:10.376000+00:00 srv-web brulerie - BADGE [timeQuality tzKnown="1" isSynced="0"] Badge refuse a la porte de l'atelier
```

C'est plus long, mais chaque morceau est séparé du suivant par une espace, et toujours à la même place :

| Champ | Exemple | Rôle |
|-------|---------|------|
| PRI | `<132>` | catégorie et gravité, comme avant |
| VERSION | `1` | la version du format : 1 pour la RFC 5424 |
| TIMESTAMP | `2026-12-23T13:20:10.376000+00:00` | la date **complète** : année, fraction de seconde et décalage horaire |
| HOSTNAME | `srv-web` | la machine |
| APP-NAME | `brulerie` | le programme |
| PROCID | `-` | le numéro de processus (ici absent) |
| MSGID | `BADGE` | le **type** de message, choisi par le programme |
| STRUCTURED-DATA | `[timeQuality …]` | des données structurées, entre crochets |
| MSG | `Badge refuse a la porte de l'atelier` | le texte libre |

Trois choses méritent qu'on s'y arrête.

**L'horodatage, d'abord.** Il a enfin son année, ses fractions de seconde et son fuseau : `+00:00` signifie que l'heure est donnée en temps universel. Plus aucune confusion possible entre le 31 décembre et le 2 janvier, ni entre deux machines réglées sur des fuseaux différents.

**Le tiret, ensuite.** Dans ce format, aucun champ n'est facultatif : ils sont tous là, toujours dans le même ordre. Quand un champ n'a pas de valeur, on y met un tiret, `-`, que la norme appelle la **valeur nulle** (*NILVALUE*). Ici, nous n'avons pas demandé de numéro de processus, d'où le `-` du champ PROCID. C'est grâce à cette règle qu'un programme peut découper le message sans risque d'erreur : le cinquième mot est toujours le programme, le sixième toujours le numéro de processus, et ainsi de suite.

**Le MSGID, enfin.** Il joue le même rôle que le mnémonique d'un message Cisco ou que le numéro d'un événement Windows : une étiquette courte et stable qui dit **de quoi** parle le message, quel que soit son texte. Un collecteur pourra ainsi compter les `BADGE` sans avoir à lire les phrases.

### Les données structurées

Reste le champ le plus original de la RFC 5424 : les **données structurées** (*STRUCTURED-DATA*). Ce sont des informations rangées sous forme de paires `nom="valeur"`, dans un élément entre crochets qui porte lui-même un nom.

`logger` en ajoute un de lui-même, `timeQuality`, qui décrit la qualité de l'horloge de la machine :

- `tzKnown="1"` : la machine connaît son fuseau horaire ;
- `isSynced="0"` : son horloge **n'est pas synchronisée** sur une source de temps fiable.

Tiens, tiens… Notre serveur avoue donc lui-même que son heure n'est pas digne de confiance. C'est exactement ce que nous disait l'astérisque des horodatages du routeur Cisco au chapitre 4. Gardez cela en tête : nous réglerons les horloges de tout le réseau dans la partie 4, et ce `isSynced` passera alors à `1`.

Nous pouvons aussi ajouter nos propres données, avec `--sd-id` (le nom de l'élément) suivi d'autant de `--sd-param` (les paires) que nécessaire. Annonçons que le lot 43, sorti du four 2, est prêt pour l'emballage :

```console
root@srv-web:~# logger --no-act -s --rfc5424 --sd-id brulerie@32473 --sd-param 'lot="43"' --sd-param 'four="2"' -t brulerie "Lot pret pour l'emballage"
<13>1 2026-12-23T13:20:10.376000+00:00 srv-web brulerie - - [timeQuality tzKnown="1" isSynced="0"][brulerie@32473 lot="43" four="2"] Lot pret pour l'emballage
```

Notre élément `[brulerie@32473 lot="43" four="2"]` s'est placé juste après celui de `logger`. Un programme qui recevra ce message n'aura pas à chercher le numéro du lot dans une phrase : il lui suffira de lire le paramètre `lot`.

::: question
Que vient faire ce `@32473` derrière le nom ?
:::

Pour éviter que deux entreprises choisissent le même nom d'élément pour des choses différentes, la RFC 5424 exige que tout nom « maison » soit suivi d'une arobase et du **numéro d'entreprise privé** de son auteur, un numéro que l'IANA, qui gère les numéros d'Internet, attribue à chaque organisation qui en fait la demande. Le numéro 32473 n'appartient à personne : l'IANA l'a réservé pour les exemples de documentation, et c'est celui qu'utilise la RFC elle-même. Une vraie Brûlerie Mirabelle demanderait le sien. Seuls les quelques éléments définis par la norme, comme `timeQuality`, s'écrivent sans arobase.

Et si aucune donnée structurée n'est présente ? La règle de la valeur nulle s'applique là aussi. L'option `--rfc5424=notq` demande à `logger` de ne pas ajouter son `timeQuality` ; sans MSGID ni numéro de processus, notre message aligne alors trois tirets à la suite :

```console
root@srv-web:~# logger --no-act -s --rfc5424=notq -t brulerie "Lot pret pour l'emballage"
<13>1 2026-12-23T13:20:10.376000+00:00 srv-web brulerie - - - Lot pret pour l'emballage
```

Les trois tirets sont, dans l'ordre, le PROCID, le MSGID et le STRUCTURED-DATA.

::: remember
Un message RFC 5424 aligne toujours les mêmes champs, dans le même ordre : `<PRI>VERSION TIMESTAMP HOSTNAME APP-NAME PROCID MSGID STRUCTURED-DATA MSG`. Un champ vide vaut `-`. Les données structurées s'écrivent `[nom@numéro param="valeur" …]`.
:::

### Et Cisco ? Et Windows ?

Au chapitre 4, je vous avais promis de démêler les deux *facilities* d'un message Cisco. Reprenons l'un de ceux que nous avons provoqués sur le commutateur `SW-SERVEURS` :

```
%LINK-3-UPDOWN: Interface FastEthernet0/4, changed state to up
```

- `LINK` est la *facility* **de Cisco** : le morceau du logiciel IOS qui parle. Elle fait partie du **texte** du message.
- `3` est la gravité, la même que celle de syslog : `err`.
- La catégorie **syslog**, celle qui entre dans le calcul du PRI, ne se voit pas dans le texte. L'équipement la choisit au moment d'envoyer le message à un serveur, et la documentation de Cisco donne sa valeur par défaut : `local7`.

Ce message partira donc sur le réseau avec le PRI 23 × 8 + 3 = **187**. Et le `%LINEPROTO-5-UPDOWN` qui le suit, de gravité 5, avec le PRI 23 × 8 + 5 = 189. Nous les verrons passer pour de vrai dans la partie 2, quand nos équipements Cisco auront un serveur à qui parler.

Quant à Windows, vous l'avez vu au chapitre précédent : il ne parle pas syslog du tout. Ses événements n'ont ni PRI, ni catégorie, et seulement cinq niveaux. Pour les faire entrer dans un collecteur syslog, il faudra un traducteur, qui choisira pour chaque événement une catégorie et une gravité. Ce sera aussi pour la partie 2.

::: summary
- Le message que reçoit le démon syslog n'est pas la ligne du fichier : rsyslog lit le **PRI**, ajoute le nom de la machine et réécrit le reste. `logger -s` affiche le message envoyé ; `--no-act` le prépare sans l'envoyer.
- **PRI = catégorie × 8 + gravité**, de 0 à 191. On le décode en divisant par 8 : le quotient donne la catégorie, le reste la gravité. `user.notice` donne 13, `local0.warning` 132, `local7.debug` 191.
- La catégorie `kern` est réservée au noyau : `logger` la remplace par `user`.
- Le **format BSD** (RFC 3164, 2001) décrit l'usage de l'époque : `<PRI>Mmm jj hh:mm:ss hôte étiquette[pid]: texte`, sans année ni fuseau, 1024 octets au plus.
- Le **format moderne** (RFC 5424, 2009) le remplace : `<PRI>1 horodatage-complet hôte programme pid msgid [données] texte`, où chaque champ vide vaut `-`.
- Les **données structurées** rangent des paires `nom="valeur"` ; un nom maison porte `@` et un numéro d'entreprise (32473 dans les exemples). `timeQuality` dit si l'horloge est synchronisée.
- Dans `%LINK-3-UPDOWN`, `LINK` est la *facility* de Cisco, pas celle de syslog ; un équipement Cisco envoie ses messages en catégorie `local7` par défaut.
:::
