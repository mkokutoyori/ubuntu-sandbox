## Trois marques, une seule langue

Tréval parle à Kermaric, Kermaric parle à Ancelin. Il manque un côté au triangle : Ancelin et Tréval, un Huawei et un FortiGate. Ancelin attend toujours de pouvoir ouvrir l'application de commandes ; aujourd'hui, le petit épeautre passe en priorité.

Vous connaissez chaque équipement séparément. Ce chapitre vous apprend à passer de l'un à l'autre sans vous perdre, parce que dans la vraie vie, l'équipement d'en face est *toujours* de l'autre marque.

### Le dictionnaire

Les trois constructeurs parlent la même langue sur le fil : elle s'appelle IKE, et une RFC la décrit. Mais dans leurs menus, chacun a baptisé les pièces à sa façon.

| L'idée | Cisco IOS | Huawei VRP | FortiGate |
|---|---|---|---|
| Algorithmes de phase 1 | `isakmp policy` (v1), `ikev2 proposal` (v2) | `ike proposal` | `proposal`, `dhgrp` dans phase1 |
| Le correspondant | `set peer` et `ikev2 profile` | `ike peer` | `remote-gw` dans phase1 |
| La clé pré-partagée | `isakmp key`, `ikev2 keyring` | `pre-shared-key` | `psksecret` |
| Algorithmes de phase 2 | `transform-set` | `ipsec proposal` | `proposal` dans phase2 |
| Quoi protéger | crypto ACL | `security acl` | `src-subnet`, `dst-subnet` |
| PFS | `set pfs` | `pfs` | `pfs`, `dhgrp` dans phase2 |
| L'assemblage | `crypto map` | `ipsec policy` | l'interface de tunnel |
| La mise en service | `crypto map` sur l'interface | `ipsec policy` sur l'interface | route et politiques |

::: warning
Trois faux amis. Une *policy* Cisco, ce sont des algorithmes ; une *policy* Huawei, c'est l'assemblage ; une *policy* FortiGate, c'est une règle de pare-feu. Et `proposal` désigne la phase 1 ou la phase 2 selon l'endroit où vous le lisez. Au téléphone, dites « phase 1 » et « phase 2 », jamais « la policy ».
:::

Les unités aussi se traduisent. `modp2048`, `MODP-2048`, `group 14`, `dh group14`, `dhgrp 14` : c'est la même chose. `ECP-256` et groupe 19 aussi. Quand un partenaire vous envoie sa fiche, commencez par la réécrire dans **vos** mots.

### La feuille

| | Tréval | Ancelin |
|---|---|---|
| Passerelle | `203.0.113.2` | `203.0.113.14` |
| Réseau | `10.10.0.0/24` | `10.30.0.0/24` |
| Phase 1 | IKEv2, AES-256, SHA-256, groupe 19 | *idem* |
| Clé | `Epeautre-Gris-3315` | *idem* |
| Phase 2 | ESP, AES-256, SHA-256, PFS groupe 19 | *idem* |

### Ancelin

{{step:ch12-huawei-phase1}}

Presque tout est familier. Deux nouveautés par rapport au chapitre 6 :

- `integrity-algorithm` : IKEv2 distingue l'algorithme qui **scelle** les messages de celui qui **fabrique les clés**. En IKEv1, `authentication-algorithm` faisait les deux ;
- `undo version 1` au lieu d'`undo version 2`. Un `ike peer` neuf répond aux deux versions, et ouvre toujours en IKEv2 ; on **retire** celle dont on ne veut pas. C'est une façon de penser très Huawei : on ne choisit pas, on élimine.

La proposition 10 reste en place pour Kermaric. Chaque `ike peer` désigne la sienne : les deux tunnels ne se mélangent pas.

{{step:ch12-huawei-phase2}}

Même `ipsec policy MOULINS`, nouvelle ligne `20` : le même principe que la crypto map. L'`ipsec proposal` du chapitre 6 ressert telle quelle. Et le dernier tableau résume les deux correspondants : un `v1`, un `v2`.

### Tréval

Le tunnel :

{{step:ch12-fgt-tunnel}}

La route et les politiques :

{{step:ch12-fgt-acheminer}}

Avez-vous remarqué que `NET-TREVAL` n'est pas redéfini ? Les objets d'adresse se partagent. Dans deux ans, quand Tréval changera de réseau, vous corrigerez **un** objet, et toutes les politiques suivront.

### Le triangle est fermé

