## TP : une journée aux Moulins

Voici le dernier TP du cours. Il ne ressemble pas aux autres. Il n'annonce pas ce qu'il contient, il mélange les moulins et les marques, et il se permet d'arriver dans le désordre, comme une vraie journée.

Trois pannes, une demande nouvelle, un rapport à rendre avant 18 heures. Et une seule règle, celle du chapitre 22 : on lit, on pose le livre, on cherche, et l'on ne regarde la solution qu'ensuite.

::: info
**Avant de commencer.** Enregistrez votre laboratoire. Ressortez vos cinq questions : *les passerelles se joignent-elles ? quelqu'un demande-t-il ? la phase 1 ? la phase 2, pour le bon réseau ? les compteurs, dans les deux sens ?* Prenez une feuille, tracez quatre colonnes : heure, ce que je vois, ce que j'en conclus, ce que je change. Vous la rendrez ce soir. Et ne cherchez pas à faire coïncider l'horloge du laboratoire avec celle du récit : elle avance à son rythme, au gré de vos commandes.
:::

### 8 h 30 : la ronde

Un bon dépanneur commence sa journée avant le téléphone. Écrivons sur `SRV-ERP` un tout petit script, qui frappe à la porte de chaque moulin :

{{step:ch27-ronde}}

Quatre lignes, quatre `OK`. Gardez cette sortie : dans une heure, elle prouvera que tout allait bien à 8 h 30, et donc que la cause est **postérieure**. Peu de preuves coûtent aussi peu cher.

::: question
Pourquoi trois `ping`, et pas un seul ?
:::

Parce qu'un tunnel endormi peut perdre le premier paquet, le temps de se réveiller. Un test qui crie au loup chaque matin finit débranché. Trois essais, et l'on ne sonne l'alarme que si aucun ne passe.

Vous allez vous servir un café. Grave erreur.

### Les coulisses

Gaspard a lu le chapitre 25. Il a été emballé. Il a décidé de « durcir encore un peu », pendant votre café. Tapez ses commandes, sans chercher à les comprendre, et sans les retenir si vous y arrivez. À Tréval :

{{step:ch27-coulisses-un}}

Au serveur, une histoire de disque à nettoyer :

{{step:ch27-coulisses-deux}}

Et à Brézac :

{{step:ch27-coulisses-trois}}

### Les missions

#### Mission 1, 9 h 10 : Ancelin n'a plus rien

*Difficulté : élevée. Temps accordé : 40 minutes.*

Ancelin appelle. Ni commandes, ni serveur, ni rien :

{{step:ch27-un-symptome}}

**Votre mission :** rétablir la liaison entre `PC-ANCELIN` et `SRV-ERP`, sans relâcher la sécurité d'un cran. En particulier, Ancelin ne doit pouvoir ouvrir à Tréval que ce que le chapitre 13 lui avait accordé.

::: warning
Je vous dois un avertissement honnête : après votre première réparation, le `ping` ne marchera **pas**. Ne l'annulez pas pour autant.
:::

#### Mission 2, 10 h 40 : « le VPN est tombé »

*Difficulté : faible. Temps accordé : 10 minutes.*

Kermaric, cette fois. La page des commandes ne s'ouvre plus. « C'est le VPN, comme d'habitude. »

{{step:ch27-deux-symptome}}

**Votre mission :** dire en moins de cinq minutes si c'est le VPN ou non, preuve en main. Puis rétablir la page.

#### Mission 3, 11 h 30 : le laboratoire est muet

*Difficulté : moyenne. Temps accordé : 20 minutes.*

Brézac ne transmet plus ses analyses :

{{step:ch27-trois-symptome}}

**Votre mission :** trouver, réparer, et faire en sorte que la réparation survive à un redémarrage. Attention, la facilité consisterait à défaire ce que Gaspard a voulu faire. Demandez-vous d'abord s'il avait **tort**.

#### Mission 4, 14 h 00 : une demande

*Difficulté : élevée. Temps accordé : 45 minutes.*

Un courriel de la directrice :

> Le laboratoire de Brézac doit récupérer directement les relevés d'Ancelin, et Ancelin consulter les analyses de Brézac. Sans passer par Tréval, s'il vous plaît, je ne veux pas que tout s'arrête quand le siège a un souci. Pour ce soir, c'est possible ?

Aujourd'hui, rien ne passe :

{{step:ch27-demande-avant}}

**Votre mission :** monter un tunnel direct entre `R-ANCELIN` et `GW-BREZAC`. Un couple que nous n'avons jamais marié : Huawei et strongSwan.

Ce que je vous demande :

- IKEv2 seul, AES-256, SHA-256, groupe 19, PFS ;
- une clé neuve, tirée au sort, qui ne sert qu'à ce tunnel ;
- les tunnels existants ne changent pas ;
- les portes du chapitre 25 restent fermées à tous les autres.

