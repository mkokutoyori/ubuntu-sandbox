## La passerelle de Brézac

Jusqu'ici, nos passerelles étaient des boîtiers : un logo sur la façade, une facture dans un classeur. À Brézac, il y a un serveur Linux à deux cartes réseau, et le laboratoire d'analyses attend toujours de pouvoir ouvrir l'application de commandes du siège. On ne va pas leur acheter un boîtier. On va installer **strongSwan**.

strongSwan est un logiciel libre qui parle IKE, en version 1 comme en version 2. Il tourne sur des serveurs, des téléphones, des routeurs dont vous ne soupçonnez rien, et derrière quelques offres de VPN « maison » vendues fort cher. Et il a une qualité rare pour qui apprend : il **raconte** ce qu'il fait, en phrases complètes.

### La feuille

| | Tréval | Brézac |
|---|---|---|
| Passerelle | `203.0.113.2` | `203.0.113.18` |
| Réseau | `10.10.0.0/24` | `10.40.0.0/24` |
| Phase 1 | IKEv2, AES-256, SHA-256, groupe 14 | *idem* |
| Clé | `Seigle-Fume-4478` | *idem* |
| Phase 2 | ESP, AES-256, SHA-256, PFS groupe 14 | *idem* |

{{step:ch11-installer}}

### Deux fichiers, et c'est tout

Pas de mode de configuration, pas de poupées russes. Le premier fichier, `/etc/ipsec.conf`, décrit la **connexion** (*conn*) :

{{step:ch11-conf}}

Rapprochez-le de la feuille, tout y est. Deux points de vocabulaire :

- **`left` et `right`**, gauche et droite. Par habitude, `left` c'est *local*, et `right`, c'est *remote* : la même initiale, impossible d'oublier. `leftsubnet` et `rightsubnet` sont les sélecteurs ;
- **`ike` et `esp`** : la phase 1 et la phase 2, chacune sur une ligne, sous la forme `chiffrement-intégrité-groupe`. `modp2048`, c'est le groupe 14. Un groupe sur la ligne `esp`, c'est la PFS.

::: warning
Et ce **point d'exclamation** ? Il veut dire « ceci, et rien d'autre ». Sans lui, strongSwan ajoute sa propre liste d'algorithmes derrière la vôtre, et votre tunnel pourrait se monter un jour avec un réglage que vous n'avez jamais écrit. Vous avez rempli une feuille : tenez-vous-y.
:::

Le second fichier, `/etc/ipsec.secrets`, contient les clés. Une ligne par correspondant : *qui*, *avec qui*, et le secret.

{{step:ch11-secrets}}

Lisible par `root`, et par personne d'autre. C'est un mot de passe en clair dans un fichier : vérifiez ces droits, toujours.

On relance le service, et on lui demande ce qu'il a compris :

{{step:ch11-relire}}

`0 up` : la connexion est connue, rien n'est monté.

### Tréval, une fois de plus

Les quatre pièces du chapitre 8, dans le même ordre. Le tunnel :

{{step:ch11-fgt-tunnel}}

La route et les politiques :

{{step:ch11-fgt-acheminer}}

Vous pourriez presque le faire les yeux fermés, non ?

### « Je sais, mais je n'agis pas »

Tout est prêt des deux côtés. Le laboratoire essaie :

{{step:ch11-rien}}

Rien ! Sur le Cisco et le Huawei, le premier paquet suffisait à réveiller le tunnel. Pourquoi pas ici ?

À cause de la dernière ligne du fichier, `auto=add`. Elle signifie « **ajoute** cette connexion à ton carnet », et pas davantage. Nous allons donc appeler nous-mêmes, sous l'oreille d'`ECOUTE` :

{{step:ch11-ecoute}}

{{step:ch11-monter}}

Lisez cette sortie lentement : c'est tout le chapitre 8, raconté par l'un des deux participants.

1. `selected proposal: IKE:…` : les deux passerelles sont d'accord sur les algorithmes. C'est `IKE_SA_INIT`.
2. `authentication of '203.0.113.18' (myself)` : je prouve qui je suis. `authentication of '203.0.113.2' … successful` : l'autre aussi, et je le crois. C'est `IKE_AUTH`.
3. `IKE_SA treval[1] established` : la phase 1 est debout. Entre **crochets**, son numéro.
4. `CHILD_SA treval{1} established` : la phase 2 aussi. Entre **accolades**, son numéro, puis ses deux SPI, `_i` pour l'entrant (*in*) et `_o` pour le sortant (*out*), et les sélecteurs.

Crochets pour la phase 1, accolades pour la phase 2 : cette convention est partout dans strongSwan. Au laboratoire d'essayer :

{{step:ch11-commandes}}

*Moulins de Tréval, commandes de farine.* Le seigle peut partir. Sur le fil :

{{step:ch11-lecture}}

Quatre messages, puis ESP. Les paquets d'un Linux et d'un FortiGate ressemblent à s'y méprendre à ceux d'un Cisco. C'est tout l'intérêt d'une norme.

### L'état des lieux

{{step:ch11-etat}}

