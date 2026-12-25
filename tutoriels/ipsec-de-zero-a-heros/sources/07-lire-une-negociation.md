# Partie 2 : Construire comme un pro {.part}

::: part-intro
Un tunnel tient debout, et vous savez dire s'il va bien. Il s'agit maintenant de comprendre **pourquoi** il tient, et surtout pourquoi, un jour, il ne tiendra plus. Nous allons lire les négociations mot à mot, passer à IKEv2, choisir des algorithmes que l'on n'aura pas honte de montrer à un auditeur, regarder un tunnel vieillir et mourir, et relier les trois premiers moulins entre eux. À la fin de cette partie, vous ne copierez plus des configurations : vous les écrirez.
:::

## Lire une négociation

Le tunnel de Kermaric fonctionne depuis une heure. C'est le moment idéal pour le démonter.

Il y a deux sortes de personnes devant un tunnel en panne. Les premières changent un réglage, essaient, en changent un autre, et finissent par ne plus savoir ce qui était juste au départ. Les secondes regardent **à quel message la conversation s'est arrêtée**, et savent aussitôt où chercher. Ce chapitre vous fait passer dans le second camp.

### Neuf messages, deux temps

Rappel du chapitre 5 : la phase 1 ouvre le bureau, la phase 2 négocie le tunnel. En IKEv1, le **mode principal** (*Main Mode*) prend six messages, le **mode rapide** (*Quick Mode*) en prend trois. Vous les avez vus défiler ; nous allons les ouvrir.

Repartons d'un tunnel éteint, et branchons deux oreilles à la fois : la capture d'`ECOUTE`, et le **débogage** (*debug*) du routeur, qui raconte ce qu'il pense pendant qu'il négocie.

{{step:ch07-remise-a-zero}}

{{step:ch07-ecoute}}

{{step:ch07-debug}}

{{step:ch07-ping}}

::: warning
Sur un routeur de production chargé, un `debug` peut coûter cher en processeur. On l'allume, on provoque **une** négociation, on l'éteint. Et on préfère `debug crypto isakmp` à `debug all`, qui a déjà mis fin à quelques carrières.
:::

### Ce que l'espion peut lire

L'option `-v` demande à `tcpdump` de déplier chaque message :

{{step:ch07-bavarde}}

Prenons-les deux par deux. Une négociation IKE, c'est toujours une question et une réponse.

**Messages 1 et 2 : « voici ce que je sais faire ».** Dans `sa`, Kermaric énumère sa politique : `enc value=aes`, `hash value=sha2-256`, `group desc value=modp2048`, `auth value=preshared`. Les nombres sont en hexadécimal : `lifeduration value=7080` fait 28 800 secondes, `keylen value=0100` fait 256 bits. Votre feuille du chapitre 6, à la lettre près. Ancelin répond en répétant la proposition qu'il a retenue. Et tout cela en clair : rien de secret, après tout, dans le nom d'un algorithme.

**Messages 3 et 4 : Diffie-Hellman.** `ke: key len=256` est la valeur publique, 256 octets, soit 2 048 bits : le groupe 14. `nonce` est un nombre tiré au hasard, qui garantit que deux négociations ne se ressemblent jamais. Quant aux deux `pay20`, `tcpdump` ne connaît que leur numéro : ce sont les empreintes d'adresses qui servent à **détecter un NAT** en chemin. Retenez leur existence, elles auront leur heure de gloire dans la partie 3.

**Messages 5 et 6 : « et maintenant, prouvons-nous qui nous sommes ».** `[E]`, `encrypted id` : le bureau est fermé à clé, l'espion est dehors. À l'intérieur, chacun envoie son identité et une empreinte calculée avec la clé pré-partagée. La clé elle-même ne voyage **jamais**.

**Messages 7, 8 et 9 : le mode rapide.** Trois messages chiffrés, qui portent un nouveau numéro, le `msgid`. Il y est question de sélecteurs, d'ESP et de SPI, mais l'espion n'en saura rien.

