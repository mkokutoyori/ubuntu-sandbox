## Auditer un parc de tunnels

La directrice pose un courrier sur votre bureau. C'est l'assureur des Moulins. Il est poli, il tient en une phrase : « Merci de nous démontrer que les liaisons entre vos sites sont protégées. »

Vous pourriez répondre « elles le sont, c'est moi qui les ai faites ». C'est vrai, et cela ne vaut rien. L'assureur n'a pas demandé si vous en étiez convaincu. Il a demandé de le **démontrer**.

**Auditer**, c'est comparer ce qui **est** à ce qui **devrait être**, et garder la preuve de la comparaison. Si l'audit est votre métier, vous êtes ici chez vous : ce chapitre vous donne les commandes et les critères propres à IPsec. Si vous êtes administrateur, il vous fera passer une journée de l'autre côté du bureau. C'est très instructif.

Avant de commencer, une petite mise en scène. Collez ceci à Tréval, et **oubliez-le aussitôt**. Dans une minute, vous serez l'auditeur, et l'auditeur n'a rien vu :

{{step:ch26-coulisses}}

::: warning
Un auditeur ne contrôle pas son propre travail. Vous avez monté ces tunnels, vous êtes donc la dernière personne à qui l'on devrait confier leur audit. Nous le ferons quand même, parce que c'est un livre. Dans la vraie vie, demandez à quelqu'un d'autre, ou au moins **dites-le** dans le rapport.
:::

### Cinq temps

<figure><img src="figures/cinq-temps-audit.svg" alt="Cadrer, collecter, comparer, conclure, suivre"/><figcaption>Cadrer, collecter, comparer, conclure, suivre</figcaption></figure>

1. **Cadrer.** Quels équipements, quelle période, quels critères ? Et avec quel accord écrit ?
2. **Collecter.** On photographie l'état des lieux, sans rien modifier.
3. **Comparer.** Chaque critère est confronté à sa preuve.
4. **Conclure.** Un écart devient un constat, avec un risque et une recommandation.
5. **Suivre.** On revient vérifier. Sinon, les quatre premiers temps n'ont servi qu'à noircir du papier.

L'erreur de débutant est de commencer par le deuxième. On récolte alors quarante fichiers, et l'on cherche ensuite ce que l'on pourrait bien leur reprocher.

### Les critères : la grille

Un critère, c'est une phrase à laquelle on peut répondre par **oui** ou par **non**. « Le VPN est bien sécurisé » n'est pas un critère. « Aucune phase 1 n'accepte le triple DES » en est un.

| N° | Le critère | La source |
|---|---|---|
| **1** | Chaque tunnel a un responsable, un correspondant et une raison d'être connus | bonne pratique, inventaire |
| **2** | IKEv2 seul ; ni IKEv1, ni mode agressif | RFC 9395 |
| **3** | Ni DES, ni 3DES, ni MD5 ; groupe Diffie-Hellman 14 au moins | RFC 8221, RFC 8247 |
| **4** | PFS active, durées fixées et identiques des deux côtés | règle interne, chapitre 25 |
| **5** | Une clé par tunnel, tirée au sort, renouvelée ; ou des certificats | règle interne, chapitre 25 |
| **6** | IKE et ESP acceptés des seuls correspondants connus, sauf exception écrite | règle interne, chapitre 25 |
| **7** | Le tunnel n'ouvre que les réseaux et les services nécessaires | moindre privilège |
| **8** | L'administration passe par un protocole chiffré, depuis un réseau désigné, sous des comptes nominatifs | bonne pratique |
| **9** | Les horloges sont synchronisées, et les journaux sortent de l'équipement | bonne pratique |
| **10** | Le comportement a été **testé**, pas seulement lu | chapitre 24 |

La colonne de droite n'est pas décorative. Un auditeur qui dit « je n'aime pas le triple DES » exprime un goût. Un auditeur qui dit « la RFC 8221 déconseille 3DES pour ESP » exprime un écart. On discute les goûts, on corrige les écarts.

#### Les textes, et ce qu'ils disent vraiment