::: info
**Indice.** Faites l'inventaire des pièces avant de taper. Il y en a trois de chaque côté : la négociation, le trafic à protéger, et… relisez la dernière contrainte.
:::

#### Mission 5, 17 h 30 : le rapport

*Temps accordé : 20 minutes.*

Une page, pas plus, pour la directrice. Ce qui s'est passé, ce qui a été fait, ce qui reste. Elle ne sait pas ce qu'est une phase 1, et n'a aucune envie de l'apprendre.

Posez le livre ici. À tout à l'heure.

### Mission 1, une solution

**Question 1 et 3.** Les passerelles se joignent-elles ? Et la phase 1 ? Je pose les deux d'un coup, depuis Ancelin :

{{step:ch27-un-voisin}}

Le `ping` public passe. La phase 1, non : sa ligne ne porte aucun drapeau `RD`. Et `display ike error-info` dit pourquoi : `phase1 proposal mismatch`. Les deux passerelles ne sont pas d'accord sur la recette. Tréval le confirme de son côté :

{{step:ch27-un-journal}}

`peer SA proposal not match local policy` : même histoire, racontée par l'autre témoin. (Et son heure avance de soixante minutes sur celle d'Ancelin, souvenez-vous du chapitre 26.) On compare donc les deux recettes, ligne à ligne :

{{step:ch27-un-propositions}}

{{step:ch27-un-propositions-huawei}}

`ECP-256`, c'est le nom du groupe 19 quand on le lit chez Huawei. En face, `14`. Coupable trouvé. Qui a raison ? Le chapitre 25 : groupe 19 partout. On répare donc **Tréval**, et surtout pas Ancelin :

{{step:ch27-un-reparer-a}}

{{step:ch27-un-encore}}

::: question
Rien n'a changé. J'ai dû me tromper ?
:::

C'est exactement ce que l'on se dit, et c'est là que les mauvaises soirées commencent. On annule, on essaie autre chose, on tourne en rond. Non : on **repose les questions**, depuis le début.

{{step:ch27-un-etage-deux}}

