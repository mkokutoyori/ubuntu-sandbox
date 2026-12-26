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

On remet la durée d'origine :

{{step:ch10-duree-retour}}

### L'autre compteur

Vous avez peut-être remarqué que Kermaric affiche toujours **deux** nombres : `(k/sec)`. Le second est le temps, et nous venons de le regarder fondre. Le premier est un volume, en kilo-octets. Une SA expire quand l'un **ou** l'autre arrive à zéro, comme une révision de voiture : un an ou quinze mille kilomètres, au premier des deux termes.

{{step:ch10-volume-vue}}

Voici les valeurs d'usine : 3 600 secondes, ou 4 608 000 kilo-octets. Quatre gigaoctets et demi, cela paraît confortable. Posons tout de même la division : un lien à 1 Gbit/s fait passer 125 millions d'octets par seconde, et les avale donc en… **38 secondes**. Une nuit de sauvegarde entre deux centres de données, et le tunnel change de clés deux fois par minute. Ce n'est pas une panne, mais c'est du travail pour rien, et un routeur modeste le sent passer.

Pourquoi compter les octets ? Parce que ce qui use une clé, ce n'est pas l'horloge, c'est l'usage. Plus on chiffre de blocs avec la même clé, plus on offre de matière à celui qui voudrait en tirer quelque chose. Avec les clés AES de 256 bits de nos tunnels, les volumes en jeu à Tréval n'inquiètent personne ; avec les petits blocs de 3DES, en revanche, la limite est basse, et c'est une raison de plus de l'avoir mis à la retraite au chapitre 9.

Le réglage se fait au même endroit que la durée. Descendons au minimum accepté, 2 560 kilo-octets, juste pour voir bouger l'aiguille :

{{step:ch10-volume}}

{{step:ch10-volume-ping}}

{{step:ch10-volume-sa}}

`2559` : deux petits paquets ont suffi à entamer le premier kilo-octet. Au rythme d'un `ping` de Clotilde, nous avons le temps. Au rythme d'une copie de fichiers, cette SA vivrait quelques dixièmes de seconde : on n'emploie donc jamais ce réglage en production. On le défait tout de suite :

{{step:ch10-volume-retour}}

::: info
Un tunnel qui renouvelle ses clés « trop souvent, mais seulement la nuit » n'a pas un problème de durée : c'est le compteur de **volume** qui déborde pendant les sauvegardes. Regardez le premier nombre, pas le second.
:::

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

### Demander, mais seulement quand on s'inquiète

Il existe deux tempéraments. Le **périodique**, que nous venons de voir, demande toutes les dix secondes quoi qu'il arrive : il découvre vite les décès, au prix d'un peu de bavardage. L'autre travaille **à la demande** (*on-demand*) : il ne s'inquiète que lorsqu'il a parlé et que personne n'a répondu. Tant que des paquets arrivent, le correspondant est vivant, à quoi bon le lui demander ? Et tant qu'on n'a rien à dire, peu importe qu'il soit mort.

C'est le réglage d'origine du FortiGate :

{{step:ch10-demande-reglage}}

Personne n'a tapé ces trois lignes, et `show` tout court ne les montre pas : un FortiGate n'affiche que ce qui **diffère** de ses valeurs par défaut. `show full-configuration` montre tout. Retenez-la, elle resservira au chapitre 12.

Passons à l'expérience. Le tunnel entre Tréval et Kermaric est debout, `ECOUTE` écoute, et c'est maintenant Kermaric qui perd le courant.

{{step:ch10-demande-avant}}

{{step:ch10-demande-ecoute}}

{{step:ch10-demande-panne}}

Une minute s'écoule. Qu'a dit le FortiGate ?

{{step:ch10-demande-silence}}

Rien. Pas un message. Et que croit-il ?

{{step:ch10-demande-croyance}}

`1/1`. Le tunnel est annoncé en pleine santé, alors que le routeur d'en face est froid depuis une minute.

::: warning
Avec DPD à la demande, **`1/1` ne prouve pas que l'autre est vivant**. Cela prouve que personne n'a encore eu de raison d'en douter. Un tableau de bord tout vert à sept heures du matin ne dit rien des tunnels qui n'ont pas servi de la nuit. La seule preuve de vie, c'est un paquet qui revient.
:::

