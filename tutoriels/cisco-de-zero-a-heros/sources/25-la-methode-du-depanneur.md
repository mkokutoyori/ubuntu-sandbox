## La méthode du dépanneur

Jeudi, 10 h 20. « Ça ne marche pas. »

Nour est debout devant votre bureau. Vous sentez votre main glisser vers le clavier et taper la première commande qui vous vient. *Arrêtez cette main.*

Ce chapitre ne contient presque aucune commande nouvelle. Il contient quelque chose de plus utile : un **ordre**.

### Cinq questions avant de toucher

1. **Qu'est-ce qui ne marche pas, exactement ?** « La caisse ne s'ouvre pas » n'est pas « Internet est coupé ».
2. **Pour qui ?** Une personne, une pièce, tout le monde ?
3. **Depuis quand ?** Et qu'est-ce qui a changé à ce moment-là ?
4. **Qu'est-ce qui marche encore ?** C'est la question la plus rentable : elle innocente d'un coup la moitié du réseau.
5. **Peut-on le reproduire ?**

### Monter l'escalier

Ensuite, on suit le paquet, du câble vers l'application, et l'on s'arrête à la première marche qui cède :

<figure><img src="figures/escalier.svg" alt="Les étages du dépannage : câble, VLAN, adresse, passerelle, route, filtre, application"/><figcaption>On monte, et on s'arrête à la première marche cassée</figcaption></figure>

::: remember
**Une seule modification à la fois.** Si elle ne répare rien, on la **défait** avant d'essayer autre chose. Sinon, au bout d'une heure, on a la panne d'origine plus quatre pannes à soi.
:::

### Premier cas : la caisse de Nour

Pour jouer le jeu, collez cette ligne sans la lire :

{{step:ch25-panne-un}}

{{step:ch25-un-symptome}}

*Pour qui ?* Nour seulement. *Qu'est-ce qui marche ?* Tout le reste du musée. Le problème est donc tout près d'elle. Première marche, la prise :

{{step:ch25-un-physique}}

`Access Mode VLAN: 40 (VISITEURS)`. Trente secondes, deux marches, et c'est trouvé.

{{step:ch25-un-repare}}

{{step:ch25-un-verif}}

### Deuxième cas : les Réserves ont disparu

{{step:ch25-panne-deux}}

{{step:ch25-deux-symptome}}

Le `traceroute` est très bavard, si on sait l'écouter. Étape 2, `R-ORVALLE` : normal. Étape 3 : `203.0.113.1`, **l'opérateur** ! Le trafic des Réserves devrait prendre la fibre, et il part sur Internet. C'est donc que `R-ORVALLE` **ne connaît plus** le chemin, et qu'il se rabat sur sa route par défaut.

La fibre est-elle coupée ?

{{step:ch25-deux-couches}}

Non : elle est `up/up`, et l'autre bout répond. Les marches du bas sont bonnes. On monte : le routage.

{{step:ch25-deux-voisins}}

Il manque un voisin. `R-RESERVES` n'est plus là, alors que le câble fonctionne. Au chapitre 14, nous avions dressé la liste de ce qui doit être **identique** des deux côtés. Comparons :

{{step:ch25-deux-comparer}}

{{step:ch25-deux-comparer-reserves}}

`Hello 5` d'un côté, `Hello 10` de l'autre. Ils se disent bonjour à des rythmes différents, et OSPF refuse poliment de faire connaissance.

{{step:ch25-deux-repare}}

{{step:ch25-deux-verif}}

::: question
Et comment savoir lequel des deux avait tort ?
:::

Le journal des commandes du chapitre 22, ou `show archive config differences` du chapitre 24. *Voilà* pourquoi nous les avons installés avant d'en avoir besoin.

### Troisième cas : « c'est le réseau »

Adèle ne parvient pas à ouvrir un nouveau logiciel. L'éditeur, au téléphone, est formel : « c'est votre réseau ». Rien dans vos commandes `show` ne l'indique. Il faut **voir** les paquets.

On ne peut pas lancer une capture sur le poste d'Adèle pendant qu'elle travaille. Mais on peut demander au commutateur de recopier sa prise vers la vôtre. C'est la **recopie de port**, ou SPAN :

{{step:ch25-span}}

{{step:ch25-span-vu}}

{{step:ch25-ecoute}}

{{step:ch25-direction}}

{{step:ch25-ecoute-lue}}

Le poste d'Adèle appelle `10.1.50.21`, et personne ne répond : le serveur du musée est en **`.20`**. L'éditeur a mal rempli sa configuration. Vous lui envoyez la capture, sans commentaire. Il rappelle dans l'heure, moins formel.

{{step:ch25-span-fin}}

::: warning
Cette recopie est un outil d'écoute. On ne s'en sert que pour dépanner, en prévenant la personne, le temps nécessaire, et **on l'arrête**. Une recopie de port oubliée fait partie des constats d'audit classiques.
:::

### Exercice

Collez cette panne, puis trouvez-la seul, marche par marche :

{{step:ch25-ex-panne}}

{{step:ch25-ex-symptome}}

::: info
**Correction.** Seule la billetterie est touchée, la prise est dans le bon VLAN, le poste a son adresse. On monte d'une marche : son VLAN traverse-t-il jusqu'au carrefour ?

{{step:ch25-ex-diagnostic}}

Le `10` manque sur `Po1`, et on s'arrête au deuxième tableau, celui de la liste autorisée.

{{step:ch25-ex-repare}}

{{step:ch25-ex-verif}}
:::

### En résumé

- Cinq questions avant de toucher au clavier, dont « qu'est-ce qui marche encore ? ».
- On monte du câble vers l'application, et on s'arrête à la première marche cassée.
- Une modification à la fois, défaite si elle ne sert à rien.
- Quand deux équipements refusent de se parler, on les **compare**.
- Quand on ne trouve pas, on regarde passer les paquets. Et on range l'outil après.
