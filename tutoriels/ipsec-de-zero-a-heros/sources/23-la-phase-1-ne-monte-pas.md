## La phase 1 ne monte pas

Vous avez posé les deux premières questions. Les passerelles se joignent, quelqu'un demande bien le tunnel, et la réponse à la troisième est « non ». Bonne nouvelle : le champ des possibles vient de se réduire à six familles de pannes. Six, pas soixante.

Dans ce chapitre, Gaspard va les provoquer une par une. Je vous montre chaque fois ce que l'on voit **avant** de savoir, comme dans la vraie vie, et vous essayez de nommer le coupable avant moi. Les commandes de la rubrique « Dans les coulisses » sont à taper les yeux mi-clos.

### Jusqu'où est-on allé ?

Rappelez-vous l'exercice du chapitre 11 : la même erreur n'a pas le même sens selon **l'endroit** où elle apparaît. Une phase 1 se déroule en trois temps, et chacun a ses maladies.

| Le temps | Ce qui s'y passe | Ce qui peut casser |
|---|---|---|
| 1. On s'appelle | le premier message part, une réponse revient | un filtre, une mauvaise adresse, la **version** d'IKE, le **mode** |
| 2. On s'accorde | les algorithmes, puis Diffie-Hellman | la **proposition** |
| 3. On se reconnaît | les identités et les preuves, chiffrées | la **clé**, l'**identité**, le **certificat** |

Avant de chercher *quoi*, on cherche *quel temps*. Pour cela, il faut deux choses : l'état affiché par les passerelles, et la capture.

### Première panne : le grand silence

**Dans les coulisses.** Gaspard a trouvé sur un forum « la liste d'accès qui protège votre routeur d'Internet ». Il l'a posée à Kermaric.

{{step:ch23-filtre-coulisses}}

{{step:ch23-filtre-ecoute}}

**Le symptôme.** Kermaric ne joint plus Ancelin :

{{step:ch23-filtre-panne}}

**L'enquête.** Question 1 :

{{step:ch23-filtre-q1}}

Cinq sur cinq. L'opérateur est innocent. Question 2 :

{{step:ch23-filtre-q2}}

`DOWN-NEGOTIATING` : le routeur appelle bel et bien. Question 3 :

{{step:ch23-filtre-q3}}

`MM_NO_STATE` : on est resté au premier temps. Deux explications possibles, disait le chapitre 7 : personne ne répond, ou la réponse est un refus. La capture départage :

{{step:ch23-filtre-capture}}

Lisez lentement, car il y a un piège. Ancelin **a répondu** : `phase 1 R ident`, quelques millionièmes de seconde après la question. Et pourtant Kermaric repose exactement la même question quatre secondes plus tard, comme si de rien n'était.

::: remember
**Question, réponse, même question.** Celui qui demande n'entend pas la réponse. La panne n'est ni dans l'accord, ni chez l'autre : quelque chose jette ce qui **revient**, entre l'endroit de la capture et celui qui a posé la question.
:::

Entre `ECOUTE` et le cerveau du routeur, il ne reste que l'opérateur, qui n'a rien changé, et l'interface du routeur :

{{step:ch23-filtre-coupable}}

`ip access-group FILTRE-INTERNET in`, et une liste qui avoue. Elle laisse entrer les `ping` et les réponses aux connexions TCP, et jette tout le reste : `deny ip any any`, avec un compteur qui monte. Or IKE voyage en **UDP**. Les questions sortent, car la liste ne regarde que ce qui entre. Les réponses se cassent le nez sur la porte.

Voyez comme le `ping` était trompeur. L'auteur de la liste l'avait autorisé, justement pour pouvoir dépanner. Il prouve que l'ICMP passe, et rien de plus.

**La réparation**, provisoire, est de retirer la liste :

{{step:ch23-filtre-reparer}}

{{step:ch23-filtre-verifier}}

::: info
Filtrer l'interface qui regarde Internet reste une excellente idée. C'est la liste qui est mauvaise, pas l'intention. Nous en écrirons une bonne au chapitre 25. En attendant, Gaspard range son forum.
:::

### Deuxième panne : le dialogue de sourds

**Dans les coulisses**, à Tréval :

{{step:ch23-algo-coulisses}}

{{step:ch23-algo-ecoute}}

**Le symptôme.** Ancelin ne peut plus commander :

{{step:ch23-algo-panne}}

**L'enquête.** Du côté qui appelle :

{{step:ch23-algo-huawei}}

La ligne `v2:1` de Tréval n'a pas son `RD`. Et le motif est écrit noir sur blanc : `phase1 proposal mismatch`. Sur le fil :