Une dernière curiosité, avec `-vv` :

{{step:ch07-cookies}}

Le **cookie** est un numéro de dossier de huit octets. Dans le premier message, la moitié droite est à zéro : Ancelin n'a pas encore ouvert le sien. Dans la réponse, elle est remplie. Voilà comment deux passerelles qui mènent cinquante négociations de front ne les mélangent pas.

### L'enveloppe, octet par octet

`tcpdump` nous mâche le travail, et c'est très bien. Mais il faut l'avoir fait une fois soi-même, comme on a fait un jour une division à la main. L'option `-X` affiche les octets bruts. Prenons le premier message, et lui seul :

{{step:ch07-octets}}

Pas de panique. Chaque ligne porte seize octets, groupés par deux, et le nombre de gauche (`0x0010`, `0x0020`…) dit où elle commence. Les vingt premiers octets, `4500 0098…`, sont l'en-tête IP que vous connaissez : `45` pour IPv4, et `0098`, soit 152, la longueur totale. `cb00 710a` vaut `203.0.113.10` : `cb` = 203, `00` = 0, `71` = 113, `0a` = 10. Suivent huit octets d'UDP, `01f4 01f4 0084 0000`, où `01f4` est le port 500, deux fois.

Et à partir de l'octet `0x001c`, sur les quatre derniers de la deuxième ligne, c'est IKE qui parle. Son en-tête fait toujours **28 octets**, quoi qu'il arrive :

| Octets | Ce que vous lisez | Ce que cela veut dire |
|---|---|---|
| 8 | un nombre au hasard | le cookie de Kermaric |
| 8 | `0000 0000 0000 0000` | celui d'Ancelin, encore inconnu |
| 1 | `01` | la première charge utile sera de type 1 : une SA |
| 1 | `10` | version **1**.**0** |
| 1 | `02` | type d'échange 2 : mode principal |
| 1 | `00` | drapeaux ; le premier bit dirait « chiffré » |
| 4 | `0000 0000` | numéro de message : zéro pendant toute la phase 1 |
| 4 | `0000 007c` | longueur : 124 octets |

Vérification : 20 d'IP, 8 d'UDP, 124 d'IKE, cela fait 152. Le compte est bon.

Juste derrière viennent les **charges utiles** (*payloads*), accrochées l'une à l'autre comme des wagons. Chacune commence par quatre octets : le type du wagon *suivant*, un octet réservé, et sa propre longueur. Ici `0d00 0038` : je mesure 0x38, soit 56 octets, et derrière moi arrive un wagon de type `0d` (13), un identifiant de fabricant.

Dans ce wagon se cache toute la feuille du chapitre 6. Cherchez les groupes qui commencent par `80` : le premier nombre désigne la question, le second la réponse.

| Attribut | Question | Réponse |
|---|---|---|
| `8001 0007` | 1 : chiffrement | 7 : AES |
| `8002 0004` | 2 : hachage | 4 : SHA-256 |
| `8004 000e` | 4 : groupe | 0x0e : 14 |
| `8003 0001` | 3 : authentification | 1 : clé pré-partagée |
| `800b 0001` | 11 : unité de durée | 1 : des secondes |
| `800c 7080` | 12 : durée | 0x7080 : 28 800 |
| `800e 0100` | 14 : longueur de clé | 0x0100 : 256 bits |

Vingt-huit octets pour dire « AES-256, SHA-256, groupe 14, huit heures ». Vos équipements ne s'échangent rien de magique : ils remplissent un formulaire, avec des cases numérotées.

::: question
Et les deux derniers wagons, les fameux `vid` ?
:::

Seize octets chacun, et toujours les mêmes. Ce sont des **identifiants** (*Vendor ID*) qui annoncent une capacité, une sorte de poignée de main maçonnique. Celui qui commence par `4a13 1c81` signifie « je sais traverser un NAT » (RFC 3947), celui qui commence par `afca d713`, « je sais faire du DPD » (RFC 3706), une politesse que nous rencontrerons au chapitre 10. Un outil d'audit qui reconnaît la marque d'un équipement à distance ne fait souvent rien d'autre que lire ces wagons-là.

