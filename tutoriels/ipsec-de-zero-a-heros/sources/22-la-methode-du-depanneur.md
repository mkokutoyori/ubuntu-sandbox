# Partie 4 : Dépanner, durcir, auditer {.part}

::: part-intro
Vous savez construire. Les quatre moulins se parlent, les nomades entrent par la grande porte, et tout cela fonctionne. Reste le plus long : la suite. Un tunnel vit des années, et pendant ces années des gens passent devant. Ils ajoutent une règle, changent une clé, débranchent une boîte. Cette partie vous apprend trois métiers. **Dépanner** : trouver en quelques minutes ce qui est cassé, sans rien casser d'autre. **Durcir** : retirer tout ce qui n'a rien à faire là. **Auditer** : prouver, pièces à l'appui, que ce que l'on croit est vrai. Et pour finir, une journée entière aux Moulins, sans filet.
:::

## La méthode du dépanneur

Vendredi, 18 h 10. Vous avez votre manteau sur le dos. Le téléphone sonne. « Le VPN est tombé. »

Cette phrase est inutile. Elle peut vouloir dire que le tunnel est mort, que le serveur est éteint, que le câble du poste est débranché, ou que la personne a oublié son mot de passe. Le mot « VPN » désigne tout ce que l'on ne voit pas.

Il y a une façon très répandue de réagir. On ouvre la configuration, on trouve une ligne suspecte, on la change. Ça ne marche pas mieux. On en change une autre. À 20 heures, il y a quatre modifications, dont trois mauvaises, et plus personne ne sait quelle était la panne de départ.

Il y en a une autre. Elle consiste à **poser cinq questions, toujours les mêmes, toujours dans le même ordre**, et à ne toucher à rien avant d'avoir une réponse. C'est moins spectaculaire. C'est aussi pour cela qu'on rentre chez soi à l'heure.

### Cinq questions

<figure><img src="figures/arbre-depannage.svg" alt="Cinq questions, et ce que veut dire chaque non"/><figcaption>Cinq questions, et ce que veut dire chaque non</figcaption></figure>

1. Les deux passerelles **se joignent-elles** ?
2. Quelqu'un **demande-t-il** le tunnel ?
3. La **phase 1** est-elle debout ?
4. La **phase 2** est-elle debout, pour le bon réseau ?
5. Les **compteurs** montent-ils, dans les deux sens ?

Si les cinq réponses sont « oui », le tunnel va bien, et la panne est ailleurs : un poste, un serveur, un pare-feu, un paquet trop gros. Vous pouvez le dire à voix haute, preuves en main. C'est une phrase très agréable à prononcer un vendredi soir.

::: question
Pourquoi dans cet ordre ?
:::

Parce que chaque étage repose sur le précédent. Pas de phase 2 sans phase 1, pas de phase 1 si les passerelles ne se joignent pas. Le premier « non » rencontré est donc la panne, ou du moins l'endroit où elle se trouve. Tout ce qui est au-dessus est innocent. Tout ce qui est en dessous n'a pas encore eu sa chance.

::: remember
On cherche le **premier** « non », et l'on s'arrête là. Relire les listes d'accès quand la phase 1 est par terre, c'est vérifier la couleur des rideaux d'une maison sans murs.
:::

Prenons les questions une par une. Nous allons les poser à des tunnels **en bonne santé** : pour reconnaître un malade, il faut avoir vu des gens bien portants.

### Question 1 : les passerelles se joignent-elles ?

Vous connaissez déjà la réponse depuis le chapitre 2 : un `ping`, d'adresse publique à adresse publique.

{{step:ch22-joignable-cisco}}

{{step:ch22-joignable-fgt}}

Dix secondes, et l'opérateur, les câbles et l'adresse d'en face sont hors de cause.