{{step:ch23-algo-capture}}

Deuxième temps. Ancelin énumère ce qu'il sait faire (`encr`, `integ`, `dh`), et Tréval répond `no_protocol_chosen` : rien de tout cela ne me convient. Si vous avez la main sur celui qui refuse, son journal dit la même chose avec ses mots :

{{step:ch23-algo-fgt}}

`level error` n'a gardé que les erreurs, et j'ai coupé tout ce qui précède la dernière. `reason="peer SA proposal not match local policy"` : ce que propose l'autre ne correspond pas à mon règlement.

::: question
D'accord, mais *lequel* des algorithmes ?
:::

Personne ne vous le dira. Ni l'un ni l'autre ne sait lequel des deux a raison. Il faut donc mettre les deux recettes côte à côte :

{{step:ch23-algo-comparer-fgt}}

{{step:ch23-algo-comparer-huawei}}

SHA-512 à gauche, SHA2-256 à droite. Sortez la feuille du chapitre 12 : elle dit SHA-256. C'est donc Tréval qui a dévié.

::: remember
Quand deux configurations diffèrent, **aucune des deux n'est « la bonne »**. C'est la feuille qui tranche. Pas de feuille ? Vous venez de découvrir pourquoi il en faut une.
:::

{{step:ch23-algo-reparer}}

{{step:ch23-algo-verifier}}

### Troisième panne : la clé

**Dans les coulisses**, à Ancelin, on a retapé la clé de Tréval :

{{step:ch23-cle-coulisses}}

{{step:ch23-cle-raz}}

{{step:ch23-cle-ecoute}}

**Le symptôme** est toujours le même, c'est bien le problème :

{{step:ch23-cle-panne}}

**L'enquête** commence cette fois par la capture, pour changer :

{{step:ch23-cle-capture}}

Quatre messages, comme pour une réussite. L'accord sur les algorithmes a eu lieu (`ikev2_init`), l'échange chiffré aussi (`ikev2_auth`). Et derrière, **rien** : pas un seul paquet ESP. On est tombé au troisième temps. Le refus est à l'intérieur du dernier message, sous enveloppe, et l'espion ne le lira pas. Nous, si :

{{step:ch23-cle-huawei}}

{{step:ch23-cle-fgt}}

`authentication fail` d'un côté, `probable preshared key mismatch` de l'autre. Remarquez le mot *probable*. Le FortiGate ne peut pas en être sûr : il a reçu une preuve fausse, il ne sait pas pourquoi elle est fausse. Dans l'immense majorité des cas, c'est la clé.

Comparons donc les clés :

{{step:ch23-cle-illisible}}

::: error
Et là, l'impasse. Les clés sont affichées **chiffrées**, chaque marque à sa façon. Deux chaînes différentes ne prouvent pas que les clés diffèrent, et rien ne vous permet de les comparer entre un Huawei et un FortiGate.
:::

On ne compare pas une clé : on la **retape**, des deux côtés, depuis la source, c'est-à-dire le coffre où elle est rangée. Au clavier, méfiez-vous des jumeaux (`O` et `0`, `l` et `1`), et des copier-coller qui emportent une espace à la fin.

{{step:ch23-cle-reparer}}

{{step:ch23-cle-verifier}}

(Pour la petite histoire : `3135` au lieu de `3315`. Deux chiffres intervertis, la faute la plus humaine qui soit.)

### Quatrième panne : une langue morte

**Dans les coulisses**, à Brézac :

{{step:ch23-version-coulisses}}

**Le symptôme**, et la première question :

{{step:ch23-version-panne}}

{{step:ch23-version-q1}}

Tréval répond. Écoutons ce qui se passe quand Brézac appelle :

{{step:ch23-version-ecoute}}

{{step:ch23-version-appel}}

strongSwan insiste, patiente, réessaie, et finit par renoncer : `peer not responding`. Un grand silence, comme dans la première panne ? Regardons :

{{step:ch23-version-capture}}

Pas tout à fait. Dans la première panne, la réponse existait, et se perdait. Ici, **il n'y en a pas**. La même question, encore et encore, dans un seul sens. Alors, un filtre à Tréval ?

Possible. Mais regardez le premier mot de la ligne : `isakmp 1.0`. Brézac parle **IKEv1**. Et Tréval ?

{{step:ch23-version-fgt}}

Voilà. Une passerelle qui n'attend que de l'IKEv2 ne répond pas « je ne parle pas cette langue » à un message IKEv1. Elle l'ignore. Vu de l'autre bout, c'est exactement comme si elle était éteinte.