| Le texte | De quoi il parle | Ce qu'on peut en citer |
|---|---|---|
| **RFC 8221** (2017) | les algorithmes d'ESP et d'AH | AES-CBC et AES-GCM obligatoires dans les produits ; DES et HMAC-MD5 interdits ; 3DES déconseillé |
| **RFC 8247** (2017) | les algorithmes d'IKEv2 | groupe 14 obligatoire, groupe 19 recommandé ; groupes 2 et 5 déconseillés ; groupe 1, DES et MD5 interdits |
| **RFC 9395** (2023) | la fin d'IKEv1 | IKEv1 est obsolète ; les systèmes qui l'utilisent devraient passer à IKEv2 |
| **NIST SP 800-77 Rev. 1** (juin 2020) | un guide général, *Guide to IPsec VPNs* | un cadre pour choisir, déployer et exploiter |
| **ANSSI** (2012, version 1.1 en août 2015) | *Recommandations de sécurité relatives à IPsec pour la protection des flux réseau* | un guide en français, très lisible |

Trois précautions, car on se fait vite reprendre :

- ces RFC s'adressent d'abord à ceux qui **écrivent** les logiciels. « Obligatoire » y signifie « tout produit doit savoir le faire », pas « vous devez l'utiliser ». Leurs interdictions, en revanche, se transposent sans peine ;
- elles nuancent. La RFC 8247 laisse 3DES simplement **permis** dans IKEv2, alors que la RFC 8221 le déconseille dans ESP. N'écrivez pas « interdit » là où le texte dit « déconseillé » ;
- les guides vieillissent. Vérifiez toujours, le jour de votre audit, qu'il n'existe pas une version plus récente, et **citez la version** que vous avez lue.

::: question
Et si mon entreprise n'a aucune règle écrite ?
:::

Alors c'est votre premier constat. Ensuite, faites valider votre grille **avant** la collecte, par la personne qui recevra le rapport. Des critères découverts après coup, par ceux que l'on contrôle, ressemblent beaucoup à une embuscade.

### Les preuves, marque par marque

Une preuve répond à un critère. Voici celles que nous demanderons :

| Ce que l'on veut prouver | Cisco | Huawei | FortiGate | Linux |
|---|---|---|---|---|
| Modèle et version | `show version` | `display version` | `get system status` | `ipsec version` |
| L'heure | `show clock` | `display clock` | `get system status` | `date` |
| Ce qui est **configuré** | `show running-config` | `display current-configuration` | `show vpn ipsec …` | `cat /etc/ipsec.conf` |
| Ce qui est **négocié** | `show crypto ikev2 sa`, `show crypto session` | `display ike sa` | `get vpn ipsec tunnel summary` | `ipsec statusall` |
| La porte | `show running-config` | `display current-configuration` | `show firewall policy` | `iptables -S`, `ss -lntu` |
| Les comptes | `show running-config` | `display local-user` | `show system admin` | droits de `ipsec.secrets` |

Regardez les troisième et quatrième lignes : configuré, négocié. Il faut **les deux**. Au dernier exercice du chapitre 25, le tunnel de Gaspard négociait une recette forte tout en acceptant une recette faible. L'état seul vous aurait rassuré, la configuration seule ne vous aurait pas dit ce qui tournait.

::: remember
Une preuve porte **quatre choses** : d'où elle vient, quand elle a été prise, par quelle commande, et de quoi démontrer qu'on ne l'a pas retouchée. Une capture d'écran collée dans un courriel n'en a aucune.
:::

### Le script de collecte

Quatre passerelles, vingt-trois commandes. À la main, ce serait une matinée de copier-coller et deux oublis. `SRV-ERP` peut déjà joindre toutes les passerelles en SSH, le chapitre 25 lui en a donné le droit. À une exception près : Brézac n'accepte pas de mot de passe pour `root`. Il lui faut une clé.

{{step:ch26-cle-auditeur}}

On la dépose à Brézac :

{{step:ch26-cle-brezac}}

Et voici le script. Prenez le temps de le lire, il est plus simple qu'il n'en a l'air :