La petite **étoile** à côté du premier SPI désigne le nôtre : Brézac a initié. `reauthentication in 2 hours` et `rekeying in … minutes` annoncent les deux renouvellements, phase 1 et phase 2. Les octets sont comptés dans les deux sens, comme `encaps` et `decaps`.

::: question
Et les réglages du noyau ? Un Linux a bien un pare-feu, des routes… Où se cache le tunnel ?
:::

Excellente question, et la réponse va vous rappeler quelqu'un.

### Le règlement et le registre, pour de vrai

strongSwan ne chiffre **rien**. Il négocie. Une fois l'accord trouvé, il confie le résultat au noyau Linux, dont la partie IPsec s'appelle **xfrm** (pour *transform*, « transformer »). Et le noyau tient exactement les deux carnets du chapitre 5.

D'abord la **SPD**, le règlement :

{{step:ch11-noyau-spd}}

- `dir out` : ce qui sort de `10.40.0.0/24` vers `10.10.0.0/24` passe par le tunnel (`tmpl`, le modèle à appliquer) ;
- `dir fwd` (*forward*) : ce qui arrive du tunnel pour être **relayé** vers le laboratoire ;
- `dir in` : ce qui arrive du tunnel pour la passerelle **elle-même**.

Ces deux dernières lignes sont aussi une protection. Un paquet qui prétendrait venir de `10.10.0.0/24` sans être passé par le tunnel est jeté : le règlement dit qu'il *devait* être chiffré.

Puis la **SAD**, le registre des contrats :

{{step:ch11-noyau-sad}}

Deux contrats, un par sens. Vous reconnaissez les SPI, les algorithmes, la fenêtre anti-rejeu… et après `enc` et `auth-trunc`, en toutes lettres, **les clés**.

::: warning
Ne collez jamais la sortie de `ip xfrm state` dans un courriel ou sur un forum. Avec ces clés et une capture, n'importe qui déchiffre votre trafic : ce sont précisément les deux champs que Wireshark demande pour le faire.
:::

::: info
Notre laboratoire donne la même clé aux deux sens. Une vraie négociation en fabrique une paire **par** sens : sur un vrai Linux, vous lirez quatre valeurs différentes.
:::

Reste une curiosité. Nous n'avons ajouté aucune route sur `GW-BREZAC`. Pourtant :

{{step:ch11-table-220}}

strongSwan range ses routes dans une table à part, la **220**, consultée avant la table principale. Un simple `ip route` ne la montre **pas**. Elle sert surtout au dernier détail, `src 10.40.0.1` : quand la passerelle parle en son propre nom, elle prend son adresse *intérieure*. Avec son adresse publique, elle ne correspondrait pas au sélecteur, et son `ping` partirait en clair.

### Répondre n'est pas appeler

Fermons proprement :

{{step:ch11-descendre}}

`ip xfrm state` ne répond plus rien : le registre est vide. Et le laboratoire se retrouve muet :

{{step:ch11-silence}}

Mais si c'est **Tréval** qui a quelque chose à dire…

{{step:ch11-reveil}}

Le FortiGate a appelé, et Brézac a décroché. Le journal raconte la scène, vue cette fois de l'autre bout du fil :

{{step:ch11-journal}}

`203.0.113.2 is initiating an IKE_SA`, puis `looking for peer configs` et `selected peer config 'treval'` : on frappe à la porte, on cherche dans le carnet, on trouve. `auto=add` sait **répondre** ; il ne sait pas **appeler**.

::: remember
Un tunnel qui marche « seulement quand c'est l'autre qui commence », vous l'aviez déjà croisé au chapitre 7 avec des sélecteurs mal recopiés. Chez strongSwan, avant de soupçonner les sélecteurs, regardez la ligne `auto`.
:::

| `auto=` | Au démarrage | Au premier paquet | Si l'autre appelle |
|---|---|---|---|
| `ignore` | rien | rien | ne le connaît pas |
| `add` | rien | rien | répond |
| `route` | tend un piège | appelle | répond |
| `start` | appelle | tunnel déjà monté | répond |

### Tendre un piège

Pour une passerelle, le bon choix est presque toujours `route`. Profitons-en pour lui apprendre à vérifier que Tréval est vivant :

{{step:ch11-piege}}

`dpddelay=10s` : une question toutes les dix secondes. `dpdaction=restart` : si personne ne répond, on rappelle.

Et un mot nouveau, `ROUTED`. Le règlement est déjà installé dans le noyau, mais le registre est vide. C'est un **piège** (*trap*) : le premier paquet qui tombe dedans fait sonner strongSwan.

{{step:ch11-piege-ping}}

{{step:ch11-piege-journal}}

Le noyau a demandé une SA (`creating acquire job`), en précisant quel paquet la réclamait. Le premier `ping` a servi de réveil : il est perdu, les suivants passent. Voilà enfin une passerelle qui se comporte comme les trois autres.

Et le test de l'aspirateur ? Éteignez `GW-BREZAC`, rallumez-le.

{{step:ch11-courant}}

{{step:ch11-courant-retour}}

{{step:ch11-courant-ping}}

