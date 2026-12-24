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

### Ce que pense le routeur

L'autre oreille, maintenant. On éteint le débogage et on relit le journal, en ne gardant que les changements d'**état** :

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

Le journal contient aussi l'examen de la proposition, critère par critère :

{{step:ch07-journal-propositions}}

`atts are acceptable` : les attributs me conviennent. Et, quatre messages plus loin, `SA has been authenticated`.

### Casser pour apprendre : la mauvaise clé

La théorie est belle, mais rien ne vaut une panne que l'on a soi-même provoquée. Une lettre de trop dans la clé, `Brise` au lieu de `Bise` :

{{step:ch07-mauvaise-cle}}

{{step:ch07-mauvaise-cle-ping}}

{{step:ch07-mauvaise-cle-etat}}

`MM_KEY_EXCH`. Lisez le tableau : les algorithmes sont bons, Diffie-Hellman est passé, mais personne n'a reconnu personne. C'est **la signature de la mauvaise clé pré-partagée**. Vous la reverrez.

### Casser pour apprendre : le mauvais algorithme

On remet la bonne clé, et on change le hachage d'un seul côté :

{{step:ch07-mauvais-hachage}}

{{step:ch07-mauvais-hachage-ping}}

{{step:ch07-mauvais-hachage-etat}}

`MM_NO_STATE` : la conversation est morte à la première phrase. Soit personne n'a répondu, soit la réponse était « rien de tout cela ne me convient ».

::: question
Comment distinguer les deux ? Un correspondant éteint, et un correspondant qui refuse ?
:::

En sortant l'oreille, justement. Un correspondant éteint ne renvoie aucun paquet ; un correspondant qui refuse en renvoie un. Et avant même la capture, un simple `ping` de son adresse publique vous met sur la voie.

On répare :

{{step:ch07-reparer}}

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

Pendant que vous lisiez, Gaspard a voulu « renforcer un peu la sécurité » à Ancelin. Tapez ceci sans chercher à comprendre :

{{step:ch07-exo-coulisses}}

{{step:ch07-exo-raz}}

Et voilà le tunnel par terre :

{{step:ch07-exo-panne}}

### Exercice : l'autopsie

1. À Kermaric, quel est l'état de la phase 1 ? Que pouvez-vous en déduire, et que pouvez-vous **écarter** ?
2. Trouvez ce que Gaspard a changé, sans lui demander.
3. Réparez, et prouvez-le.
4. La modification de Gaspard était-elle une mauvaise idée ?

#### Correction

**1.** L'état :

{{step:ch07-exo-etat}}

`MM_NO_STATE` : l'accord sur les algorithmes n'a pas eu lieu. On **écarte** donc la clé pré-partagée (il faudrait `MM_KEY_EXCH`), et toute la phase 2, que l'on n'a pas encore abordée : inutile d'aller relire les ACL.

**2.** Reste la politique de phase 1. On la relit à Ancelin, en regard de la feuille :

{{step:ch07-exo-relire}}

`DH group : ECP-256`. C'est le groupe 19, une courbe elliptique. À Kermaric, on attend le groupe 14.

**3.** La réparation, puis la preuve :

{{step:ch07-exo-reparer}}

{{step:ch07-exo-repartir}}

{{step:ch07-exo-verifier}}

**4.** L'idée était excellente : le groupe 19 est plus rapide que le 14, et au moins aussi solide. C'est la **méthode** qui était mauvaise. Un tunnel a deux bouts ; on ne modifie pas l'un sans l'autre, et on ne le fait pas un matin de livraison.

::: summary
- IKEv1 en mode principal : **six** messages pour la phase 1, **trois** pour la phase 2.
- 1-2 : les algorithmes. 3-4 : Diffie-Hellman. 5-6 : les identités, chiffrées. 7-8-9 : le tunnel.
- `tcpdump -v` déplie les messages ; `[E]` marque ceux qui sont chiffrés.
- `MM_NO_STATE` : pas d'accord sur la phase 1, ou personne au bout. `MM_KEY_EXCH` : **mauvaise clé**. `QM_IDLE` : phase 1 réussie.
- `debug crypto isakmp`, puis `undebug all` ; `show logging | include State` donne l'essentiel.
- Le **mode agressif** expose une empreinte de la clé pré-partagée : on ne l'utilise pas.
:::
