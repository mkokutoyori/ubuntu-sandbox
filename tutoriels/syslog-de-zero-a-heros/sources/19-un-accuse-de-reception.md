## Demander un accusé de réception

Le facteur glisse une lettre dans la boîte de la Brûlerie. Pour lui, le travail est terminé : la lettre est **remise**. Mais est-elle **lue** ? Si la boîte prend feu avant que quelqu'un ne l'ouvre, le facteur ne le saura jamais, et l'expéditeur non plus.

TCP est ce facteur. Au chapitre 9, nous l'avons choisi parce qu'il est sérieux ; au chapitre 12, nous avons découvert qu'il ne promet pas tout. Voyons jusqu'où va exactement sa promesse.

### La boîte qui brûle

Il nous faut un rsyslog trop occupé pour ouvrir son courrier. Un disque très lent ferait l'affaire. Nous allons tricher et le **figer**, avec un signal que tout processus Linux comprend, `STOP` :

{{step:ch19-fige}}

Le `T` de la colonne `STAT` signifie « arrêté ». Le programme est toujours là, ses connexions aussi, mais il ne fait plus rien. Pendant ce temps, la boutique travaille :

{{step:ch19-colis}}

Aucune erreur, et `Send-Q` vaut `0` : rien n'attend d'être envoyé. Pour `SRV-WEB`, l'affaire est réglée. Pourtant, chez `SRV-LOGS` :

{{step:ch19-boite}}

Voici la boîte aux lettres. `Recv-Q` contient **{{var:WAITING}}** octets, nos trois messages, et le journal n'en contient aucun.

::: question
Alors qui a répondu à `SRV-WEB` que tout était bien arrivé ?
:::

Le **système**, pas rsyslog. C'est Linux qui tient les connexions TCP : il reçoit les octets, les range dans une zone de mémoire, et en accuse réception aussitôt. Libre au programme de venir les chercher quand il voudra. D'habitude, cela prend un millième de seconde, et personne ne remarque cette étape.

Mettons maintenant le feu à la boîte. Le signal `KILL` termine un programme sur-le-champ, sans lui laisser le temps de ranger ses affaires :

{{step:ch19-tue}}

`systemd` a vu mourir son service et l'a relancé tout seul. Où sont nos trois colis ?

{{step:ch19-tue-vu}}

Le service est `active`, et le compte est à **zéro**. Les trois messages sont perdus. Ils ne sont pas dans la file d'attente de `SRV-WEB` non plus : pourquoi les aurait-il gardés, puisqu'on lui avait dit qu'ils étaient arrivés ?

::: remember
L'accusé de réception de TCP vient du **système** d'en face. Il ne dit rien du **programme**.
:::

### Le recommandé

À la poste, il existe une solution : la lettre recommandée. L'expéditeur garde une copie, et ne la jette que le jour où il reçoit l'avis signé **par le destinataire**.

L'auteur de rsyslog a inventé la même chose pour les journaux. Son protocole s'appelle **RELP** (*Reliable Event Logging Protocol*). Il circule à l'intérieur d'une connexion TCP ordinaire, et ajoute deux règles :

1. chaque message porte un **numéro** ;
2. l'expéditeur garde le message tant que le rsyslog d'en face n'a pas répondu « numéro tant, bien reçu ».

RELP n'est pas livré avec rsyslog sur Ubuntu. Il se trouve dans un paquet à part, qu'il faut installer des **deux** côtés :

{{step:ch19-paquet}}

{{step:ch19-paquet-web}}

Côté collecteur, vous connaissez la recette : un module d'entrée, une porte.

{{step:ch19-serveur}}

`imrelp` est le cousin de `imtcp`. RELP n'a pas de porte officielle ; `2514` est celle que l'on rencontre dans la plupart des exemples, parce qu'elle rappelle 514. Et rien à changer au rangement : nos tiroirs du chapitre 13 trient les messages selon leur origine, pas selon la porte qu'ils ont prise.

Côté boutique, il suffit de remplacer `omfwd` par `omrelp` :

{{step:ch19-client}}

La file d'attente du chapitre 9 est toujours là, mot pour mot. Elle garde les messages quand le collecteur est **absent** ; RELP, lui, s'occupe de ceux qui sont **en chemin**. Les deux se complètent. Une seule ligne a disparu, `protocol="tcp"` : RELP passe toujours par TCP.

### Écouter la conversation

Vérifions que l'accusé de réception existe bien. Nous connaissons `tcpdump` depuis le chapitre 8 :

{{step:ch19-ecoute}}

{{step:ch19-bonjour}}

{{step:ch19-ecoute-vue}}

Tout le protocole tient dans ces deux lignes :

