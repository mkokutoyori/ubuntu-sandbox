## La vie d'un tunnel

Un tunnel naît, vieillit, change de clés, tombe malade, et meurt. Parfois il meurt sans prévenir, et son correspondant continue de lui parler comme si de rien n'était. C'est un peu triste, et c'est la cause d'une bonne partie des appels au support.

Ce chapitre se joue avec une montre. Dans le laboratoire, vous pouvez accélérer le temps ; nous n'allons pas nous en priver.

### Le renouvellement des clés

Une SA a une **durée de vie**. Passé ce délai, on ne la prolonge pas : on en fabrique une nouvelle, avec des clés neuves. C'est le **renouvellement** (*rekey*). Une heure, c'est long pour un livre ; descendons à dix minutes entre Kermaric et Ancelin :

{{step:ch10-duree-cisco}}

Nous n'avons rien touché à Ancelin. Chaque côté annonce sa durée, et la plus **courte** l'emporte.

{{step:ch10-ecoute}}

{{step:ch10-ping-1}}

Une seconde après la naissance :

{{step:ch10-jeune}}

599 secondes devant elle. Notez le SPI, et avancez la montre de près de dix minutes :

{{step:ch10-vieux}}

Le même SPI, et **neuf secondes** à vivre. Encore vingt secondes :

{{step:ch10-neuf}}

Un autre SPI, des compteurs remis à zéro, et de nouveau près de dix minutes devant soi. Personne n'a rien tapé, personne n'a rien remarqué. Un `ping` pour la forme :

{{step:ch10-ping-2}}

Et le film, vu d'`ECOUTE` :

{{step:ch10-lecture}}

Au milieu, à l'instant exact des dix minutes, trois messages `oakley-quick` : une nouvelle phase 2. Mais pas de phase 1 ! Le bureau, lui, était encore ouvert (huit heures, souvenez-vous) : on y a juste signé un nouveau contrat. Avant, un SPI ; après, un autre, et la séquence repart à `0x1`.

::: info
Sur un vrai routeur, le renouvellement commence **un peu avant** la fin, pour que la nouvelle SA soit prête quand l'ancienne expire. Pendant quelques secondes, vous verrez donc quatre SA au lieu de deux. Ce n'est pas une fuite, c'est un passage de relais.
:::

### Le numéro de séquence, ou l'art de ne pas se répéter

Ce `seq=0x1` qui repart a une raison d'être. Un espion qui ne sait pas lire un paquet peut toujours le **rejouer** : l'enregistrer à dix heures et le renvoyer à midi. Si ce paquet disait « livrez quarante tonnes », la boulangerie va manquer de place.

Le récepteur tient donc une **fenêtre anti-rejeu** (*anti-replay window*), de 64 paquets par défaut :

- un numéro déjà vu : jeté ;
- un numéro trop vieux, derrière la fenêtre : jeté ;
- un numéro nouveau : accepté, et la fenêtre avance.

Le numéro étant couvert par le sceau, l'espion ne peut pas le modifier. Et comme il tient sur 32 bits, il s'épuise au bout de quatre milliards de paquets : une raison de plus de renouveler les clés avant.

::: warning
Sur un lien rapide où la qualité de service réordonne les paquets, des paquets **légitimes** peuvent arriver derrière la fenêtre. On voit alors monter `replay failure` sans qu'il y ait le moindre pirate. Le remède est d'élargir la fenêtre, pas de la désactiver.
:::

On remet la durée d'origine, et on passe aux choses sérieuses.

{{step:ch10-duree-retour}}

### L'amnésie

Ancelin, 14 h 12. Un aspirateur, une rallonge, une prise. Le routeur s'éteint et se rallume. Éteignez `R-ANCELIN` avec le bouton de l'équipement, puis rallumez-le. Juste avant, le tunnel marchait :

{{step:ch10-amnesie-avant}}

Pendant la coupure, l'équipement ne répond plus à rien :

{{step:ch10-amnesie-coupure}}

Et une fois le courant revenu :

{{step:ch10-amnesie-retour}}

Zéro association. C'est normal : une SA ne vit qu'en **mémoire**, jamais sur le disque. Ancelin a tout oublié. Et Kermaric ?

{{step:ch10-amnesie-ping}}

{{step:ch10-amnesie-vue}}

Kermaric n'est au courant de rien. Pour lui, `QM_IDLE`, tout va bien. Il chiffre consciencieusement, avec une clé que **plus personne ne possède**. Ancelin reçoit des paquets portant un SPI inconnu, et les jette. `encaps` monte, `decaps` ne bouge plus.

::: remember
Cela s'appelle un **trou noir** : un côté croit au tunnel, l'autre l'a oublié. Cela peut durer jusqu'au prochain renouvellement, soit **une heure**. Le symptôme typique au téléphone : « Ça ne marche plus, mais si on attend, ça revient. »
:::

Le remède manuel est de faire oublier l'autre côté aussi :

{{step:ch10-amnesie-clear}}

{{step:ch10-amnesie-apres}}

### DPD : « Tu es toujours là ? »

On ne va pas demander à quelqu'un de taper `clear crypto session` à chaque coup d'aspirateur. La réponse s'appelle **DPD** (*Dead Peer Detection*, « détection de correspondant mort »). Le principe est celui d'un couple dans une grande maison : de temps en temps, l'un crie « Tu es là ? ». Si, après plusieurs essais, rien ne vient, c'est qu'il n'y a plus personne, et l'on en tire les conséquences.