::: warning
Attention à ne pas en déduire trop. Un `ping` qui passe prouve que **le `ping`** passe. IKE voyage sur UDP 500 ou 4500, les données dans le protocole 50, et un filtre peut très bien laisser passer l'un et jeter les autres. À l'inverse, beaucoup de passerelles refusent de répondre au `ping` par principe : un silence n'est donc pas une preuve de mort. Nous rencontrerons les deux cas.
:::

### Question 2 : quelqu'un demande-t-il le tunnel ?

Sur le Cisco, une seule commande montre tous les tunnels configurés, qu'ils soient debout ou non :

{{step:ch22-session-dort}}

`DOWN`, deux fois. Panique ? Non. `DOWN` ne veut pas dire « en panne ». Il veut dire « pas monté », et personne n'a encore rien demandé ce matin. Regardez ce que la commande nous donne en prime : la liste des correspondants, et sous chacun, les **flux** (*flow*) qu'il doit protéger, avec le nombre d'associations actives. Zéro partout.

Avant de réveiller la maison, demandons au routeur de tenir un journal des montées et des descentes. Une ligne suffit, et vous devriez la mettre sur tous vos Cisco :

{{step:ch22-journal-session}}

Puis un magnétophone, et un premier appel :

{{step:ch22-ecoute}}

{{step:ch22-reveil}}

{{step:ch22-session-debout}}

Trois états dans une même sortie, et c'est ce qui la rend précieuse :

- le flux de `10.20.0.0` vers Ancelin a **deux** associations : une par sens, il vit ;
- le flux du silo, `10.21.0.0`, en a **zéro**, sous le même correspondant : personne ne s'en est servi. Vous vous souvenez de la règle du chapitre 13, une ligne de liste, une paire d'associations ;
- Tréval dort toujours.

| `Session status` | Ce que cela veut dire |
|---|---|
| `UP-ACTIVE` | phase 1 et phase 2 debout |
| `UP-IDLE` | phase 1 debout, aucune phase 2 |
| `UP-NO-IKE` | phase 2 debout, phase 1 expirée : les données passent encore |
| `DOWN-NEGOTIATING` | on appelle, et cela n'aboutit pas |
| `DOWN` | rien, et personne n'appelle |

La différence entre les deux dernières lignes répond exactement à notre question. `DOWN` alors qu'un utilisateur est en train d'essayer : le paquet n'arrive pas jusqu'au tunnel. Ce n'est pas IKE qu'il faut soupçonner, mais ce qui se passe **avant** : une route, une liste d'accès, une traduction d'adresses, une carte oubliée.

Réveillons aussi les deux autres :

{{step:ch22-reveil-treval}}

{{step:ch22-reveil-brezac}}

### Question 3 : la phase 1 est-elle debout ?

Quatre marques, quatre commandes, un seul mot à chercher dans chacune.

{{step:ch22-phase1-cisco}}

Chez Cisco, en IKEv1, le mot est `QM_IDLE`. En IKEv2, la commande est `show crypto ikev2 sa` et le mot est `READY`.

{{step:ch22-phase1-huawei}}

Chez Huawei, le mot est `RD`, sur une ligne `v1:1` ou `v2:1` : le chiffre après les deux-points est le numéro de la **phase**.

{{step:ch22-phase1-fgt}}

Chez FortiGate, `IKE SA: created 1/1`. Un `0/0` ou un `0/1` serait un non.

{{step:ch22-phase1-linux}}

Et chez strongSwan, `ESTABLISHED`, avec un numéro entre crochets.

::: info
Une seule de ces commandes suffit pour répondre, puisque les deux côtés partagent la même association. Choisissez le côté où vous avez déjà une fenêtre ouverte. En revanche, quand la réponse est « non », allez voir **les deux** : celui qui refuse sait pourquoi, celui qui est refusé le sait rarement.
:::

### Question 4 : et la phase 2 ?

Vous avez déjà les réponses sous les yeux. `Active SAs: 2` sur le Cisco ; une ligne `v1:2` ou `v2:2` sur le Huawei ; `IPsec SA: created 1/1` sur le FortiGate ; `INSTALLED` et des accolades sous Linux.

