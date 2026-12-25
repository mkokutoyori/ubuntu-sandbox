## Notre premier tunnel

Cinq chapitres sans avoir creusé le moindre mètre : je sais, vous commencez à trouver le temps long. Mais regardez le chemin parcouru. Vous savez ce que voit un espion, vous savez chiffrer, sceller, vous mettre d'accord en public et prouver qui vous êtes. Vous avez même fabriqué un paquet ESP à la main. Le terrain est prêt.

Aujourd'hui, on relie deux moulins. **Kermaric**, qui envoie le froment, et **Ancelin**, qui envoie le petit épeautre. Un Cisco d'un côté, un Huawei de l'autre. Deux marques, deux accents, un seul tunnel : autant commencer par le vrai test.

À la fin du chapitre, `PC-KERMARIC` parlera à `PC-ANCELIN` comme s'ils étaient dans la même pièce, et `ECOUTE` n'y comprendra plus rien.

### Le cahier des charges

Un tunnel se prépare sur le papier. Les deux passerelles doivent être d'accord sur **tout**, et l'expérience montre que deux personnes qui configurent chacune leur côté « de tête » ne sont d'accord sur rien. Voici donc notre feuille, celle que l'on remplit *avant* d'ouvrir un terminal :

| | Kermaric | Ancelin |
|---|---|---|
| Passerelle | `203.0.113.10` | `203.0.113.14` |
| Réseau à protéger | `10.20.0.0/24` | `10.30.0.0/24` |
| **Phase 1** (le bureau) | IKEv1, mode principal | *idem* |
| Chiffrement, hachage | AES-256, SHA-256 | *idem* |
| Diffie-Hellman | groupe 14 | *idem* |
| Authentification | clé pré-partagée `Meule-Bise-1187` | *idem* |
| Durée de vie | 28 800 s (8 h) | *idem* |
| **Phase 2** (le tunnel) | ESP, mode tunnel | *idem* |
| Chiffrement, sceau | AES-256, HMAC-SHA-256 | *idem* |

La colonne de droite est ennuyeuse à mourir. C'est la preuve que la feuille est bonne : tout ce qui n'est pas une adresse doit être **identique**, et les adresses doivent être **en miroir**.

::: question
IKEv1 ? Vous disiez au chapitre précédent qu'il fallait préférer IKEv2 !
:::

Et je le maintiens. Mais IKEv1 est encore dans la moitié des locaux techniques du monde, et surtout, il **montre** mieux son travail : deux phases bien séparées, des états qui portent un nom. C'est la voiture à boîte manuelle de l'auto-école. Nous passerons à IKEv2 au chapitre 8, et vous apprécierez d'autant plus.

### Kermaric : la phase 1

Ouvrez `R-KERMARIC`. Chez Cisco, les réglages de la phase 1 forment une **politique ISAKMP** (*ISAKMP policy*) :

{{step:ch06-cisco-phase1}}

Vous reconnaissez la feuille, ligne par ligne :

- `crypto isakmp policy 10` ouvre la politique numéro 10. Un routeur peut en avoir plusieurs ; il les propose de la plus petite à la plus grande, et l'autre côté choisit la première qui lui convient. Numérotez de dix en dix, vous serez content de pouvoir en glisser une au milieu ;
- `encryption aes 256`, `hash sha256`, `group 14`, `lifetime 28800` : le chiffrement, le hachage, le groupe Diffie-Hellman, la durée ;
- `authentication pre-share` : on se reconnaîtra grâce à une clé pré-partagée ;
- `crypto isakmp key … address …` : la clé, et **pour qui**. Elle est rangée à part, hors de la politique, parce qu'elle dépend du correspondant.

{{step:ch06-cisco-phase1-verif}}

`#14 (2048 bit)`, `AES (256 bit keys)`. Une minute de relecture ici en épargne trente plus tard.

::: warning
Si vous oubliez une ligne, IOS ne dit rien : il prend une valeur par défaut. Et les siennes datent du siècle dernier : DES, SHA-1, groupe 1. Écrivez **toujours** toutes les lignes, même celles que vous croyez connaître.
:::

### Kermaric : la phase 2

Pour la phase 2, il faut trois pièces, et une quatrième pour les tenir ensemble.