{{step:ch26-script}}

Tout tient dans la fonction `prendre`. Elle écrit d'abord une ligne `###` avec la date, l'équipement et la commande, puis elle ajoute la réponse, **erreurs comprises** (`2>&1`). Les quatre boucles ne font que l'appeler. Enfin, `sha256sum` calcule une empreinte de chaque fichier. Vous avez rencontré les empreintes au chapitre 3 ; en voici un usage très terre à terre.

Remarquez surtout ce que le script ne fait pas : aucun `configure`, aucun `set`. Un audit **regarde**.

{{step:ch26-collecter}}

::: warning
Trois reproches que vous pourriez me faire, et vous auriez raison. Le script se connecte avec un compte d'**administrateur** ; un auditeur devrait recevoir un compte en lecture seule. Le même mot de passe ouvre **trois passerelles**, ce qui est commode pour nous, et pour un voleur aussi. Enfin, ce dossier contient des configurations entières, et certains équipements y laissent les clés pré-partagées en clair. Il est plus sensible que tout ce que vous auditez : chiffrez-le, puis détruisez-le à la fin de la mission.
:::

#### La preuve est-elle bonne ?

{{step:ch26-preuves}}

Chaque réponse porte son heure et sa commande. Les empreintes correspondent. Recopiez le fichier `empreintes.sha256` dans votre rapport, ou envoyez-le à quelqu'un d'autre : si une virgule change plus tard dans une preuve, cela se verra.

Avant d'analyser, un réflexe : la collecte est-elle **complète** ? Une commande refusée laisse un fichier presque vide, et un fichier presque vide ne contient aucun défaut. C'est la façon la plus élégante de réussir un audit sans le vouloir.

{{step:ch26-echecs}}

Cinq, sept, cinq et six : vingt-trois réponses, aucun refus. On peut travailler.

### L'inventaire : combien de tunnels ?

La question paraît idiote. Tout le monde le sait, combien il y a de tunnels ! Demandez à la directrice : « trois à Tréval, un vers chaque moulin ». Demandez au schéma du chapitre 2 : trois. Demandez à l'équipement :

{{step:ch26-inventaire-treval}}

Quatre.

::: question
`198.51.100.77` ? Qui est-ce ?
:::

Excellente question. Confrontons d'abord avec les autres passerelles, car un tunnel a deux extrémités :

{{step:ch26-inventaire-autres}}

| Tunnel | Vu de Tréval | Vu d'en face |
|---|---|---|
| Tréval – Kermaric | oui | oui |
| Tréval – Ancelin | oui | oui |
| Tréval – Brézac | oui | oui |
| Kermaric – Ancelin | sans objet | oui, des deux côtés |
| Tréval – `198.51.100.77` | oui | **personne** |

C'est la technique la plus rentable de tout ce chapitre. On ne lit pas les tunnels, on les **apparie**. Celui qui reste seul au bord de la piste de danse a quelque chose à nous dire.

{{step:ch26-oublie}}

Mode agressif, 3DES, MD5, groupe 2, `peertype any`. C'est un catalogue. Tout ce que le chapitre 9 déconseillait est réuni dans un seul tunnel. Et le résumé dit `1/0`, sans un paquet reçu ni envoyé : il ne sert pas, au moins depuis le dernier redémarrage. Que permettrait-il, s'il montait ?

{{step:ch26-oublie-politique}}

De n'importe où, vers n'importe où, pour n'importe quoi. Renseignement pris auprès de Gaspard : « Ah oui ! C'est pour le monsieur qui réparait les meules. Il se connectait de chez lui. » Et il répare encore les meules ? « Non, il a pris sa retraite. »

L'adresse `198.51.100.77` appartient aujourd'hui à quelqu'un d'autre, qui n'a rien demandé. Pour entrer aux Moulins, il ne lui manque qu'un mot de passe. En mode agressif, souvenez-vous, de quoi le chercher tranquillement circule en clair (chapitre 7).