Ajoutez toujours : *pour quel réseau ?* Une phase 2 debout pour les bureaux ne dit rien de l'atelier. C'est pour cela que l'on lit les flux du Cisco un par un, et que le FortiGate compte ses sélecteurs : `2/1` veut dire « deux prévus, un seul debout ».

### Question 5 : les compteurs montent-ils ?

C'est la question que l'on oublie, et c'est la plus bavarde. Première lecture :

{{step:ch22-compteurs-1}}

Et maintenant, quatre `ping`, ni plus ni moins :

{{step:ch22-compteurs-ping}}

{{step:ch22-compteurs-2}}

De 2 à 6 dans les deux sens. Quatre partis, quatre revenus.

::: remember
Un compteur ne se lit pas, il se **compare**. « encaps : 48 512 » ne veut rien dire. « 48 512, puis 48 516 après quatre `ping` » est une preuve.
:::

Le même contrôle, chez les trois autres :

{{step:ch22-compteurs-huawei}}

{{step:ch22-compteurs-fgt}}

{{step:ch22-compteurs-linux}}

`Outpacket` et `Inpacket`, `tx` et `rx`, deux blocs avec leur nombre de paquets : les mots changent, l'idée est la même. Et de l'un à l'autre, la lecture se croise. Ce qui **sort** de Kermaric doit **entrer** à Ancelin. Voici le tableau à garder :

| Chez moi | Chez l'autre | Où est la panne ? |
|---|---|---|
| sortie = 0 | — | chez moi, **avant** le tunnel : route, liste, NAT |
| sortie monte | entrée = 0 | **entre** nous : quelqu'un jette le protocole 50 |
| sortie monte | entrée monte, sortie = 0 | chez l'autre, **derrière** le tunnel : retour, politique, poste |
| sortie monte, entrée = 0 | tout monte | entre nous, **au retour** |
| tout monte | tout monte | pas dans le tunnel |

Cinq lignes. Elles valent, à elles seules, la moitié du chapitre 24.

### Les journaux : ce qui s'est passé avant votre arrivée

Les cinq questions décrivent le présent. Or on vous appelle toujours après. Pour le passé, il y a les journaux.

**Le Cisco**, grâce à la ligne ajoutée tout à l'heure :

{{step:ch22-journal-cisco}}

Une montée, l'heure, le correspondant. Sans `crypto logging session`, cette ligne n'existerait pas : par défaut, un routeur Cisco ne dit rien quand un tunnel monte.

**Le FortiGate** a mieux : un journal d'événements consacré au VPN. On règle d'abord le filtre, puis on affiche :

{{step:ch22-journal-fgt}}

- `execute log filter reset` oublie les filtres précédents. Commencez toujours par là, sinon vous chercherez longtemps un événement que votre filtre d'hier vous cache ;
- `category event` choisit les événements, et `field subtype vpn` ne garde que ceux du VPN ;
- `view-lines` dit combien de lignes afficher.

Chaque ligne est une suite de couples `nom=valeur`. Elle est longue, je n'en garde qu'une ici. N'essayez pas de tout lire : quatre champs font le travail. `vpntunnel` dit lequel, `remip` avec qui, `action` ce qui s'est passé, et `status` avec `reason` pourquoi cela a échoué. Un tunnel qui monte écrit cinq lignes, dans l'ordre :

| `logid` se termine par | `action` | Traduction |
|---|---|---|
| `37127` | `negotiate` | la phase 1 avance |
| `37129` | `negotiate` | la phase 2 avance |
| `37133` | `install_sa` | les clés sont installées, avec les deux SPI |
| `37139` | `phase2-up` | ce sélecteur est debout |
| `37138` | `tunnel-up` | le tunnel est debout |