{{step:ch06-cisco-phase2}}

- Le **transform-set** dit *comment* protéger : ESP, AES-256 (`esp-aes 256`) et un sceau HMAC-SHA-256 (`esp-sha256-hmac`), en mode tunnel. C'est un simple nom donné à une recette ;
- la **liste d'accès** (*access-list*, ou ACL) dit *quoi* protéger : de `10.20.0.0` vers `10.30.0.0`. C'est notre **sélecteur** du chapitre 5, une ligne du règlement, la SPD. Le `0.0.0.255` est un masque à l'envers, une coquetterie de Cisco : lisez « les 256 adresses de ce réseau ».

::: question
Une liste d'accès, ce n'est pas fait pour bloquer du trafic ?
:::

D'habitude, si. Mais ici elle change de métier. `permit` ne veut pas dire « laisse passer », il veut dire « **protège** ». Ce qui n'est pas dans la liste n'est pas bloqué : il part en clair, comme avant. On l'appelle la **crypto ACL**, pour ne pas la confondre avec sa sœur.

Et maintenant, la pièce qui assemble les autres, la **crypto map** :

{{step:ch06-cisco-map}}

Lisez-la comme une phrase : « dans la carte `MOULINS`, à la ligne 10, pour parler à `203.0.113.14`, utilise la recette `AES256-SHA256`, et protège ce que décrit `KERMARIC-ANCELIN` ». Puis on la **pose sur l'interface** qui regarde Internet. C'est ce dernier geste qui met tout en service.

{{step:ch06-cisco-map-verif}}

::: remember
Une crypto map qui n'est posée sur aucune interface est parfaite, relue, sauvegardée, et ne sert à rien. Vérifiez toujours la dernière ligne : `Interfaces using crypto map`.
:::

### Ancelin : la même chose, avec l'accent

Ouvrez `R-ANCELIN`, et gardez la feuille sous les yeux. La phase 1 :

{{step:ch06-huawei-phase1}}

Huawei range la même chose en deux tiroirs :

- l'**`ike proposal`**, ce sont les algorithmes : l'équivalent exact de l'`isakmp policy`. Attention à `authentication-algorithm`, qui désigne ici le **hachage**, et à `authentication-method`, qui désigne la clé pré-partagée. Les deux noms se ressemblent, et tout le monde se fait avoir une fois ;
- l'**`ike peer`**, c'est le correspondant : son adresse, sa clé, la proposition à utiliser. `undo version 2` interdit IKEv2 avec lui, et `exchange-mode main` choisit le mode principal. Ne sautez pas cette ligne : laissé à lui-même, un routeur Huawei **ouvre** en IKEv2, et Kermaric, qui n'a que de l'IKEv1 à proposer aujourd'hui, ne saurait pas répondre.

Puis la phase 2, les trois mêmes pièces et leur assemblage :

{{step:ch06-huawei-phase2}}

- `acl number 3000` : le sélecteur. **En miroir** : la source est maintenant `10.30.0.0`, la destination `10.20.0.0` ;
- `ipsec proposal` : la recette, l'équivalent du transform-set ;
- `ipsec policy MOULINS 10 isakmp` : l'assemblage, l'équivalent de la crypto map. Et, là aussi, on la pose sur l'interface.

Relisons en regard de la feuille :

{{step:ch06-huawei-verif}}

`MODP-2048` est l'autre nom du groupe 14 : un nombre premier de 2 048 bits. Tout concorde.

### Et… rien

Le tunnel est-il monté ? Allons voir à Kermaric :

{{step:ch06-rien-encore}}

Deux listes vides. Pas de panique ! Rappelez-vous le schéma du règlement : tant que personne n'a rien à dire, IKE dort. Un tunnel de ce genre ne se monte pas quand on le configure, il se monte **quand quelqu'un en a besoin**. On parle de trafic **intéressant** (*interesting traffic*) : celui qui correspond à la crypto ACL.

Il nous faut donc du trafic. Mais avant cela, invitons un spectateur.

### Le moment de vérité

Sur `ECOUTE`, le magnétophone :

{{step:ch06-ecoute}}

À Kermaric, sur le poste Windows, on appelle Ancelin. C'est le `ping` qui échouait au chapitre 2, celui auquel l'opérateur répondait « jamais entendu parler » :