::: remember
Les tunnels oubliés sont rarement créés par des pirates. Ils sont créés par des gens serviables, pour quelqu'un de légitime, et personne ne pense à les fermer. Demandez toujours **la date de fin**.
:::

### Les algorithmes, en une seule commande

Les preuves sont des fichiers de texte : autant en profiter. Un seul filtre, sur tout le parc :

{{step:ch26-algorithmes}}

Lisez avec soin, un filtre ne réfléchit pas à votre place :

- à Brézac, `loaded plugins … md5 … rc2` est la liste de ce que strongSwan **sait** faire. Ce que nous l'autorisons à faire est dans la configuration, lignes `ike=` et `esp=`, et le `!` ferme la liste. Ce n'est **pas** un écart ;
- à Kermaric, la ligne contient `aggressive`, mais elle se termine par `disable`. C'est même un bon point ;
- à Tréval, trois lignes, toutes dans `VPN-MAINTENANCE`. Écart confirmé.

Sur cinq lignes, trois écarts et deux **faux positifs**. Un rapport qui accuserait Brézac de MD5 perdrait toute crédibilité au premier contradicteur.

### Les comptes

{{step:ch26-comptes}}

À Kermaric et à Ancelin, `gerant`, c'est vous. Mais qui sont Alice, Bob, Carl et Dave ? Personne aux Moulins ne porte ces prénoms. Ils étaient là avant vous, livrés avec les routeurs, et vous venez de travailler sur ces machines pendant vingt-cinq chapitres sans les voir.

::: info
Un vrai routeur n'arrive pas avec ces quatre prénoms : ce sont les comptes d'usine de notre laboratoire. Je les ai laissés exprès, car la situation, elle, est très réelle. Remplacez-les par `admin`, `test`, `stagiaire` ou le nom d'un ancien prestataire.
:::

À Ancelin, ils sont actifs (`A`) et autorisés en SSH, au niveau 1. Ce n'est pas le niveau de l'administrateur, mais c'est déjà un pied dans la maison. À Kermaric, la commande affiche leur mot de passe chiffré, de type 5, que j'ai coupé volontairement : on ne recopie pas de tels secrets dans un rapport.

À Tréval, un seul compte, `admin`, limité au réseau du moulin par `trusthost1`. L'accès est correct, mais il n'est pas nominatif : si deux personnes l'utilisent, le journal ne saura jamais laquelle.

### Les politiques

{{step:ch26-politiques}}

Une seule règle est précise, la 21 : elle ne laisse Ancelin ouvrir que `HTTP` et `PING`. Les autres disent `ALL`. Le tunnel est solide, mais une imprimante infectée à Kermaric pourrait frapper à toutes les portes du serveur de commandes.

Est-ce un écart ? Cela dépend de votre critère, et c'est bien pour cela qu'on l'écrit d'abord. Le nôtre, le numéro 7, dit « les réseaux et les services **nécessaires** ». Personne n'a pu nous fournir la liste des services nécessaires : l'écart est là.

### Les horloges et les portes

{{step:ch26-horloges}}

Deux choses à voir. Kermaric met une étoile devant son heure : chez Cisco, elle signifie que cette heure ne vient d'aucune source de confiance. Tréval annonce une heure de plus que les autres : rien de grave, il l'affiche dans le fuseau français quand les autres comptent en heure universelle.

Rien de grave, sauf le jour où vous comparerez deux journaux. Vous chercherez à 7 h 45 une panne notée à 8 h 45, et vous jurerez que Tréval n'a rien vu.

Et les portes du chapitre 25 ?

{{step:ch26-portes}}

`0` ligne en `any` pour IKE ou ESP à Kermaric. À Brézac, politique `DROP`, Tréval pour seul interlocuteur, et un fichier de secrets que `root` est seul à lire. Critère 6 : **conforme**. Écrivez-le ! Un rapport qui ne contient que des reproches n'est pas un audit, c'est une humeur.

### Écrire un constat

Voilà le vrai travail. Un constat tient en cinq cases, et aucune n'est facultative :

