## Quelle heure est-il ? NTP

Mardi, en cherchant ce qu'avait fait Basile, vous avez comparé deux journaux. L'un disait 7 h 40, l'autre 7 h 46. Lequel avait raison ? *Aucun moyen de le savoir.*

Un musée d'automates aurait dû vous mettre la puce à l'oreille : la première chose que l'on fait, le matin, c'est remonter les pendules.

### Des horloges qui divaguent

{{step:ch21-heures}}

`No time source` : ce routeur a une horloge, comme un réveil de cuisine, et personne ne l'a jamais vérifiée. L'étoile devant l'heure veut dire exactement cela : *ne me croyez pas trop*. Donnons à un commutateur une heure fausse, pour que la suite serve à quelque chose :

{{step:ch21-derive}}

### Une horloge de référence

**NTP** (*Network Time Protocol*, RFC 5905) organise les horloges en étages, les **strates**. Au sommet, une horloge atomique ou un satellite. Ceux qui la lisent sont en strate 1, ceux qui lisent ceux-là en strate 2, et ainsi de suite. Plus le nombre est petit, plus on est près de la source.

Le serveur du musée donnera l'heure aux équipements. Sous Linux, c'est le travail de **chrony** :

{{step:ch21-serveur}}

::: info
`local stratum 8` : « même sans source extérieure, continue de donner l'heure, en te présentant modestement ». Dans votre entreprise, votre serveur suivra lui-même deux ou trois serveurs de référence sur Internet. Ici, l'important est que tout le monde soit d'accord **ensemble**.
:::

### Le fuseau, puis la source

{{step:ch21-fuseau}}

- `clock timezone CET 1 0` : une heure d'avance sur le temps universel ;
- `clock summer-time CEST recurring …` : et une de plus l'été, aux dates européennes ;
- `service timestamps log datetime msec localtime show-timezone` : chaque ligne du journal portera la date, les millièmes, et le fuseau écrit en clair.

{{step:ch21-client}}

Quelques minutes plus tard :

{{step:ch21-associations}}

`*` devant l'adresse : c'est elle qu'on suit. `377` dans la colonne `reach` : les huit dernières questions ont toutes reçu une réponse. Et l'étoile a disparu devant l'heure.

::: question
« Quelques minutes » ? Pour lire l'heure ?
:::

NTP ne *lit* pas l'heure, il la **mesure**. Il pose plusieurs questions, calcule le temps que met la réponse à revenir, et ne tranche que lorsqu'il est sûr de lui. Cette prudence est sa qualité.

### Une heure qu'on ne peut pas falsifier

Qui commande l'heure commande les journaux, et la validité des certificats. Un faux serveur de temps est une attaque discrète et redoutable. On demande donc au serveur de **signer** ses réponses, avec un secret partagé :

{{step:ch21-cles}}

{{step:ch21-authentifier}}

{{step:ch21-authentifie}}

`authenticated` : ces réponses viennent bien de lui.

Le commutateur qui retardait :

{{step:ch21-commutateur}}

{{step:ch21-commutateur-lu}}

Il est rentré dans le rang. Et vu du serveur :

{{step:ch21-clients}}

::: remember
Même heure partout, même fuseau partout, et fuseau **écrit** dans les journaux. Sans cela, une enquête sur trois équipements est un roman dont on aurait mélangé les pages.
:::

::: error
**`Clock is unsynchronized`, alors que le serveur répond au `ping`.** Laissez passer dix minutes. Puis vérifiez : le port UDP 123 est-il filtré ? la clé est-elle la même des deux côtés ? l'écart est-il énorme (plus d'un quart d'heure environ) ? NTP refuse de croire à un tel saut : réglez d'abord l'horloge à la main, avec `clock set`.
:::

### Exercice

Mettez à l'heure `SW-COEUR`, `SW-ATELIER` et `R-SECOURS`, avec authentification.

::: info
**Correction.**

{{step:ch21-ex-coeur}}

{{step:ch21-ex-atelier}}

{{step:ch21-ex-secours}}

{{step:ch21-ex-verif}}
:::

### En résumé

- Une heure sans source n'est qu'une opinion ; l'étoile devant l'heure le rappelle.
- NTP mesure, compare et ajuste : il lui faut quelques minutes.
- Fuseau et horodatage complets : `clock timezone`, `service timestamps log datetime msec localtime show-timezone`.
- `ntp authenticate` et une clé, pour ne pas croire n'importe qui.
- On vérifie avec `show ntp status` : `synchronized`.