### Ce que pense le routeur

L'autre oreille, maintenant. On éteint le débogage, et on relit le journal. Il est long ; il fait peur la première fois ; il devient votre meilleur ami la troisième.

{{step:ch07-journal-complet}}

Lisons-le comme une pièce de théâtre. `(I)` signifie *Initiator* : le journal est celui du premier qui a parlé. Sur l'autre routeur, vous liriez `(R)`, pour *Responder*.

**La mise en place.** `Created a peer struct for 203.0.113.14` : le routeur ouvre un dossier au nom d'Ancelin. `beginning Main Mode exchange` : il choisit la voie polie, en six messages. `sending packet … MM_NO_STATE` : la proposition est partie, et rien n'est acquis.

**L'examen de la proposition.** La réponse arrive (`received packet`). `Checking ISAKMP transform 1 against priority 10 policy` : le routeur compare ce qu'on lui offre à sa politique numéro 10, celle que vous avez écrite. Il égrène les critères l'un après l'autre, `encryption`, `keylength`, `hash`, `auth`, `default group`, puis rend son verdict : `atts are acceptable`. Les *atts* sont les **attributs**, les cases du formulaire que nous venons de déchiffrer.

**Diffie-Hellman.** `processing KE payload`, `processing NONCE payload` : les farines sont mélangées. `SKEYID state generated` est la ligne la plus discrète et la plus importante : c'est l'instant précis où les deux routeurs possèdent le même secret. Tout ce qui suit sera chiffré.

**L'identité.** `SA has been authenticated with 203.0.113.14`. La preuve d'Ancelin est bonne ; sa clé est la même que la nôtre.

**La phase 2.** `beginning Quick Mode exchange, M-ID of …` : un nouveau numéro de message, un nouvel échange, et l'état ne quittera plus `QM_IDLE`.

::: info
Deux nombres entre parenthèses, `(0)` puis `(1001)`. Le premier signifie « je n'ai pas encore de numéro pour ce dossier », le second est le `conn-id` de l'association, celui que vous retrouverez dans la colonne du même nom. Quand dix négociations s'entremêlent dans un journal, c'est ce nombre que l'on suit du doigt.
:::

Une fois l'ensemble compris, on n'a plus besoin de tout relire. Un filtre ne garde que les changements d'**état** :

{{step:ch07-journal}}

Trois lignes, et tout le mode principal est là :

| État | Ce qui vient de se passer | Messages |
|---|---|---|
| `MM_NO_STATE` | j'ai proposé, j'attends une réponse | 1 et 2 |
| `MM_SA_SETUP` | nous sommes d'accord sur les algorithmes | 3 et 4 |
| `MM_KEY_EXCH` | nous avons échangé nos valeurs Diffie-Hellman | 5 et 6 |
| `QM_IDLE` | nous nous sommes reconnus ; phase 1 terminée | 7, 8, 9 |

`MM` pour *Main Mode*, `QM` pour *Quick Mode*. Ces quatre noms sont ceux que `show crypto isakmp sa` affiche dans sa colonne `state`.

::: remember
L'état affiché est celui de la **dernière étape réussie**. Un tunnel bloqué vous dit donc, en un mot, ce qui a marché, et par soustraction ce qui ne marche pas.
:::

Quand tout est calme, une commande résume ce qui a été convenu, sans passer par le journal :

{{step:ch07-sa-detail}}

Une ligne, et votre feuille est dedans : `aes`, `sha256`, `psk`, groupe `14`, et le temps qu'il reste à vivre à cette phase 1. Notez cette commande : c'est elle que l'on demande au téléphone, parce qu'elle se dicte.

### Casser pour apprendre : la mauvaise clé

La théorie est belle, mais rien ne vaut une panne que l'on a soi-même provoquée. Une lettre de trop dans la clé, `Brise` au lieu de `Bise` :

{{step:ch07-mauvaise-cle}}