Et quand ça se passe mal : `37124` pour une erreur de phase 1, `37125` pour une erreur de phase 2, `37136` pour un correspondant déclaré mort. Pour ne voir que les ennuis, on ajoute `execute log filter field level error`. Vous vous en servirez dès le prochain chapitre.

**Le Huawei** tient la liste des négociations qui ont échoué, avec le motif :

{{step:ch22-journal-huawei}}

Vide. C'est la meilleure nouvelle qu'il puisse vous donner.

**Le Linux**, enfin, raconte tout dans `/var/log/syslog`, sous le nom de `charon` :

{{step:ch22-journal-linux}}

::: warning
Avant de rapprocher deux journaux, comparez les **horloges** :

{{step:ch22-heure-fgt}}

{{step:ch22-heure-cisco}}

Une heure d'écart, à la même minute. Le FortiGate affiche l'heure locale, le Cisco l'heure universelle (`UTC`). Ce n'est pas une panne, c'est un réglage de fuseau. Mais celui qui cherche à 14 h 12 chez l'un ce qui s'est passé à 13 h 12 chez l'autre conclura que « le journal ne contient rien ». L'étoile devant l'heure du Cisco vous dit d'ailleurs autre chose : son horloge n'est synchronisée avec personne. Nous en reparlerons au chapitre 25.
:::

### Lire une capture en dix secondes

Dernier témoin, et le seul qui ne prenne pas parti : le fil. Reprenons notre enregistrement du matin.

{{step:ch22-capture-saine}}

Voilà la silhouette d'un tunnel sain : neuf messages `isakmp`, puis de l'ESP qui va **et** qui vient, avec deux SPI. En IKEv2, ce serait quatre messages au lieu de neuf. Devant une capture de panne, on ne lit pas les détails. On regarde **où la silhouette s'arrête** :

| Ce que l'on voit | Ce que cela veut dire |
|---|---|
| rien du tout | personne ne demande le tunnel (question 2) |
| toujours la même question, aucune réponse | l'autre ne reçoit pas, ou ne veut pas parler |
| question, réponse, et la même question qui revient | la **réponse** n'arrive pas jusqu'à celui qui demande |
| un refus dès la première réponse | les algorithmes de phase 1 |
| l'échange chiffré commence, puis s'arrête | la clé, ou l'identité |
| tout l'échange, puis aucun ESP | la phase 2 |
| de l'ESP dans un seul sens | le retour |
| de l'ESP dans les deux sens | le tunnel marche, cherchez ailleurs |

::: question
Dans la vraie vie, je n'aurai pas de poste `ECOUTE` au milieu d'Internet !
:::

Non, et heureusement pour tout le monde. Mais chaque passerelle peut écouter sa propre patte. Sous Linux, c'est `tcpdump -i eth0`. Sur un FortiGate, c'est `diagnose sniffer packet wan1 "udp port 500 or esp"`. Sur les routeurs, il existe des fonctions de capture intégrées. Il vous faudra simplement parfois **deux** captures, une à chaque bout. Ce qui part de l'une et n'arrive pas à l'autre s'est perdu entre les deux.

### Cinq règles de conduite

La méthode dit où regarder. Ces règles disent comment se tenir.

1. **Notez l'heure et l'état avant de toucher à quoi que ce soit.** Copiez les sorties dans un fichier. Vous en aurez besoin pour comparer, et pour raconter.
2. **Demandez ce qui a changé.** Un tunnel qui marchait hier et ne marche plus aujourd'hui n'a pas été attaqué par la fatalité. Quelqu'un a fait quelque chose, et cette personne vous dira d'abord que non.
3. **Une seule modification à la fois.** Et si elle ne change rien, on la **défait** avant d'essayer la suivante.
4. **Repartez de zéro pour vérifier.** Un tunnel encore debout masque le défaut de celui qui ne saurait plus se monter. On efface les associations, puis on teste, dans **les deux sens**.
5. **Terminez par une ronde.** Ce qui marchait avant doit encore marcher après.

