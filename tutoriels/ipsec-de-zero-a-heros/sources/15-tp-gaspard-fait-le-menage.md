## TP : Gaspard fait le ménage

Quatre moulins, quatre passerelles de quatre familles, quatre tunnels. Vous avez de quoi être fier. Avant d'aller chercher Yannick à l'hôtel, un TP pour vérifier que tout cela tient dans vos mains, et pas seulement dans ce livre.

### Première mission : ouvrir le silo

*Difficulté : moyenne. Temps accordé : 25 minutes.*

La directrice veut voir l'automate du silo, `10.21.0.1`, depuis son poste. Ancelin y accède déjà. Tréval, non :

{{step:ch15-silo-avant}}

**Votre mission :** depuis `PC-DIRECTION`, un `ping` vers `10.21.0.1` doit répondre, sans rien casser de ce qui marche.

**Ce que je vous demande :**

- à Kermaric, étendre ce qui existe, sans créer de nouvelle ligne de crypto map ;
- à Tréval, une seconde phase 2 nommée `VPN-SILO-P2`, attachée à la même phase 1 ;
- ne donner que le sens dont on a besoin : le siège regarde l'automate, l'automate n'a aucune raison d'appeler le siège.

Un conseil : comptez les pièces **avant** de taper. À Tréval, il y en a quatre.

### Seconde mission : le grand ménage

*Difficulté : élevée. Temps accordé : 40 minutes.*

Vendredi, dix-huit heures. Gaspard a décidé de « nettoyer les vieux trucs qui traînent ». Tapez ses commandes en regardant ailleurs. À Tréval :

{{step:ch15-coulisses-treval}}

À Kermaric :

{{step:ch15-coulisses-kermaric}}

Lundi, huit heures. Ancelin ne peut plus commander de farine :

{{step:ch15-panne-commandes}}

Et Kermaric n'atteint plus Ancelin :

{{step:ch15-panne-ancelin}}

**Votre mission :** deux pannes, deux causes différentes. Pour chacune, notez **avant de réparer** : le symptôme, la commande qui désigne le coupable, la cause. Puis réparez, et terminez par une ronde : Tréval, Kermaric et Ancelin doivent se joindre deux à deux, silo compris.

::: info
**Indice 1.** Pour Ancelin – Tréval : lisez les compteurs des **deux** côtés, et cherchez celui qui n'avance pas.

**Indice 2.** Pour Kermaric – Ancelin : *qui* répond `Destination net unreachable` ? Aurait-il dû voir ce paquet ?
:::

### Correction

#### Ouvrir le silo

À Kermaric, la crypto map a déjà une ligne pour Tréval. Il suffit d'ajouter le réseau à sa liste :

{{step:ch15-silo-cisco}}

À Tréval, les quatre pièces : la phase 2, l'adresse et la route, la politique.

{{step:ch15-silo-fgt}}

La phase 1 n'a pas bougé : même correspondant, même bureau. Et une **seule** politique, puisqu'un seul sens est demandé ; les réponses, elles, passent toujours, le pare-feu se souvenant de qui a posé la question.

{{step:ch15-silo-apres}}

{{step:ch15-silo-resume}}

`selectors(total,up): 2/2`. Deux phases 2 sous une même phase 1.

::: info
Avez-vous pensé à l'exemption de NAT à Kermaric ? Elle n'était pas nécessaire ici, car l'automate n'est pas derrière une interface `ip nat inside`. Mais si vous vous êtes posé la question, vous avez gagné votre journée.
:::

#### Ancelin ne commande plus

Côté Ancelin d'abord :

{{step:ch15-indice-huawei}}

La phase 1 est là, la phase 2 aussi. Ancelin **envoie** : `Outpacket` a monté. Mais rien ne revient. On téléphone donc à Tréval, c'est-à-dire que l'on change de fenêtre :

{{step:ch15-indice-fgt}}

`rx` a monté, `tx` non : Tréval **reçoit** et ne répond pas. Et la table de routage le confirme par une absence : `10.20`, `10.21`, `10.40`… et pas de `10.30`. La route numéro 11 a disparu. Les réponses vers Ancelin suivaient donc la route par défaut, vers Internet, où personne ne les attendait.

- **Symptôme** : tunnel monté, trafic à sens unique.
- **Commande** : `get router info routing-table static`.
- **Cause** : la route du tunnel a été supprimée.

{{step:ch15-reparer-fgt}}

{{step:ch15-verifier-commandes}}

#### Kermaric ne joint plus Ancelin

C'est l'**opérateur** (`203.0.113.9`) qui répond *unreachable*. Or il n'aurait jamais dû voir une adresse en `10.` : le paquet est parti en clair. Kermaric n'a pas chiffré.

{{step:ch15-indice-cisco}}

Les deux sessions sont `DOWN`. Pour Tréval, c'est normal, personne n'appelle. Pour Ancelin, nous venons d'appeler, et la demande n'est jamais partie. Et la liste du NAT a perdu un `deny` : il reste Tréval, il manque `10.30.0.0`. Le trafic vers Ancelin est traduit, donc il ne ressemble plus à ce que la crypto ACL attend.

- **Symptôme** : l'opérateur répond, aucune négociation ne part.
- **Commande** : `show access-lists SORTIE-INTERNET`.
- **Cause** : l'exemption de NAT a été supprimée.

L'ordre compte : le `deny` doit être **avant** le `permit`. On lui donne donc un numéro, 15, pour le glisser entre 10 et 30 :

{{step:ch15-reparer-cisco}}

{{step:ch15-verifier-ancelin}}

::: warning
Taper le `deny` sans numéro l'aurait placé **après** le `permit`, où il n'aurait servi à rien. La liste aurait eu l'air complète, et la panne serait restée. C'est l'un des pièges préférés des listes d'accès.
:::

#### La ronde

On ne quitte jamais une panne sans avoir tout revérifié, y compris ce qui n'était pas cassé. D'Ancelin :

{{step:ch15-ronde-ancelin}}

De Tréval :

{{step:ch15-ronde-treval}}

Et la vue d'ensemble, à Kermaric :

{{step:ch15-ronde-cisco}}

Deux correspondants, deux phases 1, quatre flux. Prenez une photo : c'est à cela que doit ressembler votre réseau quand tout va bien, et c'est ce que vous voudrez comparer le jour où il ira mal.

Votre laboratoire est maintenant dans l'état du fichier `02-fin-partie-2.json`.

::: summary
- Ouvrir un réseau de plus : crypto ACL d'un côté ; phase 2, adresse, route et politique de l'autre.
- Trafic à **sens unique**, tunnel monté : cherchez la route ou la politique du côté qui reçoit sans répondre.
- L'opérateur répond *unreachable* : le paquet est parti **en clair**. Crypto ACL, ou exemption de NAT.
- Dans une liste d'accès, l'**ordre** décide. On numérote pour insérer au bon endroit.
- Symptôme, commande, cause, réparation, **ronde**.
:::