{{step:ch10-dpd-cisco}}

{{step:ch10-dpd-huawei}}

`keepalive 10 3 periodic` : une question toutes les dix secondes, des relances plus rapprochées (trois secondes) en l'absence de réponse. Mettons la maison sur écoute, montons le tunnel, et débranchons Ancelin, pour de bon cette fois :

{{step:ch10-dpd-ecoute}}

{{step:ch10-dpd-ping}}

{{step:ch10-dpd-panne}}

Une minute passe.

{{step:ch10-dpd-constat}}

`declared dead`. L'acte de décès est dans le journal, et l'association a été **supprimée**. Rallumons Ancelin :

{{step:ch10-dpd-retour}}

{{step:ch10-dpd-guerison}}

Guéri, tout seul, sans que personne ne touche à un clavier. Voici le film complet :

{{step:ch10-dpd-lecture}}

Les messages `inf` (*informational*) sont les « Tu es là ? ». Le premier resté sans réponse, un `I` que ne suit aucun `R`, part après dix secondes de silence. Le routeur s'inquiète, et change de rythme : cinq relances, une toutes les **trois** secondes. Il attend encore trois secondes, au cas où, puis signe l'acte de décès. Faites le compte : 10 + 3 + 5 × 3, soit 28 secondes entre la panne et le constat. Le « 3 » de `keepalive 10 3` est donc un **délai**, et non un nombre d'essais ; beaucoup de gens s'y trompent, et le nombre d'essais, cinq, ne se règle pas. Plus tard, au premier trafic, une phase 1 toute neuve, une phase 2, et la routine reprend.

::: info
Il existe deux façons de faire. **Périodique** : on demande régulièrement, quoi qu'il arrive ; on découvre vite les décès, au prix d'un peu de bavardage. **À la demande** (*on-demand*) : on ne demande que si l'on a envoyé des données sans rien recevoir en retour ; c'est le réglage d'origine du FortiGate, plus économe quand on a trois cents tunnels.
:::

En IKEv2, DPD n'est pas une option ajoutée après coup : c'est un simple message `INFORMATIONAL` vide, que tout le monde doit savoir honorer. Vous l'avez aperçu au chapitre 8 sous le nom d'`inf2`.

### Partir proprement

Reste la mort élégante. Quand on ferme un tunnel volontairement, on **prévient** : c'est le message `DELETE`. Entre Tréval et Kermaric :

{{step:ch10-adieu-ecoute}}

{{step:ch10-adieu-ping}}

{{step:ch10-adieu}}

{{step:ch10-adieu-lecture}}

Après la naissance en quatre messages, Kermaric envoie ses adieux (`inf2`), Tréval en accuse réception, et l'oubli est réciproque :

{{step:ch10-adieu-fgt}}

`selectors(total,up): 1/0`. Pas de trou noir cette fois : chacun sait que c'est fini. Et le prochain qui aura quelque chose à dire relancera la machine.

{{step:ch10-adieu-reprise}}

### Les trois gommes

| Équipement | Tout effacer | Détail |
|---|---|---|
| Cisco | `clear crypto session` | phases 1 et 2 ; `clear crypto isakmp`, `clear crypto ikev2 sa`, `clear crypto sa` pour une seule famille |
| Huawei | `reset ike sa` | `reset ipsec sa` pour la seule phase 2 |
| FortiGate | `diagnose vpn ike gateway clear name …` | sans `name`, **tous** les tunnels y passent |

::: warning
Ces commandes effacent des **associations**, pas de la configuration : le tunnel repart au prochain paquet. Mais il est coupé entre-temps, et sans argument, elles coupent *tout le monde*. À Tréval, un lundi matin, choisissez bien votre nom.
:::

### Exercice : lire un tunnel malade

*Sans terminal.* Trois tunnels, trois bulletins de santé. Posez un diagnostic, et dites ce que vous feriez.

1. `encaps: 4 812`, `decaps: 4 790`, SPI différent toutes les heures.
2. `encaps: 96`, `decaps: 0`, état `QM_IDLE`, DPD non configuré. Le site d'en face a eu une coupure de courant il y a dix minutes.
3. Le tunnel tombe toutes les huit heures, et repart au bout d'une minute.

#### Correction

1. En pleine forme. Les compteurs ne sont jamais strictement égaux, et le SPI change parce que les clés sont renouvelées. Rien à faire.
2. Un trou noir. `clear crypto session` pour maintenant ; DPD **des deux côtés** pour toujours.
3. Huit heures, c'est la durée de vie de la **phase 1**. Son renouvellement échoue, puis un nouveau départ réussit. On compare les deux côtés : durées, algorithmes, et surtout si chacun est capable d'**initier** (souvenez-vous des demi-pannes : celui qui renouvelle n'est pas forcément celui qui avait appelé). Le journal de l'instant du renouvellement donnera le coupable.

::: summary
- Une SA a une durée de vie ; au **renouvellement**, nouvelles clés, nouveaux SPI, séquence à 1. La durée la plus courte l'emporte.
- La **fenêtre anti-rejeu** jette les paquets déjà vus ou trop vieux.
- Les SA vivent en mémoire : un redémarrage crée un **trou noir** si l'autre côté n'est pas prévenu.
- **DPD** pose la question « tu es là ? » et supprime les associations mortes.
- `DELETE` est l'au revoir d'un tunnel fermé volontairement.
- `clear crypto session`, `reset ike sa`, `diagnose vpn ike gateway clear` : effacer les associations, pas la configuration.
:::