{{step:ch12-commandes}}

Ancelin peut commander sa farine. Qu'en disent les deux passerelles ?

{{step:ch12-huawei-ike}}

`v2:1` et `v2:2` : les deux étages d'IKEv2, vus par Huawei. Un nouveau drapeau est apparu, `ST` pour *stay alive* : c'est ce côté-ci qui a **initié** l'association, c'est donc lui qui la renouvellera.

{{step:ch12-huawei-ipsec}}

La ligne `Sequence number : 20` et l'`Acl group : 3001` vous disent quelle ligne de votre configuration a produit ce tunnel. Précieux, le jour où il y en a quarante.

{{step:ch12-fgt-vue}}

Tout y est, en une ligne : `pfs=enabled dh=19 enc=aes256-sha256`. Et `dpd: mode=on-demand` : ce FortiGate ne demande des nouvelles que s'il a un doute.

Un dernier tour de piste depuis le serveur de Tréval, vers les deux autres moulins :

{{step:ch12-triangle}}

::: info
Vous venez de construire un **maillage complet** (*full mesh*) : chaque site parle directement à chaque autre. Avec trois sites, trois tunnels. Avec quatre, six. Avec vingt, cent quatre-vingt-dix ! La formule est `n × (n − 1) ÷ 2`, et c'est elle qui décide un jour les entreprises à passer à l'étoile (*hub and spoke*), où tout le monde passe par le siège. Nous en reparlerons.
:::

### Ce que vous n'avez pas écrit

Relisez la feuille de tout à l'heure : elle tient en cinq lignes. La configuration de chaque équipement en contient deux fois plus. D'où vient le reste ? Des **valeurs par défaut** (*defaults*), c'est-à-dire des décisions prises à votre place, un jour, dans un bureau de Californie ou de Shenzhen. Tant que les deux bouts sont de la même marque, ils se trompent ensemble, et tout marche. Entre deux marques, chacun apporte ses habitudes.

La seule façon honnête de les connaître est de les demander. On crée un brouillon, on n'y met que le strict minimum, et l'on regarde ce que l'équipement a ajouté. Le FortiGate d'abord :

{{step:ch12-defauts-fgt}}

{{step:ch12-defauts-fgt-vue}}

IKE version **1**, alors que vous n'avez rien demandé. Deux recettes par phase au lieu d'une. Deux groupes, 14 et 5. Des sélecteurs `0.0.0.0/0` : « tout vers tout ». Et 43 200 secondes, soit douze heures, pour une phase 2 que les deux autres marques renouvellent toutes les heures.

On efface le brouillon, et l'on passe chez Huawei :

{{step:ch12-defauts-fgt-fin}}

{{step:ch12-defauts-huawei}}

Une proposition IKE vide n'est pas vide : c'est `des`, `group1`, `sha1`. Trois noms qui dormaient déjà dans la colonne « à ne plus jamais employer » du chapitre 9. Le correspondant, lui, accepte les deux versions d'IKE. Et chez Cisco ?

{{step:ch12-defauts-cisco}}

La même époque : DES, groupe 1. Avec une surprise en plus, `Rivest-Shamir-Adleman Signature` : sans la ligne `authentication pre-share`, ce routeur attend un **certificat**. Votre clé pré-partagée a beau être juste, elle ne servira à rien.

::: warning
Ces valeurs changent d'une version de logiciel à l'autre, et c'est bien ce qui les rend dangereuses : les plus récentes sont plus sérieuses. Le jour où l'on met à jour un seul des deux équipements, une ligne que personne n'a écrite peut changer de sens. **Écrivez tout ce qui figure sur la feuille**, même lorsque la valeur par défaut vous convient.
:::

Le tableau à garder sous la main, tel que nos trois machines viennent de le dire :

| Sans rien préciser | Cisco IOS | Huawei VRP | FortiGate |
|---|---|---|---|
| Version d'IKE | selon les commandes employées | les deux | 1 |
| Phase 1 | DES, SHA-1, groupe 1 | DES, SHA-1, groupe 1 | AES-128 ou 256, SHA-256, groupes 14 et 5 |
| Authentification | signature RSA | clé pré-partagée | clé pré-partagée |
| Durée de phase 1 | 86 400 s | 86 400 s | 86 400 s |
| Durée de phase 2 | 3 600 s | 3 600 s | 43 200 s |
| PFS | non | non | **oui**, groupes 14 et 5 |
| Sélecteurs | aucun : l'ACL est obligatoire | aucun : l'ACL est obligatoire | tout vers tout |
| DPD | non | périodique | à la demande |

