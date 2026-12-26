## Un gardien qui a de la mémoire : le pare-feu à zones

Firmin n'a pas de liste. Quand quelqu'un sort fumer une cigarette, il retient son visage, et le laisse rentrer. Si un inconnu affirme « je ressors juste cinq minutes », il répond : « Je ne vous ai jamais vu sortir. »

C'est exactement la différence entre une liste d'accès et un pare-feu **à états** : le second se **souvient** des conversations.

### Des zones plutôt que des interfaces

Le pare-feu d'IOS, le *Zone-Based Firewall*, raisonne par **zones**. On range chaque interface dans une zone, puis on dit ce qui peut aller de l'une à l'autre. Tout ce qu'on n'a pas dit est interdit.

<figure><img src="figures/zones.svg" alt="La zone INTERNE parle à la zone INTERNET ; seules les réponses reviennent"/><figcaption>On écrit une seule règle, l'aller ; le retour se mérite</figcaption></figure>

Quatre étages, à lire de haut en bas :

1. les **zones** : `INTERNE`, `INTERNET` ;
2. une **classe** : *quel trafic ?* (`class-map`) ;
3. une **politique** : *qu'en fait-on ?* `inspect` veut dire « laisse passer, et souviens-toi » (`policy-map`) ;
4. une **paire** : *dans quel sens ?* (`zone-pair`).

{{step:ch32-zones}}

::: error
Dès qu'une interface entre dans une zone, elle cesse de parler aux interfaces qui n'en ont pas. Si vous oubliez `Gi0/2`, la fibre des Réserves se coupe à l'instant où vous rangez `Gi0/1`. On prépare **toute** la configuration, puis on range les interfaces en dernier.
:::

{{step:ch32-paires}}

Une seule paire. Il n'y a pas de paire `INTERNET` vers `INTERNE`, et c'est voulu.

### Le gardien à l'œuvre

{{step:ch32-sortie}}

{{step:ch32-sessions}}

Voilà sa mémoire : qui a parlé à qui, sur quel port, et où en est la conversation. La page de la Gazette est revenue **parce que** la demande figure dans ce carnet, et non parce qu'un drapeau était levé.

Et depuis Internet, à froid ?

{{step:ch32-entrant}}

`filtered` : pas même un refus. Le silence.

{{step:ch32-defaut}}

`class-default … Drop` : la règle invisible des listes d'accès, écrite cette fois en toutes lettres.

::: question
On garde aussi la liste du chapitre 31 ?
:::

Oui. La liste jette tout de suite, et à peu de frais, ce qui est manifestement faux. Le pare-feu réfléchit au reste. On appelle cela la **défense en profondeur** : deux serrures différentes, parce qu'une seule finira bien par céder.

### Exercice

Vous avez deux routeurs. Que se passe-t-il le jour où `R-ORVALLE` tombe ? Tirez-en les conséquences.

::: info
**Correction.** HSRP fait son travail, `R-SECOURS` entre en scène… et le musée se retrouve sur Internet **sans pare-feu**, un jour de panne, quand personne ne regarde. Une doublure doit porter les mêmes serrures que le titulaire :

{{step:ch32-ex-secours}}

{{step:ch32-ex-vu}}
:::

### En résumé

- Une liste d'accès regarde chaque paquet ; un pare-feu à états se souvient des conversations.
- Zones, classe, politique, paire : *entre qui, quoi, que faire, dans quel sens*.
- `inspect` ouvre l'aller et se charge du retour.
- Une interface hors zone ne parle plus à une interface dans une zone.
- Le routeur de secours reçoit les mêmes protections que le premier.