Donnons-lui donc une raison de douter :

{{step:ch10-demande-ping}}

{{step:ch10-demande-lecture}}

Trois `inf2[I]`, à quinze secondes d'écart, et aucun `[R]`. C'est exactement `retryinterval 15` et `retrycount 3`. Attention, le « 3 » est cette fois un **nombre d'essais**, alors que le « 3 » de Cisco était un délai. Deux marques, le même chiffre, deux sens : on ne recopie jamais un réglage de DPD d'une marque à l'autre sans relire la documentation.

{{step:ch10-demande-verdict}}

`1/0` : un sélecteur configuré, aucun debout. Le FortiGate a compris. Il ne reste qu'à voir ce qu'il en a gardé par écrit.

::: info
En IKEv2, DPD n'est pas une option ajoutée après coup : c'est un simple message `INFORMATIONAL` vide, que tout le monde doit savoir honorer. Voilà pourquoi rien n'a été négocié à ce sujet, et pourquoi la capture montre des `inf2`, comme au chapitre 8. En IKEv1, il a fallu un ajout au protocole, que les deux côtés annoncent dans un `VID` au premier échange.
:::

### Le journal du FortiGate

Un FortiGate note tout dans son journal d'événements : à ce stade du livre, le nôtre contient plus de cent lignes, la plupart sans rapport. Tout l'art est de filtrer. Trois filtres suffisent, chacun plus étroit que le précédent : la catégorie, la famille VPN, et l'action `dpd`.

{{step:ch10-journal-fgt}}

Une seule ligne, mais une ligne de près de cinq cents signes. Ne la lisez pas de gauche à droite, piochez :

- `level="error"` : c'est lui qui juge que c'est grave, et il a raison ;
- `remip` et `vpntunnel` disent **qui** ;
- `cookies` donne les deux SPI d'IKE, ceux qui ouvrent tous les messages de la conversation : de quoi rapprocher cette ligne d'une capture ;
- `status="dpd_failure"` dit **pourquoi**. Un tunnel fermé poliment n'écrit jamais cette ligne-là.

Et `time` ? Comparez avec la capture : même minute, même seconde que la troisième question, mais une heure d'écart. Le FortiGate écrit l'heure locale de Tréval, `ECOUTE` et les routeurs l'heure universelle. C'est banal, et c'est ainsi que l'on cherche pendant une demi-heure un événement au mauvais endroit. Le champ `eventtime`, lui, ne connaît pas les fuseaux.

La mort du tunnel laisse une seconde trace, plus comptable :

{{step:ch10-journal-bilan}}

`tunnel-down` s'écrit à **chaque** fermeture, polie ou non : dix depuis le chapitre 8, et nous avons demandé à partir de la dixième, avec `start-line`. Vers la fin de la ligne se trouve un relevé de fin de contrat : `duration`, la durée de vie en secondes ; `sentbyte` et `rcvdbyte`, les octets partis et revenus. Regardez-les bien : **240 partis, 60 revenus**. Un `ping` de 60 octets a fait l'aller-retour, trois autres sont partis sans réponse. Toute l'histoire de la panne tient dans cette soustraction.

::: remember
Un tunnel mort se lit dans l'ordre : `tunnel-down` pour l'**heure**, la présence ou l'absence de `dpd_failure` pour la **cause**, `sentbyte` et `rcvdbyte` pour savoir s'il était sourd avant de mourir.
:::

Kermaric retrouve le courant :

{{step:ch10-demande-retour}}

{{step:ch10-demande-guerison}}

Aucune SA au réveil, puis un `ping`, et tout repart. Notez que Tréval n'a pas eu besoin qu'on lui efface la mémoire : DPD l'avait déjà fait.

### Partir proprement

Reste la mort élégante. Quand on ferme un tunnel volontairement, on **prévient** : c'est le message `DELETE`. Avant de l'observer, demandons à Kermaric de tenir lui aussi un registre. Par défaut, un routeur Cisco n'écrit **rien** quand un tunnel monte ou tombe ; une ligne suffit à changer cela :

{{step:ch10-session-journal}}

Puis, entre Tréval et Kermaric :

{{step:ch10-adieu-ecoute}}

{{step:ch10-adieu-ping}}