Toutes ces différences ne se valent pas. Les **durées** peuvent diverger sans dommage : nous l'avons vu au chapitre 10, le plus pressé renouvelle, et l'autre suit. Le **DPD** aussi : chacun veille à sa manière. En revanche, version, algorithmes, groupe, sélecteurs et PFS doivent s'accorder. Et le dernier de cette liste est un farceur.

### La panne qui attend une heure

Un vendredi, 17 h. Quelqu'un configure Tréval d'après la feuille, mais oublie une ligne : le groupe de la **phase 2**. Le FortiGate garde donc le sien, 14, quand Ancelin exige 19. Mettons-nous dans cette situation :

{{step:ch12-panne-poser}}

Puis on teste, comme tout le monde :

{{step:ch12-panne-commande}}

La page s'affiche. Les deux étages sont debout :

{{step:ch12-panne-avant}}

On ferme son ordinateur, on souhaite un bon week-end à la ronde. Une heure passe.

{{step:ch12-panne-heure}}

::: question
Personne n'a touché à rien. Qu'est-ce qui a changé en une heure ?
:::

{{step:ch12-panne-apres}}

Regardez ce qui **manque**. `v2:1` est là : les deux gardiens se connaissent, se parlent, se font confiance. `v2:2` a disparu, et la liste des SA est vide (celles de Kermaric, faute de trafic, se sont éteintes aussi, et renaîtront au premier paquet). Il reste un bureau ouvert, et plus de camion.

::: info
C'est pour cela que ces pannes sont si mal décrites au téléphone. Le tableau de bord de l'opérateur affiche « IKE : établi », en vert, et il a raison. Celui de l'utilisateur affiche une page blanche, et il a raison aussi. Demandez toujours **quel étage** est debout.
:::

Le FortiGate donne l'heure du décès. Même méthode de filtrage qu'au chapitre 10 : on lance une première fois sans `start-line`, on lit le nombre de lignes trouvées, et l'on ne demande que la dernière.

{{step:ch12-panne-bilan}}

`duration=3600`. Pas 3 412, pas 5 871 : **trois mille six cents**, tout rond. Une panne qui survient à une heure ronde n'est jamais un hasard, c'est une durée de vie qui expire. Et pourquoi la suivante n'est-elle pas née ?

{{step:ch12-panne-raison}}

`IPsec phase 2 error`, donc inutile de vérifier la clé ou l'adresse. `peer SA proposal not match local policy` : ce que l'autre propose ne correspond pas à ce que j'ai. Le message ne dit pas **quoi**. FortiOS emploie cette même phrase pour un algorithme, un groupe ou un sélecteur qui ne va pas. À nous de comparer, ligne à ligne :

{{step:ch12-panne-comparer-huawei}}

{{step:ch12-panne-comparer-fgt}}

Les algorithmes : identiques. Les réseaux : en miroir. PFS : **19** d'un côté, **14** de l'autre. Trouvé.

Reste le mystère principal : pourquoi cela marchait-il au début ? Souvenez-vous du chapitre 8. En IKEv2, la **première** CHILD_SA naît dans le message `IKE_AUTH`, avec des clés tirées de l'échange Diffie-Hellman qui vient d'avoir lieu. Aucun second échange, donc aucun groupe de phase 2 à comparer, donc aucun désaccord. Le groupe de PFS n'est lu que plus tard, au premier `CREATE_CHILD_SA`, c'est-à-dire… au premier renouvellement. En IKEv1, la même faute se serait vue à la première seconde.

::: remember
En IKEv2, **un tunnel qui monte ne prouve pas que PFS concorde**. L'erreur dort jusqu'au premier renouvellement : une heure ici, douze heures entre deux FortiGate. Un essai d'interopérabilité n'est terminé qu'après avoir vu les clés se renouveler **une fois**.
:::

On répare, au bon endroit cette fois :

{{step:ch12-panne-reparer}}

{{step:ch12-panne-reparee}}

« Ça marche ! » Oui, mais cela marchait déjà vendredi à 17 h. Cette fois, on attend la preuve :

{{step:ch12-panne-preuve}}

{{step:ch12-panne-preuve-commande}}

Une heure et une minute plus tard, `v2:2` est toujours là, avec des clés neuves, et la farine se commande. Maintenant, vous pouvez partir en week-end.