{{step:ch07-mauvaise-cle-ecoute}}

{{step:ch07-mauvaise-cle-ping}}

{{step:ch07-mauvaise-cle-etat}}

`MM_KEY_EXCH`. Lisez le tableau : les algorithmes sont bons, Diffie-Hellman est passé, mais personne n'a reconnu personne. C'est **la signature de la mauvaise clé pré-partagée**. Vous la reverrez.

Et l'espion, qu'a-t-il vu ?

{{step:ch07-mauvaise-cle-lecture}}

Comptez : cinq messages comme d'habitude, et le sixième n'est pas le bon. À la place d'une identité chiffrée, Ancelin envoie un `inf` (*informational*), sans `[E]`. Pour lui, le cinquième message est du bruit : il l'a déchiffré avec une clé tirée d'un mauvais secret, et il en est sorti n'importe quoi. Il ne peut même pas dire « ta clé est fausse » ; tout ce qu'il sait, c'est qu'il ne comprend plus rien.

::: info
Voilà pourquoi tant de routeurs journalisent une mauvaise clé sous le nom de *malformed message*, message mal formé. Ce n'est pas un problème de réseau, ni un paquet abîmé en chemin. C'est une clé.
:::

### Casser pour apprendre : le mauvais algorithme

On remet la bonne clé, et on change le hachage d'un seul côté :

{{step:ch07-mauvais-hachage}}

{{step:ch07-mauvais-hachage-ecoute}}

{{step:ch07-mauvais-hachage-ping}}

{{step:ch07-mauvais-hachage-etat}}

`MM_NO_STATE` : la conversation est morte à la première phrase. Soit personne n'a répondu, soit la réponse était « rien de tout cela ne me convient ».

::: question
Comment distinguer les deux ? Un correspondant éteint, et un correspondant qui refuse ?
:::

En sortant l'oreille, justement :

{{step:ch07-mauvais-hachage-lecture}}

Une question, une réponse, et la réponse est `NO-PROPOSAL-CHOSEN` : « je n'ai retenu aucune de tes propositions ». Ancelin est bien vivant. Il a lu notre `sha2-384`, il ne l'aime pas, il le dit. Remarquez ce qu'il ne dit **pas** : lequel des cinq critères l'a fâché. Il vous le laisse deviner, et c'est délibéré ; on ne détaille pas sa serrure à un inconnu.

On répare :

{{step:ch07-reparer}}

### Casser pour apprendre : le silence

Troisième panne, la plus bête de toutes. Éteignez `R-ANCELIN` avec le bouton de l'équipement :

{{step:ch07-silence-coupure}}

{{step:ch07-silence-ecoute}}

{{step:ch07-silence-ping}}

{{step:ch07-silence-etat}}

Le même `MM_NO_STATE` que tout à l'heure ! Vu du routeur, un refus et un silence se ressemblent comme deux gouttes d'eau. Mais sur le fil :

{{step:ch07-silence-lecture}}

Une question, et rien. Personne n'est là, ou quelque chose, en chemin, a mangé la question ou la réponse : un pare-feu qui bloque l'UDP 500, une adresse mal recopiée, un câble.

::: info
Un vrai routeur ne se décourage pas si vite. Il répète sa question cinq fois, à dix secondes d'intervalle, avant de renoncer, et vous verriez donc plusieurs lignes identiques. Notre simulateur, lui, comprend du premier coup.
:::

Rallumez Ancelin, il a mérité sa soupe :

{{step:ch07-silence-retour}}

### Le tableau à afficher au mur

Vous avez maintenant provoqué trois pannes, et chacune a laissé sa marque. Il en existe une quatrième, que l'exercice vous réserve. Gardez ce tableau sous la main :