::: warning
Un silence a donc au moins **trois** causes : un filtre, une adresse de correspondant inconnue chez l'autre (il ne répond pas aux inconnus), et une version d'IKE qu'il n'attend pas. Avant d'écrire à l'opérateur, lisez la version dans votre propre capture. Cela prend cinq secondes, et l'opérateur vous en saura gré.
:::

{{step:ch23-version-reparer}}

{{step:ch23-version-verifier}}

### Cinquième panne : la porte refusée

**Dans les coulisses.** Vous avez lu le chapitre 7, et vous avez bien fait : à Kermaric, vous interdisez le mode agressif, une fois pour toutes.

{{step:ch23-agressif-coulisses-1}}

À Ancelin, Gaspard avait gardé une vieille note :

{{step:ch23-agressif-coulisses-2}}

{{step:ch23-agressif-ecoute}}

**Le symptôme**, dans les deux sens :

{{step:ch23-agressif-panne}}

{{step:ch23-agressif-autre-sens}}

**L'enquête** :

{{step:ch23-agressif-capture}}

`phase 1 I agg` : Ancelin propose le mode agressif, et personne ne lui répond. Dernière ligne, c'est Kermaric qui essaie à son tour, en mode principal (`ident`), et c'est Ancelin qui se tait. Deux personnes devant deux portes différentes, chacune attendant l'autre.

Celui qui refuse a pris la peine de l'écrire dans son journal :

{{step:ch23-agressif-journal}}

C'est ici que la règle du chapitre 22 prend tout son sens : quand la réponse est « non », on va voir **les deux** côtés. Ancelin ne sait rien. Kermaric sait tout. Un coup d'œil à la liste des correspondants suffit pour finir :

{{step:ch23-agressif-reparer}}

{{step:ch23-agressif-raz}}

{{step:ch23-agressif-verifier}}

On répare du côté d'Ancelin, bien sûr. Rouvrir le mode agressif à Kermaric aurait fait marcher le tunnel, et reculer la sécurité de vingt ans. Un dépannage n'est pas un prétexte pour démonter la serrure.

### Sixième panne : l'erreur sur la personne

**Dans les coulisses**, à Tréval :

{{step:ch23-identite-coulisses}}

**Le symptôme**, vu de Brézac :

{{step:ch23-identite-panne}}

`AUTHENTICATION_FAILED`. Troisième temps, et le même message que pour une mauvaise clé. Seulement, entre Tréval et Brézac, il n'y a plus de clé partagée depuis le chapitre 18 : il y a des certificats. Vous vérifiez les dates, l'autorité, la liste de révocation. Rien à redire, et pour cause : le certificat est bon.

Car à ce troisième temps, on présente **deux** choses : une preuve, et une **identité**. « Je suis untel, et voici la preuve. » Tréval vérifie la preuve, mais il vérifie aussi que cet *untel* est bien celui qu'il attend.

{{step:ch23-identite-fgt}}

{{step:ch23-identite-linux}}

Tréval attend quelqu'un qui se présente sous le nom de `labo.brezac.example`. Brézac, lui, se présente sous le nom inscrit dans son certificat, `C=FR, O=Les Moulins de Treval, CN=203.0.113.18`. Ce n'est pas le nom attendu, et la meilleure preuve du monde n'y changera rien. Avec une clé partagée, la panne serait exactement la même : une passerelle à qui l'on n'a rien dit se présente alors par son adresse.

::: info
Vérifier l'identité est une **bonne** pratique, et presque une obligation avec des certificats : c'est ce qui empêche le moulin voisin, dont le certificat est parfaitement valable, de se faire passer pour Brézac. Mais elle se décide à deux. L'identité est une ligne de la feuille, comme le reste. Chez strongSwan, c'est `leftid` ; chez Cisco, `match identity remote` ; chez Huawei, `local-id` et `remote-id` ; chez FortiGate, `peertype` et `peerid`.
:::

Cette panne arrive aussi toute seule, le jour où une passerelle passe derrière un NAT. Son adresse visible change, mais elle continue à se présenter sous son adresse **intérieure**, que l'autre n'a jamais vue.

Le changement n'était écrit sur aucune feuille : on revient en arrière.

{{step:ch23-identite-reparer}}

{{step:ch23-identite-verifier}}

### Et les certificats ?

Quand on se reconnaît par certificat, comme aux chapitres 17 et 18, le troisième temps gagne quatre occasions de rater :