| La case | La question | Le piège |
|---|---|---|
| **Critère** | qu'attendait-on ? | citer un texte que l'on n'a pas lu |
| **Constat** | qu'a-t-on vu ? | y glisser un jugement |
| **Preuve** | où est-ce écrit ? | « voir la configuration » |
| **Risque** | et alors, que peut-il arriver ? | « risque de sécurité » |
| **Recommandation** | que fait-on, qui, quand ? | « renforcer la sécurité » |

Voici le nôtre, le plus grave.

> **Constat n° 1 : un tunnel sans propriétaire donne accès à tout le réseau de Tréval.** *Gravité : élevée.*
>
> **Critère.** Grille, points 1, 2, 3 et 7. La RFC 9395 déclare IKEv1 obsolète ; la RFC 8221 interdit HMAC-MD5 et déconseille 3DES dans ESP.
>
> **Constat.** `FGT-TREVAL` porte un tunnel `VPN-MAINTENANCE` vers `198.51.100.77`, en IKEv1 mode agressif, 3DES, MD5, groupe 2. La politique 99 accepte de ce tunnel toute source, toute destination et tout service. Aucune autre passerelle ne connaît ce correspondant. Le prestataire a cessé son activité. Compteurs nuls le jour de la collecte.
>
> **Preuve.** `treval.txt`, commandes `show vpn ipsec phase1-interface`, `phase2-interface`, `show firewall policy`, `get vpn ipsec tunnel summary`, collectées le 28 décembre 2026 ; empreintes en annexe.
>
> **Risque.** Quiconque dispose de cette adresse et devine la clé entre sur le réseau du siège sans restriction, jusqu'au serveur de commandes. Le mode agressif permet de rechercher cette clé hors ligne.
>
> **Recommandation.** Supprimer sans délai la politique, la phase 2 et la phase 1. Responsable : l'administrateur réseau. Échéance : le jour même. Puis tenir un inventaire des tunnels, avec un responsable et une date de fin.

Relisez la case « Constat » : pas un adjectif. Gaspard peut la lire à voix haute sans rougir, et sans pouvoir la contester. Et la case « Risque » raconte une histoire que la directrice comprend sans savoir ce qu'est MD5.

Les autres, en version courte :

| N° | Constat | Risque | Recommandation | Gravité |
|---|---|---|---|---|
| **2** | Quatre comptes inconnus, actifs, à Kermaric et à Ancelin | accès par un compte dont personne ne répond | les supprimer ; un compte par personne | élevée |
| **3** | Un même mot de passe administre trois passerelles | un vol en ouvre trois | un mot de passe par équipement, ou un serveur d'authentification | moyenne |
| **4** | Sept politiques de tunnel sur huit autorisent `ALL` | propagation d'un site à l'autre | lister les services utiles, puis restreindre | moyenne |
| **5** | L'heure de Kermaric ne vient d'aucune source de confiance, et les fuseaux diffèrent | journaux impossibles à rapprocher | une source NTP commune, un fuseau unique | faible |
| **6** | Le SSH de Kermaric n'offre que des échanges fondés sur SHA-1 (chapitre 25) | administration par un protocole vieillissant | mise à jour, ou remplacement du routeur | faible |

::: question
« Faible », « moyenne », « élevée » : qui décide ?
:::

Deux questions suffisent. Si cela arrive, est-ce **grave** ? Et est-ce **facile** à faire arriver ? Le tunnel oublié répond oui aux deux. L'horloge répond non aux deux. L'essentiel est d'appliquer la même règle à tout le monde, et de l'écrire en tête du rapport.

### Le script qui veille

Un audit est une photographie. Le lendemain, quelqu'un de serviable crée un tunnel « juste pour ce soir ». Gardez donc le script, et comparez la collecte de ce mois à celle du mois dernier : `diff` vous montrera ce qui a changé, et vous n'aurez plus qu'à demander pourquoi. La liste des tunnels qui apparaissent d'un mois sur l'autre est, à elle seule, l'un des meilleurs contrôles que je connaisse.

### Exercice : le contre-audit

Le rapport est remis. La directrice a lu le constat n° 1, elle est devenue pâle, puis elle a demandé que tout soit réglé avant midi.

