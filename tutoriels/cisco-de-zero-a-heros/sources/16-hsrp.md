## La doublure : HSRP

Au théâtre, le comédien principal a une doublure. Elle connaît le texte, elle porte le même costume, elle attend en coulisses. Si le titulaire se tord la cheville au deuxième acte, elle entre par l'autre côté, et la moitié du public ne remarque rien.

`R-SECOURS` attend en coulisses depuis le début du livre. Il est temps de lui apprendre le texte.

### Le problème d'une seule passerelle

`SW-COEUR` confie tout ce qui sort à `10.1.100.2`, `R-ORVALLE`. Si celui-ci meurt, il faut changer cette route. À la main. En courant.

Deux routeurs ne servent à rien si tout le monde n'en connaît qu'un. L'astuce de **HSRP** (*Hot Standby Router Protocol*, un protocole de Cisco) consiste à inventer un **troisième routeur, qui n'existe pas**. Il a une adresse IP, `10.1.100.6`, et même une adresse MAC. Tout le monde s'adresse à lui. Et les deux vrais routeurs se mettent d'accord : *à tout moment, l'un de nous deux joue ce rôle*.

<figure><img src="figures/hsrp.svg" alt="Deux routeurs réels se partagent l'adresse d'un routeur virtuel"/><figcaption>Le cœur ne connaît que le personnage, jamais l'acteur</figcaption></figure>

::: info
HSRP est propre à Cisco. Son équivalent normalisé s'appelle **VRRP** (RFC 5798) et fonctionne entre marques différentes ; un troisième, GLBP, fait travailler les deux routeurs à la fois. Les idées sont les mêmes, les commandes se ressemblent (`standby`, `vrrp`, `glbp`).
:::

### Apprendre le texte

Une doublure doit savoir faire **tout** ce que fait le titulaire : la sortie vers l'opérateur, la route vers les pièces du musée, le NAT.

{{step:ch16-secours}}

Aucune commande nouvelle, et c'est voulu : c'est la récapitulation des chapitres 6, 14 et 15. Notez que l'opérateur nous avait donné six adresses ; `R-SECOURS` a pris la `.3`.

### Entrer en scène

{{step:ch16-hsrp-orvalle}}

{{step:ch16-hsrp-secours}}

- `standby 1 ip 10.1.100.6` crée le personnage : le groupe 1, et son adresse ;
- `standby 1 priority 110` : la priorité est de 100 par défaut, la plus haute joue. `R-ORVALLE` est le titulaire ;
- `standby 1 preempt` : « si je reviens et que j'ai la plus haute priorité, je reprends ma place ». Sans ce mot, la doublure garderait le rôle.

Le journal montre l'audition : `Init`, `Speak` (« je me présente »), puis `Active` pour l'un et `Standby` pour l'autre.

{{step:ch16-lire}}

{{step:ch16-lire-secours}}

Ils se disent bonjour toutes les trois secondes. Dix secondes de silence, et la doublure entre en scène.

Il reste à dire à `SW-COEUR` de s'adresser au personnage plutôt qu'à l'acteur :

{{step:ch16-passerelle}}

{{step:ch16-avant}}

L'étape 2 montre `10.1.100.2` : derrière le personnage, c'est bien `R-ORVALLE` qui joue.

### Deuxième acte, une cheville se tord

{{step:ch16-panne}}

Comptez jusqu'à quinze.

{{step:ch16-releve}}

L'étape 2 est devenue `10.1.100.3`. Le site web répond toujours, et ni `SW-COEUR` ni aucun poste n'a changé quoi que ce soit.

{{step:ch16-journal}}

Neuf secondes environ entre la panne et la relève : le temps que le silence soit jugé suspect.

::: question
Et les conversations en cours ? Le téléchargement de Nour ?
:::

Coupées. Le carnet du NAT de `R-ORVALLE` a disparu avec lui, et la doublure sort avec une autre adresse publique. Il faut relancer. HSRP garantit que la porte reste ouverte, pas que la phrase en cours ne sera pas interrompue. (Des équipements plus gros savent aussi recopier le carnet.)

Le titulaire revient :

{{step:ch16-retour}}

{{step:ch16-reprise}}

`P` pour *preempt* : il a repris sa place tout seul.

### L'angle mort

Tout va bien ? Essayons une **autre** panne. Cette fois, ce n'est pas `R-ORVALLE` qui tombe, c'est sa liaison vers l'opérateur : un coup de pelleteuse dans la rue.

{{step:ch16-angle-mort}}

{{step:ch16-trou}}

Plus d'Internet, et la doublure ne bouge pas !

Mettez-vous à sa place. Elle entend le titulaire lui dire bonjour toutes les trois secondes, d'une voix claire. De son point de vue, tout va bien. Elle ne peut pas savoir qu'il est en scène, en costume, *et qu'il a perdu la voix*.

::: remember
La redondance que l'on n'a pas essayée panne par panne ne protège que de la panne qu'on a imaginée. Dressez la liste de tout ce qui peut mourir : le routeur, chaque câble, l'alimentation, l'opérateur. Puis **essayez-les**.
:::

### Exercice

Il faut que `R-ORVALLE` cède sa place quand il perd l'opérateur. IOS sait **surveiller** un objet et retirer des points de priorité à un routeur HSRP quand cet objet tombe. Avec `track 1 interface … line-protocol`, puis `standby 1 track 1 decrement …`, réglez le problème. De combien de points au minimum faut-il baisser la priorité ?

::: info
**Correction.** La priorité doit passer **sous** celle de la doublure : 110 moins 100, plus de 10 points. Prenons 20, pour être à l'aise.

{{step:ch16-ex-suivi}}

`Active -> Listen` : à la seconde où l'on pose la surveillance, `R-ORVALLE` constate que sa liaison est morte, tombe à 90, et s'efface.

{{step:ch16-ex-verif}}

La pelleteuse est repartie, on répare :

{{step:ch16-ex-retablir}}

Et comme `R-SECOURS` a aussi le mot `preempt`, tout cela marche dans les deux sens. Sans `preempt` **sur la doublure**, elle n'aurait pas pris la place d'un titulaire affaibli mais vivant. C'est le piège caché de cet exercice.
:::

### En résumé

- HSRP crée un routeur **virtuel** ; deux vrais routeurs s'entendent pour jouer son rôle.
- `standby 1 ip`, `priority`, `preempt` ; et les postes, ou le cœur, ne connaissent que l'adresse virtuelle.
- La doublure doit savoir faire tout ce que fait le titulaire : routes, NAT, et plus tard filtrage.
- `track` retire des points de priorité quand une liaison meurt ; il faut `preempt` des deux côtés.
- Un secours se teste, panne par panne.