| Ce que dit `show crypto isakmp sa` | Ce que montre la capture | Où chercher |
|---|---|---|
| `MM_NO_STATE` | `I`, `I`, `I`… et jamais de `R` | le chemin : adresse, câble, pare-feu sur UDP 500 |
| `MM_NO_STATE` | `I ident`, puis `R inf` | la politique de phase 1 : cinq critères à comparer |
| `MM_KEY_EXCH` | quatre `ident`, un `ident[E]`, puis `R inf` | la clé pré-partagée, ou l'identité |
| `QM_IDLE`, mais aucun trafic | tout le mode principal, puis `oakley-quick[E]` et `R inf[E]` | la phase 2 : transform-set, sélecteurs, PFS |

Trois secondes de lecture, et vous avez éliminé les trois quarts des hypothèses. C'est cela, dépanner : non pas trouver ce qui ne va pas, mais écarter, très vite, tout ce qui va.

### Le mode agressif, ou la politesse sacrifiée

Certaines configurations anciennes utilisent un autre mode de phase 1, le **mode agressif** (*aggressive mode*). Son argument de vente : trois messages au lieu de six. Essayons-le, à Ancelin :

{{step:ch07-agressif}}

{{step:ch07-agressif-ecoute}}

{{step:ch07-agressif-ping}}

{{step:ch07-agressif-lecture}}

`agg` à la place de `ident`, et tout est entassé dans les deux premiers messages : la valeur Diffie-Hellman, le nombre aléatoire… et, dans la réponse, une ligne nouvelle, **sans `[E]`** : `(hash: len=32)`.

::: error
Cette empreinte est calculée à partir de la clé pré-partagée, et elle vient de passer **en clair**. L'espion ne peut pas la « déchiffrer », mais il peut rentrer chez lui, essayer un milliard de clés, refaire le calcul pour chacune, et comparer. Sans jamais vous envoyer un paquet, donc sans que vous le sachiez.
:::

Si votre clé est `moulin2024`, elle ne tiendra pas la soirée. Si elle est longue et tirée au hasard, l'attaque est sans espoir ; mais qui parierait là-dessus ? Et ce n'est pas tout : il suffit à n'importe qui de **demander** une négociation agressive pour recevoir l'empreinte à domicile.

En mode principal, la même empreinte existe, mais elle voyage dans les messages 5 et 6, sous enveloppe. Les trois messages économisés coûtent décidément très cher.

Il ne suffit pas de ne pas s'en servir : encore faut-il ne pas **répondre** à ceux qui le demandent. Kermaric, jusqu'ici, a joué le jeu sans protester. Une ligne lui apprend à dire non :

{{step:ch07-agressif-interdit}}

Ancelin, lui, n'a pas changé d'avis, et réessaie en mode agressif :

{{step:ch07-agressif-refus-ecoute}}

{{step:ch07-agressif-refuse}}

{{step:ch07-agressif-refus-lecture}}

Ancelin parle, et parle seul. Kermaric n'a pas renvoyé de message `agg` : l'empreinte n'est pas sortie du moulin. Nous garderons cette ligne jusqu'à la fin du livre. Elle ne coûte rien, et elle ferme une porte que beaucoup de routeurs laissent entrouverte sans le savoir.

::: warning
Pas de mode agressif avec une clé pré-partagée, ni pour appeler, ni pour répondre. Si un partenaire vous l'impose, proposez-lui IKEv2, qui rend toute la question caduque.
:::

Revenons à la civilité, et vérifions :

{{step:ch07-principal}}

{{step:ch07-principal-ping}}

### Exercez-vous

Pendant que vous lisiez, Gaspard a voulu « renforcer un peu la sécurité » à Ancelin. Il a touché à plusieurs choses, il ne sait plus très bien lesquelles. Tapez ceci sans chercher à comprendre :

{{step:ch07-exo-coulisses}}

{{step:ch07-exo-raz}}

Et voilà le tunnel par terre :

{{step:ch07-exo-panne}}

### Exercice : l'autopsie

Travaillez comme avec un vrai client : une hypothèse à la fois, et une preuve pour chacune.