{{step:ch06-premier-ping}}

::: remember
Quatre réponses. Prenez le temps de savourer. Deux moulins, deux marques, un Internet hostile au milieu, et `10.20.0.10` parle à `10.30.0.10`.
:::

Aucun paquet perdu, même le premier : le routeur du simulateur le fait patienter pendant la négociation. Sur du vrai matériel, le premier `ping` est presque toujours sacrifié, parfois les deux premiers. Ne concluez jamais à une panne sur un `Request timed out` isolé.

Et l'espion ?

{{step:ch06-ecoute-lecture}}

C'est la plus belle capture du livre jusqu'ici. Elle se lit en deux temps.

**Neuf messages `isakmp`**, sur le port 500. Six en `phase 1`, trois en `phase 2/others`. `I` désigne l'initiateur, celui qui a appelé (Kermaric) ; `R` celui qui répond (*responder*). Et regardez apparaître le petit `[E]` au cinquième message : *encrypted*. C'est l'instant précis où Diffie-Hellman a fait son œuvre. À partir de là, même la négociation est chiffrée. Le chapitre suivant est tout entier consacré à ces neuf lignes.

**Puis les paquets `ESP`.** Le SPI, le numéro de séquence qui avance d'une unité, la longueur. Vous connaissez ces huit octets par cœur, vous les avez écrits à la main. Remarquez les **deux** SPI : un pour chaque sens.

Et maintenant, cherchez dans cette capture un `ICMP`, une adresse en `10.`, le nom d'un poste. Rien. L'espion sait que Kermaric et Ancelin se parlent, à quelle heure, et avec des paquets de 104 octets. Point final.

### Lire l'état du tunnel, côté Cisco

Quatre réponses à un `ping` prouvent que ça marche. Un professionnel veut savoir *comment*. La phase 1 d'abord :

{{step:ch06-isakmp-sa}}

`QM_IDLE` : *Quick Mode, idle*. Traduction : le bureau est ouvert, les négociateurs sont assis, et ils n'ont rien à faire. C'est **le bon état**, et le seul. Tous les autres noms que vous pourriez lire dans cette colonne sont des pannes, ou des négociations en cours ; nous les verrons au chapitre 7.

La phase 2 ensuite. Voici la commande que vous taperez le plus souvent de votre vie :

{{step:ch06-ipsec-sa}}

Elle est bavarde, mais vous connaissez déjà presque tout. Lisez-la par morceaux :

- `local ident` et `remote ident` : les **sélecteurs** négociés. De tel réseau, vers tel réseau ;
- `#pkts encaps` et `#pkts decaps` : les paquets mis sous enveloppe, et ceux qu'on en a sortis. Quatre et quatre ;
- `plaintext mtu 1438` : la taille du plus gros paquet que l'on peut confier au tunnel. Pourquoi pas 1 500 ? Le chapitre 14 y est consacré ;
- `inbound esp sas`, `outbound esp sas` : nos **deux** SA, une par sens, avec leur SPI. Ce sont ceux de la capture ;
- `remaining key lifetime` : ce qu'il leur reste à vivre, en kilo-octets et en secondes. Une heure par défaut.

::: remember
Dans `show crypto ipsec sa`, regardez **d'abord** les deux compteurs. `encaps` monte et `decaps` reste à zéro : vous parlez, personne ne répond. Les deux restent à zéro : rien n'entre dans le tunnel, le problème est chez vous. Les deux montent : le tunnel va bien, cherchez ailleurs.
:::

### Lire l'état du tunnel, côté Huawei

{{step:ch06-huawei-ike-sa}}

Une ligne par association. Dans la colonne `Phase`, `v1:1` est la phase 1 d'IKEv1, `v1:2` la phase 2. Les drapeaux disent `RD` pour *ready*, prête, et `A` pour *alone*, seule : ce routeur n'a pas de jumeau de secours. Si vous lisez `RD`, tout va bien.

{{step:ch06-huawei-ipsec-sa}}

Comparez avec le Cisco. Les SPI sont les mêmes, **croisés** : ce qui est `Outbound` à Ancelin est `inbound` à Kermaric. Les compteurs concordent. Et trois lignes précieuses, `Authentication Failure`, `Replay Failure`, `Decrypt Check Failure`, vous diraient si des paquets avaient été refusés pour un mauvais sceau, un rejeu, ou un contenu illisible.