| Ce qui ne va pas | Comment on le reconnaît | Où regarder |
|---|---|---|
| le certificat a **expiré** | tout marchait hier, rien n'a été touché, et ça tombe à une heure ronde | la date de fin |
| il n'est **pas encore valable** | la passerelle vient de redémarrer | l'**horloge** de la passerelle |
| l'autorité est **inconnue** | le tunnel n'a jamais marché | le certificat de l'autorité, chez celui qui vérifie |
| le **nom** ne correspond pas | la preuve est bonne, l'identité non | le nom inscrit dans le certificat, comme ci-dessus |

::: warning
Pensez à l'**horloge**. Un équipement qui a perdu l'heure pendant une coupure croit vivre des années en arrière : tous les certificats du monde lui paraissent « pas encore valables ». La panne ressemble à de la cryptographie, le remède est un serveur de temps.
:::

### Le tableau des signatures

Voici tout le chapitre sur une page. C'est le tableau que j'aurais aimé avoir le premier vendredi.

| Ce que montre la capture | Cisco (IKEv1) | Huawei | FortiGate | strongSwan | Le coupable |
|---|---|---|---|---|---|
| question, réponse, même question | `MM_NO_STATE` | rien | rien | `retransmit` | un filtre au **retour** |
| la question seule, sans fin | `MM_NO_STATE` | rien | rien | `peer not responding` | filtre, version d'IKE, mode, correspondant inconnu |
| un refus au premier échange | `MM_NO_STATE` | `phase1 proposal mismatch` | `peer SA proposal not match local policy` | `NO_PROPOSAL_CHOSEN` avant `IKE_SA established` | les algorithmes, le groupe |
| tout l'échange, puis plus rien | `MM_KEY_EXCH` | `authentication fail` | `probable preshared key mismatch` | `AUTHENTICATION_FAILED` | la clé, l'identité, le certificat |

### Exercice : une panne peut en cacher une autre

Lundi matin, à Ancelin. Tapez ceci sans regarder l'écran :

{{step:ch23-exo-coulisses}}

{{step:ch23-exo-raz}}

{{step:ch23-exo-panne}}

1. Quel temps, et quelle famille ? Trouvez la preuve à Tréval.
2. Réparez. Et si cela ne marche toujours pas, ne revenez surtout pas en arrière sans avoir relu le journal.
3. Combien de pannes y avait-il ? Aurait-on pu les voir toutes les deux du premier coup ?

#### Correction

**1.** Le journal de Tréval :

{{step:ch23-exo-indice-1}}

Deuxième temps, donc les algorithmes. La recette d'Ancelin :

{{step:ch23-exo-relire}}

SHA2-512, alors que la feuille dit SHA-256. On corrige :

{{step:ch23-exo-reparer-1}}

**2.** Et l'on réessaie :

{{step:ch23-exo-encore}}

Toujours rien ! C'est le moment où l'on est tenté de remettre SHA2-512, « puisque ça n'a rien changé ». Relisons d'abord le journal :

{{step:ch23-exo-indice-2}}

Si, cela a changé quelque chose : **l'erreur n'est plus la même**. Nous étions au deuxième temps, nous voilà au troisième. La première réparation était juste ; elle a simplement découvert une seconde panne, la clé.

{{step:ch23-exo-reparer-2}}

{{step:ch23-exo-verifier}}

{{step:ch23-exo-verifier-retour}}

**3.** Deux pannes. Et non, impossible de les voir ensemble : on ne se présente pas à quelqu'un avec qui l'on n'a pas réussi à parler. Chaque temps cache le suivant.

::: remember
Après une réparation, ne demandez pas seulement « est-ce que ça marche ? ». Demandez : « est-ce que l'on est allé **plus loin** ? » Un message d'erreur qui change est un progrès.
:::

::: summary
- Une phase 1 a **trois temps** : on s'appelle, on s'accorde, on se reconnaît. On cherche d'abord à quel temps on est tombé.
- **Question, réponse, même question** : la réponse est jetée au retour. Cherchez un filtre du côté de celui qui demande.
- **La question seule** : filtre, version d'IKE, mode agressif refusé, ou correspondant inconnu. Lisez `isakmp 1.0` ou `2.0` dans la capture.
- **Un refus immédiat** : les algorithmes. On compare les deux recettes à la **feuille**, pas l'une à l'autre.
- **Tout l'échange, et pas d'ESP** : la clé, l'identité, ou le certificat. Une clé ne se compare pas, elle se retape.
- Celui qui refuse sait pourquoi : `show logging`, `display ike error-info`, `execute log display`, `/var/log/syslog`.
- Une panne en cache une autre : si l'erreur **change**, vous avancez.
:::