1. À Kermaric, quel est l'état de la phase 1 ? Que pouvez-vous en déduire, et que pouvez-vous **écarter** ?
2. Trouvez la première chose que Gaspard a changée, sans lui demander, et réparez-la.
3. Le tunnel ne remonte toujours pas. Refaites le diagnostic **depuis le début**. L'état a-t-il changé ?
4. Trouvez la seconde modification, réparez, prouvez.
5. Ces deux changements étaient-ils de mauvaises idées ?

#### Correction

**1.** L'état :

{{step:ch07-exo-etat}}

`MM_NO_STATE` : l'accord sur les algorithmes n'a pas eu lieu. On **écarte** donc la clé pré-partagée (il faudrait `MM_KEY_EXCH`), et toute la phase 2, que l'on n'a pas encore abordée : inutile d'aller relire les ACL.

**2.** Reste la politique de phase 1. On la relit à Ancelin, en regard de la feuille :

{{step:ch07-exo-relire}}

`DH group : ECP-256`. C'est le groupe 19, une courbe elliptique. À Kermaric, on attend le groupe 14.

{{step:ch07-exo-reparer}}

{{step:ch07-exo-repartir}}

**3.** On branche l'oreille avant d'essayer, cette fois :

{{step:ch07-exo-ecoute}}

{{step:ch07-exo-encore}}

Toujours rien. La tentation est grande d'annuler sa réparation, puisqu'elle « n'a rien changé ». Surtout pas ! Regardez l'état :

{{step:ch07-exo-etat-2}}

Il **a** changé. `QM_IDLE` : la phase 1 est montée, la première réparation était donc la bonne. Mais la seconde commande ne trouve aucun SPI : il n'y a pas de phase 2. La capture le confirme :

{{step:ch07-exo-lecture}}

Six messages d'identité au complet, une proposition de mode rapide, et un `inf[E]` pour toute réponse. C'est la quatrième ligne du tableau. Le refus est chiffré, cette fois : l'espion ne saura pas qu'il s'agit d'un refus, mais nous, si, à la place qu'il occupe.

::: warning
`QM_IDLE` ne veut **pas** dire « le tunnel marche ». Il veut dire « le bureau est ouvert ». Beaucoup de gens s'arrêtent à cette ligne, annoncent que « côté VPN tout est vert », et raccrochent. Après `show crypto isakmp sa`, il y a **toujours** `show crypto ipsec sa`.
:::

**4.** La phase 2, à Ancelin, c'est l'`ipsec proposal` :

{{step:ch07-exo-relire-2}}

`SHA2-HMAC-384`, là où la feuille dit SHA-256.

{{step:ch07-exo-reparer-2}}

{{step:ch07-exo-repartir-2}}

{{step:ch07-exo-verifier}}

**5.** Les deux idées étaient excellentes ! Le groupe 19 est plus rapide que le 14 et au moins aussi solide, et SHA-384 vaut bien SHA-256. C'est la **méthode** qui était mauvaise. Un tunnel a deux bouts ; on ne modifie pas l'un sans l'autre. On ne change pas deux choses à la fois. Et on ne fait rien de tout cela un matin de livraison.

::: summary
- IKEv1 en mode principal : **six** messages pour la phase 1, **trois** pour la phase 2.
- 1-2 : les algorithmes. 3-4 : Diffie-Hellman. 5-6 : les identités, chiffrées. 7-8-9 : le tunnel.
- `tcpdump -v` déplie les messages, `-X` montre les octets ; `[E]` marque ceux qui sont chiffrés.
- L'en-tête IKE fait 28 octets : deux cookies, un type d'échange, un numéro de message, une longueur. Les charges utiles s'accrochent derrière.
- `MM_NO_STATE` : pas d'accord sur la phase 1, ou personne au bout. `MM_KEY_EXCH` : **mauvaise clé**. `QM_IDLE` : phase 1 réussie, et rien de plus.
- Un refus et un silence donnent le même état ; seule la **capture** les distingue.
- `debug crypto isakmp`, puis `undebug all` ; `show logging | include State` donne l'essentiel.
- Le **mode agressif** expose une empreinte de la clé pré-partagée : on ne l'utilise pas.
:::