- `{{var:TXNR}}` est le numéro du message ; `syslog` dit ce qu'il contient, `{{var:TXLEN}}` compte ses caractères, et la suite est le message lui-même ;
- `{{var:TXNR}} rsp 6 200 OK` est la réponse (*response*), avec le **même numéro**. L'expéditeur peut enfin jeter sa copie.

::: info
Le collecteur ne renvoie pas forcément chaque accusé avant que le message suivant ne parte. `SRV-WEB` peut avoir jusqu'à 128 messages en attente de réponse : c'est la **fenêtre** de RELP. Sans elle, il faudrait un aller-retour par message, et tout irait très lentement.
:::

### La boîte brûle encore

Rejouons l'accident à l'identique. On fige :

{{step:ch19-refige}}

Deux colis partent :

{{step:ch19-colis-relp}}

On constate qu'ils sont dans la boîte, puis on y met le feu :

{{step:ch19-retue}}

{{step:ch19-retue-vu}}

Zéro, comme la première fois. Mais cette fois, `SRV-WEB` n'a jamais reçu ses deux `200 OK`. Il a donc toujours ses copies. Il s'apercevra de l'accident en envoyant le message suivant :

{{step:ch19-colis-6}}

{{step:ch19-retrouves}}

Quatre, cinq, six. Rien ne manque, et l'heure écrite sur chaque ligne est bien celle de l'expédition. Le journal de `SRV-WEB` raconte la scène :

{{step:ch19-raconte}}

La connexion est rompue (*connection broken*), l'action est suspendue ; une seconde plus tard elle reprend, et tout ce qui n'avait pas été confirmé repart.

::: question
Et si le feu prend juste **après** que rsyslog a rangé le message, mais **avant** qu'il n'ait envoyé son `200 OK` ?
:::

Alors `SRV-WEB`, qui n'a rien reçu, renverra le message, et il sera écrit **deux fois**. C'est inévitable : l'expéditeur ne peut pas distinguer « jamais arrivé » de « arrivé, mais la réponse s'est perdue ». Dans le doute, RELP préfère répéter. On dit qu'il livre chaque message **au moins une fois**.

::: warning
Quand vous compterez des événements après une panne, pensez aux doublons. Deux lignes identiques à la même microseconde ne sont pas deux clients : c'est le même message, livré deux fois.
:::

### Ce que RELP ne promet pas

`200 OK` signifie : « moi, rsyslog, je l'ai pris en charge ». Le message est alors dans la file de travail du collecteur, et cette file est **en mémoire**. Dans la fraction de seconde qui sépare la réponse de l'écriture sur le disque, une coupure de courant peut encore l'emporter.

| Où est le message ? | UDP | TCP | RELP |
| --- | --- | --- | --- |
| perdu sur le réseau | perdu | renvoyé | renvoyé |
| dans la boîte aux lettres du système | perdu | **perdu** | renvoyé |
| dans la file de rsyslog, en mémoire | perdu | perdu | **perdu** |
| sur le disque | sauvé | sauvé | sauvé |

Ne cherchez pas le zéro absolu : chaque étape réduit le risque, aucune ne le supprime. Pour des journaux, RELP et une file d'attente sur le disque suffisent à dormir tranquille.

::: question
Et les équipements Cisco ? Et Windows ?
:::

Ils ne parlent pas RELP. Les premiers continueront en UDP, et nos scripts Windows en TCP. Ce n'est pas un drame : on choisit le transport selon la valeur du message et selon ce que la machine sait faire.

`PC-ADMIN`, lui, est sous Linux. Il a droit au même traitement :

{{step:ch19-admin}}

{{step:ch19-admin-essai}}

{{step:ch19-bilan}}

Deux abonnés au recommandé : `{{var:WEBADDR}}`, la boutique, et `{{var:ADMINADDR}}`, le poste d'administration.

::: summary
- TCP garantit que le message a atteint le **système** d'en face, pas le programme.
- `Recv-Q`, dans `ss -tn`, montre ce qui est arrivé et que personne n'a encore lu.
- **RELP** numérote les messages et attend la réponse de rsyslog lui-même : `200 OK`.
- Il faut le paquet `rsyslog-relp` des deux côtés, `imrelp` chez celui qui reçoit et `omrelp` chez celui qui envoie.
- RELP livre **au moins une fois** : jamais de trou, parfois un doublon.
- La file d'attente et RELP se complètent : l'une pour l'absence du collecteur, l'autre pour le trajet.
:::

Nos messages arrivent, et nous en avons la preuve. Mais relisez ce que `tcpdump` nous a montré tout à l'heure : « Le facteur est passe », en toutes lettres. Nous avons lu ce message sans mot de passe, sans autorisation, sans que personne ne s'en aperçoive. Nous étions administrateurs, et chez nous. Et si ce n'était pas le cas ? Il est temps de mettre nos lettres sous enveloppe.
