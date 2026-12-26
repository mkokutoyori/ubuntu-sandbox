## La serrure de la galerie : les listes d'accès

Voici la ligne rouge du tableau blanc. Un visiteur doit pouvoir lire la Gazette. Il ne doit pas voir la caisse, ni le bureau d'Adèle, ni vos équipements.

### Une liste, lue de haut en bas

Vous connaissez déjà les listes d'accès : au chapitre 18, l'une d'elles choisissait qui a le droit de sonner à la porte SSH. C'était une liste **standard** : elle ne regarde que l'expéditeur. Il nous faut une liste **étendue**, qui regarde l'expéditeur, le destinataire et le sujet.

Trois lois, et tout le reste en découle :

1. on lit **de haut en bas** ;
2. la **première** règle qui correspond décide, et on arrête de lire ;
3. tout en bas, il y a une règle invisible : `deny ip any any`. **Ce qui n'est pas permis est interdit.**

### Où la poser ?

::: question
Il y a trois commutateurs et trois routeurs. Où met-on la liste ?
:::

Une liste étendue se pose **au plus près de l'expéditeur** : inutile de promener un paquet à travers le musée pour le jeter à l'arrivée. Tout ce qui sort de la galerie passe par la porte de la pièce, `interface Vlan40`, sur `SW-COEUR`. C'est là, à l'entrée (`in`) :

{{step:ch31-liste}}

{{step:ch31-lue}}

Le masque est écrit à l'envers, comme pour OSPF au chapitre 14 : `0.0.0.255` veut dire « les trois premiers nombres comptent, le dernier peu importe ». Et la dernière ligne est indispensable : sans elle, la règle invisible couperait aussi Internet.

Vous voyez les numéros, de dix en dix ? Ils permettent de glisser une règle au bon endroit plus tard : `15 deny …` se rangera entre `10` et `20`. Une liste *nommée* se retouche, ligne par ligne.

### Les deux faces de la preuve

Ce qui doit passer :

{{step:ch31-visiteur-internet}}

Ce qui ne doit pas passer :

{{step:ch31-visiteur-bloque}}

`Packet filtered`, répond la porte. Et elle compte :

{{step:ch31-compteurs}}

Chaque règle a son compteur. Une règle dont le compteur reste vide pendant six mois est soit inutile, soit mal écrite. Dans les deux cas, elle mérite une visite.

::: warning
L'ordre est tout. Mettez `permit ip any any` en première ligne, et les quatre refus en dessous ne seront **jamais lus**. La liste a l'air sévère, elle laisse tout passer, et personne ne s'en aperçoit : rien ne tombe en panne.
:::

### Exercice

Regardez maintenant de l'autre côté : Internet. Sur `R-ORVALLE`, écrivez une liste pour ce qui **entre** par `Gi0/0` : seulement les réponses à ce que nous avons demandé. Et une règle contre les menteurs : un paquet qui vient d'Internet et prétend être en `10.x.x.x`.

::: info
**Correction.**

{{step:ch31-ex-routeur}}

`established` reconnaît les paquets TCP qui *répondent*. Le ping, lui, se reconnaît à `echo-reply`, et le DNS à son port de départ, `53`. On sort toujours ?

{{step:ch31-ex-sortie}}

Et si, depuis Internet, quelqu'un se déguise en votre propre poste, `10.1.99.10` ?

{{step:ch31-ex-masque}}

{{step:ch31-ex-lue}}

Trois paquets, trois refus : le déguisement s'arrête à la porte.
:::

Cette liste a pourtant un défaut. `established` ne se **souvient** de rien : elle regarde un drapeau dans le paquet, et un drapeau, cela se peint. Il nous faut un gardien qui ait de la mémoire. C'est le chapitre suivant.

### En résumé

- De haut en bas, la première règle qui correspond décide, et tout le reste est refusé.
- Liste étendue : au plus près de l'expéditeur.
- On prouve ce qui passe **et** ce qui ne passe pas, puis on lit les compteurs.
- Une liste nommée se modifie ligne par ligne, grâce aux numéros.
- Aucun paquet venu d'Internet ne peut honnêtement porter une adresse de chez vous.