### Le piège du ping depuis le routeur

Un dernier avertissement, parce qu'il fait perdre une heure à chaque débutant. Le tunnel fonctionne, vous venez de le voir. Vérifions-le depuis le routeur lui-même :

{{step:ch06-ping-routeur}}

Échec sur échec. Puis, avec `source GigabitEthernet0/1`, succès complet.

::: question
Le même routeur, la même destination, et deux résultats opposés ?
:::

Quand un routeur envoie un `ping`, il prend pour expéditeur l'adresse de l'interface par laquelle il sort : `203.0.113.10`, l'adresse **publique**. Or notre crypto ACL dit : « protège ce qui vient de `10.20.0.0/24` ». Ce `ping`-là n'en vient pas. Il est donc parti en clair, tout nu, vers une adresse privée, et l'opérateur l'a jeté (`U`, pour *unreachable*). Avec `source`, il porte l'adresse du moulin, et il entre dans le tunnel.

::: remember
On teste un tunnel **depuis un poste**, ou bien en précisant la source. Un `ping` tout court depuis la passerelle teste autre chose.
:::

### TP : vos premières heures de creusement

Fin de la première partie, place au TP ! Trois missions. Faites-les avant de lire la correction : dans le laboratoire, une erreur ne coûte rien.

#### Première mission : la preuve

*Difficulté : facile. Temps accordé : 10 minutes.*

Maëlle Tréval se méfie. « Votre tunnel, je veux bien. Mais je voudrais **voir** que la recette n'y est plus lisible. » Ancelin en a justement une copie. Publions-la sur un petit serveur Web, à l'intérieur du moulin :

{{step:ch06-tp-recette}}

Votre mission : télécharger `http://10.30.0.10/recette.txt` depuis `PC-KERMARIC`, et prouver, par une capture sur `ECOUTE`, que ni la recette ni même le mot `HTTP` n'apparaissent sur Internet. Un seul chiffre suffira.

Un indice : `strings` et `grep` vous ont servi au premier chapitre, et `grep -c` compte les lignes. Sous Windows, `curl.exe` télécharge une page.

#### Deuxième mission : l'énigme du matin

*Difficulté : élevée. Temps accordé : 30 minutes.*

Gaspard a eu une idée. « Ancelin aura peut-être un deuxième réseau un jour, alors j'ai vu large, comme ça c'est fait. » Tapez ceci à Ancelin, sans essayer de comprendre :

{{step:ch06-tp-coulisses}}

Puis remettez le tunnel à zéro à Kermaric, comme le ferait une coupure pendant la nuit :

{{step:ch06-tp-coulisses-reset}}

Le lendemain, Ancelin appelle : « Le tunnel est mort ! »

{{step:ch06-tp-ancelin-appelle}}

Vous prenez votre café, vous allez à Kermaric, vous essayez à votre tour… et ça marche. Vous rappelez Ancelin : chez eux aussi, maintenant, ça marche. Et demain matin, ce sera de nouveau mort.

Expliquez, puis réparez.

::: info
**Indice 1.** Regardez l'état des **deux phases** au moment exact où Ancelin est en panne.

**Indice 2.** Une crypto ACL n'est pas seulement un filtre. C'est aussi ce que l'on **propose** à l'autre côté.
:::

#### Troisième mission : le quiz du gardien

*Difficulté : moyenne. Sans terminal.*

1. `show crypto isakmp sa` affiche `QM_IDLE`, mais `show crypto ipsec sa` ne montre aucune SA. Quelle phase est en cause ?
2. Dans une capture, vous voyez neuf messages `isakmp`, puis des paquets ESP dans **un seul** sens. Que soupçonnez-vous ?
3. `encaps: 250`, `decaps: 0`, de votre côté. À qui téléphonez-vous ?

### Correction du TP

#### La preuve

{{step:ch06-tp-ecoute}}

{{step:ch06-tp-telecharger}}

{{step:ch06-tp-preuve}}

`0` : zéro ligne contenant `FARINE`, `secret` ou `HTTP`. Et la seconde commande dit ce que l'espion a vu à la place : une poignée de paquets entre deux adresses publiques. Imprimez-la, posez-la sur le bureau de la directrice, à côté de la capture du premier chapitre. Rien d'autre à ajouter.

