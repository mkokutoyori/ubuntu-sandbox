## Verrouiller les prises : spanning-tree, trunks et prises vides

L'intrus avait noté une troisième ligne : la prise de la galerie parle à ses visiteurs le langage des commutateurs. Pourquoi s'en inquiéter ?

### Trois portes dérobées

**Devenir la racine.** Au chapitre 10, l'élection se gagnait avec le plus petit numéro. Rien n'interdit à une machine de la galerie de se présenter avec un numéro plus petit encore. Elle devient la racine, et l'arbre se redessine **autour d'elle** : le trafic du musée passe par la chaise pliante.

**Devenir un trunk.** DTP propose à qui le demande de transformer la prise en trunk. Et un trunk, c'est *toutes* les pièces d'un coup.

**La double étiquette.** Un message peut porter deux étiquettes, l'une dans l'autre, comme deux enveloppes. Si l'enveloppe extérieure est celle du VLAN **natif**, le premier commutateur l'ôte sans réfléchir, et le second lit celle de dedans. Vous avez déjà la parade : au chapitre 9, nous avons fait du 999, une pièce vide, le VLAN natif. Aucun poste n'y habite, aucune enveloppe ne peut donc partir de là.

Et la plus bête de toutes : **une prise libre, allumée**, dans le VLAN 1, au fond d'un couloir.

{{step:ch30-libres}}

### On ferme

{{step:ch30-accueil}}

- `bpduguard enable` : si un commutateur se présente ici, la prise s'éteint. Un poste n'envoie jamais de BPDU ;
- `switchport nonegotiate` : la prise cesse de proposer DTP. Elle est en accès, elle le reste, et elle n'en discute plus ;
- `no cdp enable` : elle ne crie plus son nom, son modèle et sa version aux visiteurs ;
- les prises vides : en accès, rangées dans la pièce vide, **éteintes**. Trois précautions pour une seule prise, car un jour quelqu'un en rallumera une sans réfléchir.

{{step:ch30-prises}}

L'intrus repose son oreille, une minute entière :

{{step:ch30-silence}}

Plus un mot de CDP ni de DTP.

### Une répétition générale

::: question
Comment savoir que BPDU Guard marche, sans attendre un vrai pirate ?
:::

Comme pour un exercice d'incendie : on choisit le moment, et on tire la sonnette. Le câble de secours entre l'atelier et l'accueil est parfait. Il est en réserve, personne ne s'en sert, et **un commutateur** se trouve au bout. Faisons comme si c'était la prise d'un poste :

{{step:ch30-repetition}}

{{step:ch30-tombe}}

Deux secondes, un BPDU, et la prise est éteinte. Voilà ce qui arrivera au petit commutateur à neuf euros que quelqu'un glissera un jour sous son bureau. On remet tout en place :

{{step:ch30-releve}}

{{step:ch30-releve-vu}}

`Altn BLK` : le câble de secours a repris sa place.

### Garder sa couronne

Reste le cœur. Il est la racine parce que nous l'avons choisi, et il ne doit jamais accepter qu'un commutateur en dessous de lui prétende mieux faire :

{{step:ch30-racine}}

{{step:ch30-racine-vue}}

`guard root` ne punit pas : tant que le prétendant insiste, la prise est mise en quarantaine ; dès qu'il se tait, elle revient toute seule.

| La protection | Où la poser | Ce qu'elle fait |
|---|---|---|
| BPDU Guard | sur les prises de **postes** | éteint la prise au premier BPDU |
| Root Guard | sur la racine, vers le **bas** | isole un prétendant au trône |

### Exercice

Appliquez le même traitement à `SW-ATELIER` et à la prise du serveur, sur `SW-COEUR`. Attention à ne pas éteindre un câble qui sert.

::: info
**Correction.**

{{step:ch30-ex-atelier}}

{{step:ch30-ex-coeur}}

À l'atelier, les prises 23 et 24 vont vers les autres commutateurs : on s'arrête à la 22.
:::

### En résumé

- Une prise de poste ne parle ni spanning-tree, ni DTP, ni CDP avec les gens.
- `bpduguard` éteint la prise où apparaît un commutateur ; `guard root` protège la racine.
- `nonegotiate` ne change pas le mode de la prise : il fait taire DTP.
- Une prise vide est en accès, dans une pièce vide, et éteinte.
- Une protection se teste, un jour choisi, sur un câble choisi.
