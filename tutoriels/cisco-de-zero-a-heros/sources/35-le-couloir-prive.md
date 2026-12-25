## Le couloir privé : un VPN vers les Réserves

La fibre des Réserves traverse la ville dans une gaine louée. Elle passe sous une rue, dans une cave, par un coffret dont vous n'avez pas la clé. Qui en a la clé ?

Vous ne savez pas. C'est la bonne raison de chiffrer.

### Écouter la fibre

`R-ORVALLE` sait photographier les paquets qui le traversent. Posons l'oreille sur `Gi0/2` :

{{step:ch35-oreille}}

Aux Réserves, on consulte la caisse, comme tous les jours :

{{step:ch35-avant}}

Relevons la pellicule :

{{step:ch35-en-clair}}

Dans la colonne de droite, la page se lit à l'œil nu. Quiconque ouvre le coffret lit les réservations du musée.

### Deux négociations

**IPsec** construit un couloir privé en deux temps, comme on ouvre un compte à la banque :

1. **se reconnaître** (*IKE*, ou *ISAKMP*). Les deux routeurs prouvent qu'ils partagent un secret, et fabriquent une clé que personne n'a vue passer ;
2. **ouvrir le coffre** (*IPsec* proprement dit). Protégés par cette clé, ils conviennent de la façon de chiffrer les vrais paquets.

{{step:ch35-orvalle}}

De haut en bas :

- `crypto isakmp policy` : les termes de la reconnaissance. AES 256, SHA-256, groupe 14 ;
- `crypto isakmp key … address` : le secret partagé, et avec **qui** ;
- `transform-set` : le chiffrement des paquets eux-mêmes ;
- la liste d'accès : non pas *ce qui passe*, mais **ce qui se chiffre** ;
- `crypto map` : le contrat qui réunit le tout, posé sur l'interface.

De l'autre côté, le miroir. *Le miroir* : la liste d'accès est la même, à l'envers.

{{step:ch35-reserves}}

::: error
La faute la plus fréquente : deux listes qui ne sont pas l'exact reflet l'une de l'autre. Le tunnel monte dans un sens, ou monte et ne transporte rien.
:::

### Le premier paquet ouvre la porte

Le couloir ne s'ouvre que lorsque quelqu'un l'emprunte :

{{step:ch35-declenche}}

{{step:ch35-isakmp}}

`QM_IDLE` : l'état d'un tunnel heureux. La reconnaissance est faite, il attend.

{{step:ch35-ipsec}}

`encaps` et `decaps` montent tous les deux : on chiffre à l'aller, on déchiffre au retour. Si seul `encaps` montait, vous parleriez dans le vide, et la panne serait en face.

{{step:ch35-reserves-vu}}

### La preuve par l'oreille

Même oreille, même fibre, même page :

{{step:ch35-reecoute}}

{{step:ch35-apres}}

{{step:ch35-chiffre}}

Du bruit. On voit encore que `R-RESERVES` parle à `R-ORVALLE` ; on ne sait plus qui, derrière, ni de quoi. Et aux Réserves, personne n'a rien remarqué : la page s'est affichée, ni plus vite, ni moins vite.

{{step:ch35-session}}

::: info
Ce chapitre vous donne la recette du musée. Les autres configurations (IKEv2, les certificats, les tunnels vers un FortiGate, un Huawei ou un poste Linux) ont leur propre livre : *IPsec, de zéro à héros*.
:::

### Exercice

`#pkts encaps` monte sur `R-ORVALLE`, `#pkts decaps` reste à zéro. Sur `R-RESERVES`, c'est l'inverse exact. Où chercher ?

::: info
**Correction.** Les paquets partent, arrivent, et sont déchiffrés aux Réserves. C'est la **réponse** qui ne revient pas dans le tunnel. Soit la machine d'arrivée ne répond pas (sa passerelle ?), soit la réponse ne correspond pas à la liste d'accès de `R-RESERVES` et prend un autre chemin, en clair. Dans les deux cas, on cherche en face, pas chez soi.
:::

### En résumé

- Un câble que l'on ne surveille pas de bout en bout se chiffre.
- Deux temps : se reconnaître (ISAKMP), puis protéger (IPsec).
- Politiques identiques, secret identique, listes en miroir.
- `QM_IDLE`, puis `encaps` **et** `decaps` qui montent : le tunnel vit.