1. Gaspard propose de mettre simplement la politique 99 en `status disable` : « comme ça, on peut revenir en arrière ». Que lui répondez-vous ?
2. Rédigez entièrement le constat n° 2, celui des comptes inconnus, avec ses cinq cases.
3. Corrigez les constats 1 et 2. Dans quel ordre supprime-t-on les pièces du tunnel, et pourquoi ?
4. Prouvez que c'est fait. Une capture d'écran de Gaspard ne suffit pas.

#### Correction

**1.** C'est mieux que rien, et parfaitement acceptable **pendant une heure**. Mais la phase 1 continuerait de répondre au correspondant, en mode agressif, avec une clé faible. Et une règle désactivée se réactive d'un clic, un jour de panne, par quelqu'un qui cherche. La sauvegarde de la configuration permet déjà de revenir en arrière.

**2.** Une rédaction possible :

> **Constat n° 2 : des comptes sans titulaire sont actifs sur deux passerelles.** *Gravité : élevée.*
>
> **Critère.** Grille, point 8 : l'administration se fait sous des comptes nominatifs.
>
> **Constat.** `R-KERMARIC` et `R-ANCELIN` portent chacun quatre comptes, `alice`, `bob`, `carl` et `dave`, qui ne correspondent à aucun employé. À Ancelin, ils sont actifs, autorisés en SSH, au niveau 1.
>
> **Preuve.** `kermaric.txt`, `show running-config` ; `ancelin.txt`, `display local-user` ; collecte du 28 décembre 2026.
>
> **Risque.** Une personne connaissant l'un de ces mots de passe peut ouvrir une session sur la passerelle. Elle y lirait l'état du réseau, et le journal désignerait quelqu'un qui n'existe pas.
>
> **Recommandation.** Supprimer ces comptes aujourd'hui ; rapprocher chaque trimestre la liste des comptes et celle du personnel. Responsable : l'administrateur réseau.

Vérifiez que vous n'avez **pas** écrit « les mots de passe sont faibles ». C'est peut-être vrai, mais nous ne l'avons pas mesuré. On ne met dans un constat que ce que l'on peut prouver.

**3.** De la surface vers les fondations : la politique, puis la phase 2, puis la phase 1. La politique d'abord, parce que c'est elle qui laisse passer. Et parce qu'un FortiGate protège ses pièces : il refuse de supprimer un objet dont un autre se sert encore.

{{step:ch26-suite-fgt}}

{{step:ch26-suite-cisco}}

{{step:ch26-suite-huawei}}

**4.** On refait la collecte, exactement la même, et l'on pose la même question :

{{step:ch26-suite-controle}}

Plus une seule mention du tunnel dans les preuves de Tréval, plus un seul de ces quatre prénoms dans tout le parc. Le constat est **clos**, et pas « déclaré clos » : c'est toute la différence entre les deux dernières lignes d'un rapport.

(J'ai effacé ici l'ancienne collecte pour ne pas mélanger les deux. Un vrai auditeur, lui, conserve la première : c'est elle qui prouve qu'il y avait un problème.)

::: summary
- Auditer, c'est comparer ce qui **est** à ce qui **devrait être**, preuves à l'appui. Et jamais sur son propre travail.
- Cinq temps : **cadrer, collecter, comparer, conclure, suivre**. La grille avant la collecte.
- Un critère se vérifie par oui ou par non, et il cite sa **source**. RFC 8221 pour ESP, 8247 pour IKEv2, 9395 pour la fin d'IKEv1.
- On collecte le **configuré** et le **négocié**, avec date, commande et empreinte. Une collecte incomplète ne trouve rien.
- On **apparie** les tunnels : celui que personne ne connaît en face est le premier suspect.
- Un filtre trouve des mots, pas des écarts. On écarte les faux positifs avant d'écrire.
- Un constat : **critère, constat, preuve, risque, recommandation**. Des faits, pas d'adjectifs, un responsable et une date.
- On écrit aussi ce qui est conforme. Et l'on **revient** vérifier.
:::