{{step:ch10-adieu}}

{{step:ch10-adieu-lecture}}

Après la naissance en quatre messages, Kermaric envoie ses adieux (`inf2`), Tréval en accuse réception, et l'oubli est réciproque :

{{step:ch10-adieu-fgt}}

`selectors(total,up): 1/0`. Pas de trou noir cette fois : chacun sait que c'est fini. Et le prochain qui aura quelque chose à dire relancera la machine.

{{step:ch10-adieu-reprise}}

Que dit le registre de Kermaric ?

{{step:ch10-session-lecture}}

Une ligne par changement d'état, avec l'heure et le correspondant : `UP`, `DOWN`, et `UP` de nouveau. C'est peu, mais c'est tout ce qu'il faut pour répondre à la question que l'on vous posera, « depuis quand ? ». Envoyées à un serveur de journaux, ces lignes font une surveillance de tunnel très honnête.

Pourquoi ce n'est pas le réglage d'origine ? Parce qu'un concentrateur de trois cents télétravailleurs écrirait des milliers de lignes par jour. Pour une poignée de sites, la question ne se pose guère. Pour l'instant, on remet le routeur comme on l'a trouvé :

{{step:ch10-session-retour}}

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

*Sans terminal.* Cinq tunnels, cinq bulletins de santé. Posez un diagnostic, et dites ce que vous feriez.

1. `encaps: 4 812`, `decaps: 4 790`, SPI différent toutes les heures.
2. `encaps: 96`, `decaps: 0`, état `QM_IDLE`, DPD non configuré. Le site d'en face a eu une coupure de courant il y a dix minutes.
3. Le tunnel tombe toutes les huit heures, et repart au bout d'une minute.
4. Le FortiGate écrit `tunnel-down` à 18 h 04, avec `sentbyte=84000 rcvdbyte=79200`, et **aucune** ligne `dpd_failure`.
5. Dans le tableau de bord, un tunnel est à `1/1` depuis trois jours. Le site d'en face vient d'appeler : il n'a plus de courant depuis hier.

#### Correction

1. En pleine forme. Les compteurs ne sont jamais strictement égaux, et le SPI change parce que les clés sont renouvelées. Rien à faire.
2. Un trou noir. `clear crypto session` pour maintenant ; DPD **des deux côtés** pour toujours.
3. Huit heures, c'est la durée de vie de la **phase 1**. Son renouvellement échoue, puis un nouveau départ réussit. On compare les deux côtés : durées, algorithmes, et surtout si chacun est capable d'**initier** (souvenez-vous des demi-pannes : celui qui renouvelle n'est pas forcément celui qui avait appelé). Le journal de l'instant du renouvellement donnera le coupable.
4. Une fermeture polie. Les deux sens fonctionnaient, et personne n'est mort : quelqu'un a envoyé un `DELETE`. À 18 h 04, on cherche une intervention humaine, ou une configuration modifiée, plutôt qu'une panne de réseau.
5. Rien d'anormal, hélas : DPD à la demande, et aucun trafic depuis hier. Un `ping` à travers le tunnel, et trois quarts de minute plus tard le tableau dira la vérité.

::: summary
- Une SA a une durée de vie ; au **renouvellement**, nouvelles clés, nouveaux SPI, séquence à 1. La durée la plus courte l'emporte.
- Elle expire au **temps** ou au **volume**, au premier des deux : le compteur `(k/sec)` montre les deux.
- La **fenêtre anti-rejeu** jette les paquets déjà vus ou trop vieux.
- Les SA vivent en mémoire : un redémarrage crée un **trou noir** si l'autre côté n'est pas prévenu.
- **DPD** pose la question « tu es là ? » et supprime les associations mortes. **Périodique**, il veille toujours ; **à la demande**, il attend qu'un paquet reste sans réponse, et `1/1` n'est alors pas une preuve de vie.
- FortiGate : `execute log filter`, puis `execute log display` ; `dpd_failure` pour la cause, `tunnel-down` pour le bilan. Cisco : `crypto logging session`.
- `DELETE` est l'au revoir d'un tunnel fermé volontairement.
- `clear crypto session`, `reset ike sa`, `diagnose vpn ike gateway clear` : effacer les associations, pas la configuration.
:::
