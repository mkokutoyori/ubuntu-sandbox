## Ne croyez pas vos voisins sur parole

Au chapitre 14, les routeurs se sont trouvés tout seuls. C'était charmant. Au chapitre 16, deux routeurs ont décidé entre eux qui jouerait la passerelle. C'était élégant.

Dans les deux cas, personne n'a demandé de papiers.

### Le faux voisin

Imaginez un inconnu qui dit bonjour en langage OSPF, puis annonce : « Pour aller à la caisse, passez par moi, c'est plus court. » Tous les routeurs mettent leur carte à jour. C'est l'homme du milieu du chapitre 29, à l'échelle du musée entier.

Avec HSRP, c'est plus simple encore : « Bonjour, priorité 255, c'est moi la passerelle. »

La parade tient en un mot : un **secret partagé**. Chaque message est accompagné d'une empreinte calculée avec ce secret. Le secret, lui, ne voyage jamais.

### OSPF : le mot de passe des cartes

{{step:ch34-ospf-orvalle}}

Nous n'avons encore configuré qu'un seul côté. Attendons quarante-cinq secondes :

{{step:ch34-ospf-rompu}}

`3.3.3.3` a disparu. `R-RESERVES` dit bonjour comme avant, mais sans empreinte, et `R-ORVALLE` ne l'écoute plus. C'est exactement ce qui arriverait au faux voisin. Un vrai voisin sans papiers est traité comme un faux : c'est le but.

::: warning
Vous venez de couper les Réserves pendant quarante-cinq secondes. En production, on configure **l'autre bout en premier**, par la porte qui va se fermer, puis le sien, dans la même minute. Et `reload in 10`, bien sûr.
:::

{{step:ch34-ospf-reserves}}

{{step:ch34-ospf-voisins}}

`FULL`, à nouveau.

{{step:ch34-ospf-auth}}

::: warning
Vous croiserez une autre forme, sous `router ospf 1` : `area 0 authentication message-digest`. Elle exige des papiers sur **tous** les liens de la zone d'un seul coup. Ici, `R-SECOURS` partage la zone 0 avec `R-ORVALLE` et n'a pas de clé : il aurait disparu à son tour. Lien par lien, on ne coupe que celui que l'on configure.
:::

::: info
**MD5, encore ?** L'empreinte MD5 a vieilli. Les versions récentes acceptent mieux, avec une chaîne de clés et `hmac-sha-256`. Le principe est identique, et MD5 vaut infiniment mieux que rien : *rien*, c'est ce que l'on trouve dans la plupart des réseaux.
:::

### HSRP : les papiers de l'acteur

Même idée, une ligne de chaque côté :

{{step:ch34-hsrp-orvalle}}

{{step:ch34-hsrp-secours}}

{{step:ch34-hsrp-etat}}

`Standby router is 10.1.100.3` : les deux acteurs se reconnaissent. Pendant les quelques secondes où un seul avait la clé, chacun s'est cru seul en scène ; là encore, on enchaîne les deux commandes.

### Et là où il n'y a personne ?

Le secret protège les liens entre routeurs. Sur les autres, le mieux est de ne **rien dire du tout** : c'était le `passive-interface` du chapitre 14. Un routeur qui ne parle pas OSPF dans la galerie ne risque pas d'y rencontrer un faux voisin.

### Exercice

Sur `R-ORVALLE`, la clé est `Charpente-du-Musee-1874`. Sur `R-RESERVES`, un collègue a collé la même… avec une espace à la fin. Que verra-t-on ? Et par quelle commande le comprendre ?

::: info
**Correction.** Pas de voisin, et aucune erreur dans la configuration : les deux lignes ont l'air identiques. `show ip ospf interface` montre des deux côtés que l'authentification est active, donc la clé est suspecte ; `debug ip ospf adj` le dit clairement. On **retape** la clé des deux côtés, on ne la relit pas.
:::

### En résumé

- Sans authentification, un protocole croit le premier qui parle sa langue.
- Un secret partagé, des deux côtés, avec le **même numéro** de clé.
- On configure les deux bouts dans la même minute, en commençant par le plus éloigné.
- Là où il n'y a pas de voisin légitime : `passive-interface`.
