## TP : les Réserves rejoignent la maison

À la filature, `R-RESERVES` et `SW-RESERVES` ont leur serrure et une bannière. Rien d'autre. Pas d'heure, pas de journal, pas de supervision, et pour les configurer il faut prendre la voiture.

« Vous avez jusqu'à midi, dit Adèle. Après, il y a une école. »

### Le cahier des charges

Amenez les deux équipements des Réserves au niveau du musée :

1. **une adresse** pour `SW-RESERVES`, `10.2.0.3`, et une passerelle ;
2. **SSH seulement**, un compte à votre nom, et l'accès réservé au VLAN d'administration ;
3. **la même heure**, authentifiée ;
4. **les journaux** vers `SRV-MUSEE`, avec le nom de l'auteur de chaque commande ;
5. **le veilleur** SNMPv3, en lecture, pour le seul serveur ;
6. **les archives** automatiques sur le routeur.

Puis prouvez-le, depuis `PC-RESEAU` et `SRV-MUSEE`. Et prouvez aussi que **`PC-RESERVES`**, lui, n'entre pas.

::: question
Le serveur est de l'autre côté de la fibre. Ça change quelque chose ?
:::

Une chose, et elle est sournoise : l'adresse **d'où** partent l'heure et les journaux. `R-RESERVES` a une patte sur la fibre et une dans la filature. Fixez-la avec `ntp source` et `logging source-interface`, pour que le serveur reconnaisse toujours le même correspondant.

À vous. La correction commence juste en dessous.

### Correction

{{step:ch26-commutateur-adresse}}

{{step:ch26-routeur}}

{{step:ch26-commutateur}}

C'est long, et c'est *exactement* la même chose que pour les autres, à trois mots près. Vous l'avez sans doute collé depuis un fichier : bravo, vous venez d'inventer le **modèle de configuration**. La prochaine étape, le jour où vous aurez cinquante équipements, sera de laisser un programme le remplir à votre place.

{{step:ch26-archives}}

### Les preuves

La porte chiffrée est ouverte, la porte en verre est murée :

{{step:ch26-ssh}}

{{step:ch26-connexion}}

`Clock is synchronized` : le commutateur le plus éloigné du réseau est à l'heure du musée. Et depuis le poste de l'inventaire :

{{step:ch26-intrus}}

Enfin, le serveur reçoit bien les journaux des sept équipements, interroge les deux nouveaux, et leur donne l'heure :

{{step:ch26-serveur}}

### On enregistre, partout

{{step:ch26-sauver-r-orvalle}}

{{step:ch26-sauver-r-secours}}

{{step:ch26-sauver-r-reserves}}

{{step:ch26-sauver-sw-coeur}}

{{step:ch26-sauver-sw-accueil}}

{{step:ch26-sauver-sw-atelier}}

{{step:ch26-sauver-sw-reserves}}

### Point de contrôle

Votre laboratoire est maintenant dans l'état de `labs/03-fin-partie-3.json`.

Onze heures quarante. Sans avoir bougé de votre chaise, vous savez qui se connecte, qui change quoi, à quelle heure, et comment revenir en arrière. Sur le tableau blanc, Adèle coche la ligne « administration ».

Il n'en reste qu'une, celle qu'elle a écrite en rouge : **SERRURE GALERIE**.

« Demain, dit-elle, j'aimerais que vous fassiez une chose un peu bizarre. J'aimerais que vous nous attaquiez. »

### En résumé

- Un nouvel équipement reçoit le même modèle que les autres, puis les mêmes contrôles.
- L'adresse source des journaux et de l'heure se fixe, surtout quand le serveur est loin.
- Une preuve a deux faces : ce qui doit marcher, et ce qui doit être refusé.