#### L'énigme du matin

Au moment de la panne, à Kermaric :

{{step:ch06-tp-constat}}

La phase 1 est debout : `QM_IDLE`. La clé est bonne, les algorithmes aussi. C'est la **phase 2** qui manque. Donc on ne se dispute pas sur *qui* l'on est, mais sur *quoi* protéger.

Et maintenant, l'autre sens :

{{step:ch06-tp-kermaric-appelle}}

{{step:ch06-tp-ancelin-rappelle}}

Quand c'est Kermaric qui appelle, le tunnel se monte. Et une fois qu'il est monté, il sert dans les deux sens. Comparons donc les deux règlements :

{{step:ch06-tp-acl-huawei}}

{{step:ch06-tp-acl-cisco}}

Voilà le coupable. Ancelin dit `0.0.255.255` : tout `10.30.0.0/16`. Kermaric dit `0.0.0.255` : le seul `10.30.0.0/24`. Les deux ne sont plus en miroir. Et tout s'explique :

- quand **Ancelin** appelle, il propose « de `10.30.0.0/16` vers `10.20.0.0/24` ». Kermaric consulte son règlement : jamais entendu parler d'un si grand réseau. Refusé ;
- quand **Kermaric** appelle, il propose « de `10.20.0.0/24` vers `10.30.0.0/24` ». Ancelin regarde : c'est **contenu** dans ce qu'il autorise. Accepté.

Le tunnel ne marche donc que si c'est le côté le plus **étroit** qui frappe à la porte le premier. Cette panne-là, vous la rencontrerez dans la vraie vie, et on l'attribuera successivement à l'opérateur, à la météo, et à la mise à jour de Windows.

La réparation tient en deux lignes :

{{step:ch06-tp-reparer}}

{{step:ch06-tp-repartir}}

Et surtout, on vérifie **dans le sens qui échouait** :

{{step:ch06-tp-verifier}}

::: warning
Une panne de tunnel se teste dans **les deux sens**, et à chaque fois en repartant de zéro (`clear crypto session`). Un tunnel déjà monté cache le défaut de celui qui n'a pas su le monter.
:::

#### Le quiz

1. La **phase 2**. Le bureau est ouvert, mais on n'est pas d'accord sur la marchandise : sélecteurs, algorithmes ESP, ou PFS.
2. Un problème de **retour** : le destinataire reçoit, mais ne répond pas dans le tunnel. Une route qui manque chez lui, une politique de pare-feu, ou un poste qui n'a pas la bonne passerelle.
3. À la personne qui tient l'**autre** côté. Vos paquets partent bien ; rien ne revient. Mais demandez-lui d'abord ses propres compteurs : si son `decaps` monte, c'est sa réponse qui se perd ; s'il reste à zéro, ce sont vos paquets.

Votre laboratoire est maintenant dans l'état du fichier `01-fin-partie-1.json`. Si vous vous êtes perdu en route, importez-le : vous repartirez exactement d'ici.

::: summary
- Un tunnel commence par une **feuille** : mêmes algorithmes, même clé, réseaux **en miroir**.
- Chez **Cisco** : `crypto isakmp policy` et `crypto isakmp key` pour la phase 1 ; `transform-set`, crypto ACL et `crypto map` pour la phase 2. La crypto map se pose sur l'interface.
- Chez **Huawei** : `ike proposal` et `ike peer` ; `acl`, `ipsec proposal` et `ipsec policy`. Mêmes idées, mêmes pièces.
- Dans une crypto ACL, `permit` veut dire **protège**.
- Le tunnel se monte au premier trafic **intéressant**, pas avant ; le premier paquet est souvent perdu.
- `show crypto isakmp sa` : `QM_IDLE` est le bon état. `show crypto ipsec sa` : `encaps` et `decaps` doivent monter **tous les deux**.
- `display ike sa` et `display ipsec sa` disent la même chose à Ancelin.
- On teste depuis un poste, ou avec `source`, et dans **les deux sens**.
- Des sélecteurs qui ne sont pas en miroir donnent un tunnel qui ne se monte que d'un côté.
:::