Tout a changé, au contraire ! Une ligne `v2:1` porte maintenant `RD`, *ready* : la phase 1 est **debout**. (La ligne sans drapeau est le souvenir de l'essai raté.) Quant à la dernière commande, elle a deux lignes, et il faut lire leur **heure**. `phase1 proposal mismatch`, c'est l'erreur de tout à l'heure : elle est réparée, mais le routeur n'oublie rien. Une vieille erreur ressemble beaucoup à une nouvelle, sauf sur sa montre. La nouvelle, c'est `flow or peer mismatch` : les deux voisins ne parlent pas des mêmes réseaux.

Ce qui manque, c'est une ligne `v2:2`. Nous sommes montés d'un étage : question 4, la phase 2, pour le bon réseau.

{{step:ch27-un-selecteurs}}

`1/0` : un sélecteur configuré, aucun debout. Et le réseau d'en face est `10.31.0.0`. Ancelin habite en `10.30.0.0`. Un chiffre.

{{step:ch27-un-reparer-b}}

{{step:ch27-un-toujours}}

Toujours rien. Vous savez maintenant ce qu'il faut faire : on remonte l'escalier.

{{step:ch27-un-politique}}

`1/1`. La phase 2 est debout. `rx` a augmenté, `tx` n'a pas bougé : Tréval **reçoit**, déchiffre, et ne renvoie rien. Question 5. Nous sommes sortis d'IPsec, c'est le pare-feu qui jette. La politique 21, celle d'Ancelin, n'accepte plus que `HTTPS`. Or les commandes sont en `HTTP`, et votre test est un `PING`.

{{step:ch27-un-reparer-c}}

{{step:ch27-un-verifier}}

Trois pannes, empilées comme des poupées russes. Chacune cachait la suivante, et aucune n'était visible tant que la précédente tenait.

| L'étage | Le symptôme | La preuve | La cause |
|---|---|---|---|
| Phase 1 | rien | `phase1 proposal mismatch` | groupe 14 contre 19 |
| Phase 2 | rien | `selectors 1/0` | `10.31` au lieu de `10.30` |
| Politique | rien | `rx` monte, `tx` non | `HTTPS` au lieu de `HTTP`, `PING` |

Regardez la deuxième colonne. Pour l'utilisateur, **rien n'a changé** pendant quarante minutes. Pour vous, le problème a changé trois fois de nom. C'est toute la différence entre tâtonner et avancer.

::: remember
Une réparation juste peut ne produire **aucun effet visible**. On ne la juge pas au `ping` final, on la juge à l'étage qu'elle devait remettre debout. Si l'étage est debout, la réparation est bonne : on la garde, et l'on monte.
:::

Une remarque pour les politiques : `set service "ALL"` aurait marché, en deux secondes. Et personne, jamais, ne serait revenu le resserrer.

### Mission 2, une solution

Une question, une seule, avant d'ouvrir la moindre configuration :

{{step:ch27-deux-ping}}

Le poste de Kermaric atteint le serveur, à travers le tunnel, dans les deux sens. Les cinq réponses sont « oui » d'un coup. **Ce n'est pas le VPN.** Et le code de sortie de `curl` le disait déjà : `7`, « impossible de se connecter ». Pas 28, le délai dépassé. Quelqu'un, là-bas, a répondu « non ».

{{step:ch27-deux-serveur}}

Le serveur web est arrêté.

{{step:ch27-deux-reparer}}

{{step:ch27-deux-verifier}}

Trois minutes. Ne vous moquez pas trop de Kermaric : vu de leur chaise, un serveur éteint et un tunnel coupé sont la même chose, une page blanche. C'est à vous de savoir les distinguer, et de le dire avec tact.

::: info
Rappelez-vous cette petite clé de lecture : une réponse **négative et immédiate** vient d'une machine vivante. Un **silence** vient d'un filtre, d'une route ou d'un tunnel.
:::

### Mission 3, une solution

Rien ne passe, et c'est un silence. Au travail, sur la passerelle :

{{step:ch27-trois-compteurs}}

La phase 1 est établie. Et la **passerelle** elle-même joint le serveur de Tréval, par le tunnel, en partant de `10.40.0.1`. IPsec va bien. Pourtant, le poste qui est derrière elle n'y arrive pas.

Quelle différence y a-t-il entre un paquet de la passerelle et un paquet du laboratoire ? Le second **traverse** la machine. Chez Linux, ce qui traverse passe par la chaîne `FORWARD` :

{{step:ch27-trois-coupable}}

`policy DROP`, et des paquets au compteur. Gaspard avait fermé la porte `INPUT` avec vous au chapitre 25, il a voulu fermer l'autre.

Avait-il tort ? Sur l'**idée**, non. Une passerelle qui ne transmet que ce qu'on lui a permis, c'est même mieux qu'avant. Il lui a seulement manqué les permissions. Au lieu d'annuler son geste, terminons-le :

{{step:ch27-trois-reparer}}

Les réponses, ce qui part du laboratoire, et ce qui arrive **par le tunnel** (`--pol ipsec`). Le tout sur le disque. Les deux sens :

{{step:ch27-trois-verifier}}

{{step:ch27-trois-retour}}

Les tunnels à venir sont déjà prévus : la troisième règle ne nomme aucun moulin, elle exige seulement que le paquet sorte d'un tunnel. Cela tombe bien, il est presque 14 heures.

### Mission 4, une solution

L'inventaire, d'abord. Des deux côtés :

1. **la négociation** : le correspondant, la recette, la clé ;
2. **le trafic** : `10.30.0.0/24` d'un côté, `10.40.0.0/24` de l'autre ;
3. **la porte** : les deux filtres du chapitre 25, qui n'ont jamais entendu parler de ce correspondant.

Et une question à se poser à voix haute : *et le NAT ?* À Ancelin, la liste 3999 commence par refuser tout ce qui va vers `10.0.0.0/8`. Brézac est dedans. Vous aviez vu grand au chapitre 24, vous êtes tranquille aujourd'hui.

La clé :

{{step:ch27-neuf-cle}}

Brézac, les trois pièces en une fois :

{{step:ch27-neuf-brezac}}

`ecp256` est encore un autre nom du groupe 19. Décidément. Remarquez les règles **insérées** (`-I`) aux places 3 et 4, à côté de leurs sœurs de Tréval. Et les deux adresses devant la clé, dans `ipsec.secrets` : c'est ce qui permet à deux tunnels de cohabiter sans se tromper de clé.

Ancelin :

{{step:ch27-neuf-ancelin}}

Une troisième ligne, numéro 30, dans la même politique `MOULINS`. Une interface ne porte qu'une politique, mais une politique porte autant de lignes que de correspondants.

{{step:ch27-neuf-essai}}

Si vous en êtes là en vous grattant la tête, bravo, vous avez bien travaillé : c'est que votre porte est **bien fermée**. Ancelin a envoyé sa demande, Brézac a répondu, et la liste 3100 a jeté la réponse. Trois lignes à glisser entre les anciennes :

{{step:ch27-neuf-porte}}

Le protocole 50 compris, celui que l'on oublie. Et maintenant :

{{step:ch27-neuf-ping}}

{{step:ch27-neuf-etat}}

{{step:ch27-neuf-retour}}

Huawei et strongSwan ne s'étaient jamais parlé. Il leur a fallu les mêmes mots, dans le même ordre, et deux portes ouvertes. Reste à montrer que l'on n'a pas ouvert **trop** :

{{step:ch27-neuf-a-lenvers}}

`filtered` partout pour un inconnu. Mission accomplie.

::: question
Quatre sites, cinq tunnels. Et si demain il y a dix moulins ?
:::

Pour relier dix sites deux à deux, il faudrait quarante-cinq tunnels. Personne ne tient cela à la main. On choisit alors un site central par lequel tout passe, ce que la directrice ne veut pas, ou des techniques qui montent les tunnels à la demande. Le prochain chapitre vous dira leurs noms.

### Mission 5, une solution

On ne rédige pas avant d'avoir fait la ronde du soir. La même que ce matin :

{{step:ch27-soir-ronde}}

Et depuis Ancelin, qui a eu une rude journée :

{{step:ch27-soir-ancelin}}

Voici mon rapport. Le vôtre est peut-être meilleur.

> **Compte rendu du 28 décembre 2026**
>
> **En bref.** Trois incidents, tous résolus. La liaison directe Ancelin – Brézac demandée ce jour est en service. Aucune donnée perdue, aucune baisse du niveau de protection.
>
> | | Qui | Ce qui ne marchait plus | La cause | Ce qui a été fait |
> |---|---|---|---|---|
> | **1** | Ancelin | tout accès au siège | trois réglages modifiés le matin même à Tréval, sans vérification | réglages rétablis |
> | **2** | Kermaric | la page des commandes | le serveur web était arrêté ; la liaison n'était pas en cause | service relancé |
> | **3** | Brézac | l'envoi des analyses | un filtrage neuf, bonne idée, mais incomplet | filtrage complété et **conservé** |
>
> **Fait en plus.** Liaison directe entre Ancelin et Brézac, vérifiée dans les deux sens. Elle ne dépend pas du siège. Vérifié aussi : elle ne s'ouvre à personne d'autre.
>
> **Ce qui reste.** *Les trois incidents ont la même origine : des changements faits seul, sans annonce et sans contrôle.* Je propose que tout changement sur une passerelle soit annoncé la veille, sauvegardé avant, et vérifié par la ronde après. La ronde prend dix secondes.
>
> **À décider.** Inscrire la nouvelle liaison à l'inventaire, avec un responsable. Je propose de la revoir dans un an.

Comptez les mots interdits : ni « phase », ni « sélecteur », ni « groupe 14 ». Tout cela est dans votre feuille à quatre colonnes, que vous joignez en annexe pour le prochain dépanneur.

Et voyez la partie « Ce qui reste ». Les pannes sont réparées, mais la **cause des pannes** est une habitude. On ne la corrige pas avec `set dhgrp 19`. On ne cite pas non plus Gaspard : un rapport qui désigne un coupable garantit que la prochaine erreur sera cachée. Offrez-lui plutôt un café, et le script `ronde.sh`.

### Combien vous donnez-vous ?

| | Points |
|---|---|
| Avoir gardé la sortie de la ronde du matin | 2 |
| Mission 1 : ne **pas** avoir annulé une réparation juste | 4 |
| Mission 1 : avoir restauré `HTTP` et `PING`, et pas `ALL` | 2 |
| Mission 2 : moins de cinq minutes, sans ouvrir une configuration IPsec | 2 |
| Mission 3 : avoir complété le filtre au lieu de le retirer | 3 |
| Mission 4 : avoir pensé aux **deux** portes | 3 |
| Mission 4 : avoir testé que l'inconnu ne passe pas | 2 |
| Un rapport que la directrice comprend | 2 |

Seize sur vingt et plus : vous pouvez poser ce livre. Entre dix et quinze : refaites la mission qui vous a résisté, demain, à froid. Moins de dix : rouvrez le chapitre 22, puis recommencez. Personne ne regarde.

Votre laboratoire est maintenant dans l'état du fichier `04-fin-partie-4.json`.

::: summary
- Une **ronde** le matin, la même le soir : elle date les pannes et prouve les réparations.
- Des pannes **empilées** : après chaque réparation, on repose les questions depuis le début.
- Une réparation se juge à l'**étage** qu'elle relève, pas au `ping` final.
- Lisez l'**heure** d'une erreur avant de la croire.
- Un refus immédiat vient d'une machine vivante, un silence vient d'un filtre ou d'une route.
- Un tunnel neuf : négociation, trafic, **porte**, NAT. Des deux côtés. Puis un test à l'envers.
- Le rapport dit ce qui s'est passé, ce qui a été fait, ce qui reste. Il corrige une **habitude**, il ne désigne personne.
:::