::: info
En vrai, on n'attend pas une heure devant son écran. On abaisse la durée de phase 2 à quelques minutes le temps de l'essai, comme au chapitre 10, on regarde passer un renouvellement, et l'on remet la durée prévue. Cinq minutes d'essai, contre un lundi matin difficile.
:::

### La méthode, quand la marque d'en face est inconnue

Un jour, le correspondant aura un équipement dont vous n'avez jamais entendu parler. Peu importe. La méthode est toujours la même :

1. **la feuille d'abord**, remplie à deux, au téléphone. Pas « comme d'habitude », pas « les réglages standard » : des mots et des chiffres ;
2. la **version d'IKE**, un seul groupe, un seul algorithme par case. Moins il y a de choix, moins il y a de surprises ;
3. les réseaux **en miroir**, avec le **masque** exact ;
4. un premier essai avec les deux personnes devant leur écran, chacune provoquant le trafic **à son tour**, et l'on ne raccroche pas avant d'avoir vu un renouvellement ;
5. et l'on garde la feuille. Elle vaudra de l'or dans trois ans.

### Exercice : le traducteur

*Sans terminal.* Un partenaire vous envoie ce morceau de configuration Huawei :

```
ike proposal 5
 encryption-algorithm aes-256
 authentication-algorithm sha2-384
 authentication-method pre-share
 dh group20
ike peer MOULINS
 undo version 1
 pre-shared-key cipher %^%#...
 ike-proposal 5
 remote-address 203.0.113.2
acl number 3005
 rule 5 permit ip source 172.16.8.0 0.0.0.255 destination 10.10.0.0 0.0.0.255
ipsec proposal P5
 esp encryption-algorithm aes-256
 esp authentication-algorithm sha2-256
ipsec policy VPN 1 isakmp
 security acl 3005
 ike-peer MOULINS
 proposal P5
 pfs dh-group20
```

1. Remplissez votre feuille.
2. Écrivez les deux sous-réseaux de la phase 2 du FortiGate de Tréval. Attention au sens.
3. Que manque-t-il dans ce que l'on vous a envoyé ?
4. Un collègue pressé remplit le FortiGate, mais oublie `dhgrp` dans la phase 1 **et** dans la phase 2. Que verra-t-on, et quand ?

#### Correction

**1.** IKEv2 (la version 1 est retirée), AES-256, SHA-384, groupe 20, clé pré-partagée. Phase 2 : ESP, AES-256, SHA-256, PFS groupe 20.

**2.** Du point de vue de Tréval, tout est en miroir : `src-subnet 10.10.0.0 255.255.255.0` et `dst-subnet 172.16.8.0 255.255.255.0`.

**3.** Deux choses. La **clé**, affichée chiffrée : on vous la donnera par un autre canal, au téléphone, jamais dans le même courriel. Et l'**adresse publique** du partenaire, sans laquelle vous ne pouvez pas remplir `remote-gw`. On oublie toujours son propre numéro de téléphone.

**4.** Le FortiGate propose alors les groupes 14 et 5, et le partenaire veut 20. En phase 1, l'échec est immédiat, `IPsec phase 1 error` : rien ne monte. Le collègue corrige la phase 1, le tunnel monte, il s'en va content. Et l'oubli de la phase 2 se rappelle à lui une heure plus tard, au premier renouvellement. Deux fois la même faute, deux symptômes qui n'ont pas l'air parents.

::: summary
- Les trois marques parlent le même IKE ; seuls les **noms** changent. Traduisez toujours vers « phase 1 » et « phase 2 ».
- **Huawei** en IKEv2 : `undo version 1` dans l'`ike peer`, `integrity-algorithm` dans la proposition, `pfs` dans l'`ipsec policy`.
- Une seule `ipsec policy` par interface, une **ligne** par correspondant, comme la crypto map.
- **FortiGate** : phase 1, phase 2, route, deux politiques, et des objets d'adresse partagés.
- Les **valeurs par défaut** diffèrent d'une marque à l'autre et d'une version à l'autre : on écrit tout ce qui est sur la feuille. Les durées et le DPD peuvent diverger ; le reste, non.
- En IKEv2, un désaccord sur **PFS** ne se voit qu'au premier **renouvellement** : `duration=3600` tout rond le trahit.
- Un maillage complet coûte `n × (n − 1) ÷ 2` tunnels.
- La feuille se remplit **à deux**, avant le clavier.
:::
