## Grand TP : la dernière porte

Jeudi soir, veille d'audit. Vous relisez votre propre rapport, content de vous. Et puis vous relisez la liste des équipements.

*Sept*. Vous en avez protégé six.

Le commutateur des Réserves est resté tel que nous l'avions laissé au chapitre 26 : bien administré, et grand ouvert. Une porte, derrière la filature, donne sur la rue. Un intrus n'a jamais besoin de la porte la mieux gardée.

### Le cahier des charges

Aux Réserves, il y a un seul poste, branché sur `Fa0/1`, et une seule sortie, `Gi0/1`. Il vous faut :

1. **un seul visage** sur la prise du poste, et la prise éteinte pour tout autre ;
2. **pas de commutateur** clandestin ;
3. **pas de faux standard** ni de voleur d'adresse ;
4. sur `R-RESERVES`, côté fibre : **rien que** le tunnel, OSPF, le ping, et le trafic du musée ;
5. la preuve que l'inventaire marche encore, et que la fibre est toujours chiffrée ;
6. un dernier essai depuis la galerie ;
7. tout **enregistré**, partout.

::: question
Dans quel VLAN sont-ils, aux Réserves ?
:::

Dans le VLAN 1 : il n'y a qu'une pièce, et nous ne l'avons jamais découpée. C'est donc lui qu'il faut protéger, et c'est aussi le premier chantier de l'an prochain.

À vous. La correction commence juste en dessous.

### Correction

La prise du poste, chapitres 28 et 30 :

{{step:ch37-reserves-port}}

Les imposteurs, chapitre 29 :

{{step:ch37-reserves-snoop}}

`Gi0/1`, vers le routeur, est la seule prise de confiance.

::: error
Si vous vous arrêtez là, tout semble marcher… pendant quelques minutes. Puis l'inventaire tombe. Relisez l'encadré du chapitre 29 : le poste des Réserves a une adresse **fixe**, il n'est donc dans aucun registre, et DAI jette tout ce qu'il annonce.
:::

Il faut l'inscrire à la main. Son visage :

{{step:ch37-visage}}

Et sa fiche, dans une liste d'un genre particulier, réservée à ARP. Cisco écrit le même visage autrement, par groupes de quatre :

{{step:ch37-reserves-fixe}}

La preuve, en obligeant le poste à tout oublier et à reposer ses questions :

{{step:ch37-poste}}

La fibre, chapitre 31 :

{{step:ch37-reserves-acl}}

`esp`, ce sont les paquets chiffrés ; `isakmp`, leur négociation. La cinquième ligne vous a peut-être échappé : une fois déchiffré, un paquet repasse sous les yeux de la liste, avec son adresse d'origine. Sans elle, le tunnel monte, et rien n'en sort.

### Les preuves

{{step:ch37-fibre}}

{{step:ch37-fibre-chiffree}}

Et la chaise pliante, une dernière fois :

{{step:ch37-dernier-essai}}

Relisez la même commande au chapitre 27. Ce jour-là, il y avait une porte SSH et une caisse. Ce soir : *Host seems down*.

Le serveur, lui, voit tout :

{{step:ch37-surveillance}}

Le routeur répond au veilleur, et la violation du chapitre 28 est archivée, avec son heure.

### On enregistre, partout

{{step:ch37-sauver-r-orvalle}}

{{step:ch37-sauver-r-secours}}

{{step:ch37-sauver-r-reserves}}

{{step:ch37-sauver-sw-coeur}}

{{step:ch37-sauver-sw-accueil}}

{{step:ch37-sauver-sw-atelier}}

{{step:ch37-sauver-sw-reserves}}

### Point de contrôle

Votre laboratoire est maintenant dans l'état de `labs/04-fin-partie-4.json`.

Vendredi, seize heures. L'homme au stylo rouge range ses papiers. Il a trouvé deux écarts, et vous les aviez déjà écrits. Il serre la main d'Adèle, puis la vôtre, un peu plus longtemps.

Dans le local technique, Adèle prend le chiffon et efface la dernière ligne du tableau blanc. Il reste une trace rouge. Elle hésite, et décide de la laisser.

### En résumé

- On protège **tous** les équipements : l'intrus choisit le moins bien gardé.
- Une machine à adresse fixe s'inscrit à la main dans une liste ARP, sinon DAI la rend muette.
- Une liste posée sur un tunnel doit laisser passer ESP, ISAKMP, **et** le trafic déchiffré.
- Une protection s'ajoute avec sa preuve, positive et négative.