Le service a redémarré avec la machine, le piège s'est retendu, le premier paquet a tout relancé. Tréval gardait pourtant une vieille association en mémoire ; en voyant arriver une négociation toute neuve, il l'a remplacée.

### Un détail qui coûte cher

Comparez deux lignes. Au montage, tout à l'heure, strongSwan annonçait :

```
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/NO_EXT_SEQ
```

Nous avions demandé la PFS avec le groupe 14. Où est-elle passée ? Avancez la montre de cinquante-cinq minutes, le temps d'un renouvellement :

{{step:ch11-renouveler}}

La voilà : `AES_CBC_256/HMAC_SHA2_256_128/MODP_2048`. En IKEv2, la **première** phase 2 voyage à l'intérieur d'`IKE_AUTH`, qui ne transporte pas de valeur Diffie-Hellman : elle utilise celle qui vient d'être échangée, toute fraîche. La PFS ne sert qu'à partir du premier renouvellement.

::: warning
Conséquence sournoise : un désaccord sur le groupe PFS ne se voit **pas** au montage. Le tunnel naît, tout le monde applaudit, et il tombe trois quarts d'heure plus tard. Un tunnel qui meurt toujours au bout du même délai, un peu inférieur à la durée de vie de la phase 2 : comparez les groupes PFS.
:::

Au passage, vous venez de lire un renouvellement complet : on construit le nouveau contrat (`inbound`, puis `outbound`), on ferme l'ancien, et l'on se dit au revoir dans les deux sens.

### Le dictionnaire, colonne Linux

| L'idée | strongSwan | Rappel chez Cisco |
|---|---|---|
| Phase 1 | `ike=` | `ikev2 proposal` |
| Phase 2 et PFS | `esp=` | `transform-set`, `set pfs` |
| Correspondant | `right=` | `set peer` |
| Clé | `/etc/ipsec.secrets` | `keyring` |
| Quoi protéger | `leftsubnet=`, `rightsubnet=` | crypto ACL |
| Voir | `ipsec statusall`, `ip xfrm state` | `show crypto ikev2 sa`, `show crypto ipsec sa` |
| Effacer | `ipsec down nom` | `clear crypto session` |
| Journal | `/var/log/syslog`, lignes `charon` | `show logging` |

::: info
strongSwan a aussi une interface plus récente, `swanctl`, avec un autre format de fichier. Les idées sont les mêmes, les noms à peine différents. Nous gardons `ipsec.conf` : c'est lui que vous trouverez sur la plupart des serveurs déjà en service.
:::

### Exercice : quatre essais ratés

Un stagiaire du laboratoire a « essayé des trucs ». Il a laissé quatre configurations dans `/root`. Préparez-les sans regarder :

{{step:ch11-exo-coulisses}}

Chacune contient **une** faute, et une seule. Pour chaque essai, dites, d'après la sortie seulement : quel message a échoué, et quelle ligne de la feuille vous iriez vérifier.

**Essai 1**

{{step:ch11-exo-essai-1}}

**Essai 2**

{{step:ch11-exo-essai-2}}

**Essai 3**

{{step:ch11-exo-essai-3}}

**Essai 4**

{{step:ch11-exo-essai-4}}

#### Correction

Une seule question à se poser : **jusqu'où est-on allé ?**

1. Pas même de `selected proposal`. On est tombé dès `IKE_SA_INIT` : les algorithmes ou le groupe de la **phase 1**.
2. Proposition acceptée, puis `AUTHENTICATION_FAILED`. L'autre n'a pas cru à notre preuve : la **clé**, ou l'identité.
3. `IKE_SA established`, puis `TS_UNACCEPTABLE`. *TS* pour *traffic selectors* : les **réseaux** ne sont pas en miroir.
4. `IKE_SA established`, puis `NO_PROPOSAL_CHOSEN`. Même mot que l'essai 1, mais **après** la phase 1 : ce sont les algorithmes de la **phase 2**.

Les essais 1 et 4 affichent la même erreur pour deux causes différentes. C'est l'endroit où elle apparaît qui parle, pas son nom. Vérifions :

{{step:ch11-exo-diff}}

`10.4` au lieu de `10.40`, un *e* de trop à « fumé »… De vraies fautes de fin de journée. On remet tout en place :

{{step:ch11-exo-reparer}}

{{step:ch11-exo-verifier}}

::: summary
- **strongSwan** : `/etc/ipsec.conf` pour la connexion, `/etc/ipsec.secrets` pour les clés. `left` est local, `right` est distant.
- Le `!` après une proposition : « ceci, et rien d'autre ».
- `treval[1]` est une phase 1, `treval{1}` une phase 2.
- strongSwan négocie, le **noyau** chiffre : `ip xfrm policy` montre la SPD, `ip xfrm state` la SAD… avec les clés.
- Ses routes sont dans la **table 220**.
- `auto=add` répond sans appeler ; `auto=route` tend un piège ; `auto=start` appelle au démarrage.
- En IKEv2, la **PFS** n'agit qu'au premier renouvellement : un désaccord se paie avec retard.
- Devant un échec : **jusqu'où est-on allé ?**
:::
