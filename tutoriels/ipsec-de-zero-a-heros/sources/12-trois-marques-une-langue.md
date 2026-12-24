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
- `undo version 1` au lieu d'`undo version 2`. Un `ike peer` neuf accepte les deux versions ; on **retire** celle dont on ne veut pas. C'est une façon de penser très Huawei : on ne choisit pas, on élimine.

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

### La méthode, quand la marque d'en face est inconnue

Un jour, le correspondant aura un équipement dont vous n'avez jamais entendu parler. Peu importe. La méthode est toujours la même :

1. **la feuille d'abord**, remplie à deux, au téléphone. Pas « comme d'habitude », pas « les réglages standard » : des mots et des chiffres ;
2. la **version d'IKE**, un seul groupe, un seul algorithme par case. Moins il y a de choix, moins il y a de surprises ;
3. les réseaux **en miroir**, avec le **masque** exact ;
4. un premier essai avec les deux personnes devant leur écran, chacune provoquant le trafic **à son tour** ;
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

#### Correction

**1.** IKEv2 (la version 1 est retirée), AES-256, SHA-384, groupe 20, clé pré-partagée. Phase 2 : ESP, AES-256, SHA-256, PFS groupe 20.

**2.** Du point de vue de Tréval, tout est en miroir : `src-subnet 10.10.0.0 255.255.255.0` et `dst-subnet 172.16.8.0 255.255.255.0`.

**3.** Deux choses. La **clé**, affichée chiffrée : on vous la donnera par un autre canal, au téléphone, jamais dans le même courriel. Et l'**adresse publique** du partenaire, sans laquelle vous ne pouvez pas remplir `remote-gw`. On oublie toujours son propre numéro de téléphone.

::: summary
- Les trois marques parlent le même IKE ; seuls les **noms** changent. Traduisez toujours vers « phase 1 » et « phase 2 ».
- **Huawei** en IKEv2 : `undo version 1` dans l'`ike peer`, `integrity-algorithm` dans la proposition, `pfs` dans l'`ipsec policy`.
- Une seule `ipsec policy` par interface, une **ligne** par correspondant, comme la crypto map.
- **FortiGate** : phase 1, phase 2, route, deux politiques, et des objets d'adresse partagés.
- Un maillage complet coûte `n × (n − 1) ÷ 2` tunnels.
- La feuille se remplit **à deux**, avant le clavier.
:::