::: warning
Effacer les associations (`clear crypto session` et ses cousines) est un outil de **vérification**, pas un remède. Si tout repart après un `clear`, vous n'avez rien réparé : vous avez fait disparaître la preuve. Notez l'état d'abord, effacez ensuite.
:::

### Exercice : le nettoyage de Gaspard

Gaspard a « remis au propre » l'interface du routeur de Kermaric. Tapez ceci sans chercher à comprendre :

{{step:ch22-exo-coulisses}}

{{step:ch22-exo-ecoute}}

Dix minutes plus tard, Kermaric et Ancelin appellent en même temps :

{{step:ch22-exo-panne}}

{{step:ch22-exo-panne-ancelin}}

1. Posez les questions dans l'ordre. À laquelle obtenez-vous le premier « non » ?
2. Quelle différence y a-t-il entre la réponse de `show crypto session` et celle de ce matin, quand le tunnel dormait ?
3. Que raconte la capture ? D'où viennent les messages, et pourquoi restent-ils sans réponse ?
4. Réparez, puis vérifiez dans les deux sens.

#### Correction

**1.** Les passerelles se joignent :

{{step:ch22-exo-q1}}

Donc question 2, et voilà le « non » :

{{step:ch22-exo-q2}}

**2.** Ce matin, la commande listait deux correspondants en `DOWN`. Maintenant, elle ne liste **rien**. Un tunnel endormi est connu du routeur ; ici, le routeur ne sait même plus qu'il a des tunnels. La seconde commande dit pourquoi. La carte `MOULINS` est là, ses deux lignes aussi, avec leurs correspondants. Mais sous `Interfaces using crypto map`, il n'y a plus personne. C'est le piège signalé dès le chapitre 6 : une carte parfaite, relue, sauvegardée, posée nulle part.

**3.** La capture :

{{step:ch22-exo-capture}}

Ancelin appelle, `phase 1 I ident`, et recommence une seconde plus tard. Kermaric ne répond pas : sans carte sur l'interface, il ne parle plus IKE avec le dehors. Et de son côté, il n'appelle pas non plus. Le `ping` de `PC-KERMARIC` est bien parti, mais **en clair**, vers l'opérateur, qui n'en a rien fait.

Remarquez au passage ce qu'un technicien pressé, assis à Ancelin, aurait conclu : « je vois mes demandes, aucune réponse, c'est l'opérateur qui filtre ». Il aurait ouvert un ticket. L'opérateur aurait répondu mardi.

**4.** Une ligne, et la vérification qui va avec :

{{step:ch22-exo-reparer}}

{{step:ch22-exo-verifier}}

{{step:ch22-exo-verifier-ancelin}}

Et l'on n'oublie pas l'autre tunnel posé sur la même carte, celui de Tréval : la dernière commande montre qu'il a retrouvé son interface, lui aussi.

::: summary
- Cinq questions, dans l'ordre : **joignable ? demandé ? phase 1 ? phase 2 ? compteurs ?** On s'arrête au premier « non ».
- `show crypto session` montre tous les tunnels d'un Cisco : `DOWN` (personne n'appelle) n'est pas `DOWN-NEGOTIATING` (on appelle en vain). Une liste **vide** : la carte n'est posée sur aucune interface.
- Le bon mot : `QM_IDLE` ou `READY` (Cisco), `RD` (Huawei), `created 1/1` (FortiGate), `ESTABLISHED` puis `INSTALLED` (strongSwan).
- Un compteur se **compare** : on lit, on envoie quatre `ping`, on relit, des deux côtés.
- Journaux : `crypto logging session` puis `show logging` ; `execute log filter …` puis `execute log display` ; `display ike error-info` ; `grep charon /var/log/syslog`. Et l'on compare d'abord les **horloges**.
- Une capture se lit à sa silhouette : on cherche où elle s'arrête.
- On note avant de toucher, on change une chose à la fois, on vérifie dans les deux sens, on termine par une ronde.
:::
