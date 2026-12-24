## Mettre les journaux sous enveloppe

Une carte postale arrive toujours à destination, ou presque. Seulement, le facteur peut la lire, le voisin aussi, et rien n'empêche un plaisantin d'en envoyer une signée de votre nom.

Depuis le début de ce livre, nos journaux voyagent sur des cartes postales. RELP y a ajouté un accusé de réception ; il n'y a pas ajouté d'enveloppe.

### Ce qu'un curieux peut lire

« Et alors ? Ce ne sont que des journaux. » C'est ce que l'on se dit, jusqu'au jour où l'on regarde ce qu'il y a dedans. Écoutons la ligne depuis `SRV-LOGS` :

{{step:ch20-ecoute}}

Sur `PC-ADMIN`, quelqu'un se connecte à la boutique. Il est pressé, il pense déjà à la suite, et il tape son **mot de passe** à la place de son nom :

{{step:ch20-etourderie}}

Cela vous est déjà arrivé ? À moi aussi. Or, que fait sshd d'un nom qu'il ne connaît pas ? Il l'écrit dans son journal. Et que fait `SRV-WEB` de son journal ?

{{step:ch20-en-clair}}

Voilà le mot de passe de Margot, en toutes lettres, sur le réseau. Il a suffi d'une étourderie, et il suffit d'un curieux au bon endroit pour en profiter.

::: warning
Un journal contient presque toujours plus que ce que l'on croit : des noms, des adresses, des chemins, parfois un secret tapé dans la mauvaise case. On le protège comme on protégerait les données elles-mêmes.
:::

### Une enveloppe et une carte d'identité

Vous utilisez la solution tous les jours : c'est le petit cadenas de votre navigateur. Il s'appelle **TLS** (*Transport Layer Security*), et il rend deux services distincts :

1. il **chiffre** la conversation : c'est l'enveloppe ;
2. il permet à chacun de **prouver qui il est** : c'est la carte d'identité.

::: question
Pourquoi la carte d'identité ? L'enveloppe ne suffit pas ?
:::

Une enveloppe parfaitement fermée, remise à la mauvaise personne, ne protège rien. Il faut savoir à qui on parle **avant** de parler.

La carte d'identité d'une machine s'appelle un **certificat**. Comme une vraie carte, elle porte un nom et une date de fin, et elle ne vaut que parce qu'une **autorité** reconnue l'a signée. Elle va toujours de pair avec une **clé privée**, un secret que la machine garde pour elle :

| Dans la vie | Pour une machine | Fichier | Peut-on le montrer ? |
| --- | --- | --- | --- |
| la préfecture | l'autorité | `autorite.crt` | oui, à tout le monde |
| le tampon de la préfecture | la clé de l'autorité | `autorite.key` | **jamais** |
| le formulaire de demande | la demande de signature | `srv-logs.csr` | oui |
| la carte d'identité | le certificat | `srv-logs.crt` | oui |
| le visage de son titulaire | la clé privée | `srv-logs.key` | **jamais** |

Montrer un certificat ne prouve rien, puisque tout le monde peut en avoir une copie. Au début de la conversation, TLS demande donc à la machine de faire un petit calcul que seule la clé privée permet. Photocopier la carte ne donne pas le visage.

### Ouvrir la préfecture

Il nous faut une autorité. Pour un site public, on s'adresse à une société dont c'est le métier. Pour nos quatre murs, nous serons notre propre préfecture, et elle s'installera sur `PC-ADMIN`. L'outil s'appelle `openssl` :

{{step:ch20-autorite}}

La commande est longue, mais chaque mot se comprend :

- `req -x509` : fabrique directement un certificat, signé par lui-même, car il n'y a personne au-dessus de l'autorité ;
- `-newkey rsa:2048 -nodes` : crée la clé privée au passage, sans la protéger par un mot de passe ;
- `-days 3650` : valable dix ans ;
- `-subj "/CN=…"` : le nom inscrit sur la carte. `CN` signifie *Common Name*.

Regardez les droits des deux fichiers : `autorite.crt` est lisible par tous, `autorite.key` par `root` seulement. `openssl` y a pensé pour nous.

::: error
Quiconque possède `autorite.key` peut fabriquer une carte d'identité au nom de n'importe quelle machine. Dans une vraie entreprise, cette clé vit sur une machine à part, souvent éteinte, et elle est protégée par un mot de passe.
:::

### Demander ses papiers

`SRV-LOGS` fabrique sa clé et remplit son formulaire :

{{step:ch20-demande}}

Pourquoi `chgrp syslog` ? Souvenez-vous : rsyslog démarre en `root`, puis devient l'utilisateur `syslog`. Il doit pouvoir relire sa clé, et personne d'autre.

Le formulaire part à la préfecture. Notez bien ce qui voyage, et ce qui ne voyage pas : la clé privée ne quitte **jamais** la machine.

{{step:ch20-depot}}

La préfecture tamponne :

{{step:ch20-signature}}

Et `SRV-LOGS` vient chercher sa carte, avec le certificat de l'autorité, qui lui servira à vérifier celles des autres :

{{step:ch20-retrait}}

La carte est au nom de `srv-logs`, elle est signée par la Brûlerie, et `OK` confirme que la signature est la bonne. Mêmes démarches pour la boutique :

{{step:ch20-web-demande}}

{{step:ch20-web-signature}}

{{step:ch20-web-retrait}}

### Fermer l'enveloppe

Tout est prêt. Côté collecteur, la porte `2514` ne change pas ; elle demande désormais les papiers :

{{step:ch20-serveur}}

- `tls="on"` : plus de cartes postales par ici ;
- `tls.caCert`, `tls.myCert`, `tls.myPrivKey` : l'autorité que je reconnais, ma carte, ma clé ;
- `tls.authMode="name"` : je lis le **nom** inscrit sur la carte de celui qui se présente ;
- `tls.permittedPeer` : la liste des invités.

`SRV-WEB`, lui, n'est pas encore au courant. Il envoie une dernière carte postale :

{{step:ch20-trop-tard}}

{{step:ch20-refus-clair}}

Le collecteur attendait une poignée de main TLS (*handshake*), il a reçu tout autre chose, et il a refermé la porte. Le message est-il perdu ? Non : `SRV-WEB` n'a pas reçu son `200 OK`, il l'a gardé. Donnons-lui de quoi écrire correctement :

{{step:ch20-client}}

Le contrôle se fait dans les **deux** sens. Le collecteur vérifie que c'est bien la boutique qui parle, et la boutique, avec `tls.permittedPeer=["srv-logs"]`, vérifie qu'elle parle bien au collecteur. Quelques secondes plus tard :

{{step:ch20-rattrape}}

La carte postale est arrivée, dans une enveloppe. Le curieux y voit-il encore quelque chose ?

{{step:ch20-reecoute}}

{{step:ch20-secret}}

{{step:ch20-sous-enveloppe}}

Des paquets sont bien passés, le mot « recette » n'apparaît dans **aucun** d'eux, et pourtant la ligne est dans le tiroir. L'enveloppe est fermée.

::: info
Le curieux sait encore quelque chose : que `SRV-WEB` a parlé à `SRV-LOGS`, à quelle heure, et à peu près combien. TLS cache la lettre, pas le passage du facteur.
:::

### L'usurpateur

Reste la promesse du chapitre 13 : empêcher une machine de se faire passer pour une autre. Jouons le mauvais rôle. `PC-ADMIN` n'a pas encore de papiers ; il va s'en fabriquer, au nom de la boutique :

{{step:ch20-faux}}

C'est une très belle carte. Le nom est parfait : `CN = srv-web`. Mais lisez la ligne `issuer`, l'autorité qui a signé : c'est `srv-web` lui-même. Une carte d'identité que l'on a tamponnée soi-même.

{{step:ch20-faux-client}}

{{step:ch20-refus-faux}}

`certificate validation failed`. Le collecteur n'a même pas regardé le nom : la signature n'est pas celle de la Brûlerie, la discussion s'arrête là. Rien n'est entré dans les tiroirs.

Redevenons honnêtes et passons par le guichet. Comme la préfecture est sur cette machine, le trajet est court :

{{step:ch20-vrais}}

{{step:ch20-admin-arrive}}

Le message est arrivé, mais dans le tiroir `pc-admin`. Il avait beau prétendre être la boutique, le voilà rangé à sa place.

::: question
Donc plus personne ne peut mentir ?
:::

Soyons précis. Le certificat prouve **qui tient la connexion**. Le nom de machine écrit **dans** le message, lui, reste du texte : un invité qui a de vrais papiers pourrait encore y écrire autre chose que son nom. La différence, c'est que les inconnus sont restés dehors, et que l'on connaît la liste des invités.

### Il reste une autre porte

Dernière vérification, celle qu'on oublie toujours :

{{step:ch20-autre-porte}}

{{step:ch20-autre-porte-vue}}

Aucun papier, aucune enveloppe, et le message est entré ! La porte `514` du chapitre 8 est encore ouverte, car nos scripts Windows s'en servent. Les équipements Cisco ont la leur, la `10514`, tout aussi peu regardante.

Une porte blindée ne sert à rien si la fenêtre est ouverte. On ne peut pas toujours fermer la fenêtre, mais on peut la réduire : le pare-feu du collecteur n'y laisse passer que les adresses de `SRV-FICHIERS` et des équipements réseau, et ces machines sont placées sur un réseau où les curieux n'ont pas accès.

::: audit
Pour chaque porte de votre collecteur, sachez répondre à trois questions : qui a le droit d'y frapper, comment prouve-t-il qui il est, et qui peut écouter en chemin ?
:::

### La date au dos de la carte

Une carte d'identité expire. La nôtre aussi : le certificat de `SRV-LOGS` s'arrête le **{{var:EXPIRY}}**, heure de Londres. Ce jour-là, à cette seconde, `SRV-WEB` refusera de lui parler, et les journaux cesseront d'arriver. Rien n'aura été modifié nulle part, ce qui rend la panne particulièrement déroutante.

::: remember
Un certificat qui expire coupe les journaux d'un coup. Notez la date le jour même où vous le créez, et renouvelez-le un mois avant. `openssl x509 -in srv-logs.crt -noout -enddate` la redonne à tout moment.
:::

Voilà aussi pourquoi le chapitre 18 venait avant celui-ci. Une machine qui se croit en 2031 trouvera toutes les cartes périmées ; une autre, restée en 2020, les trouvera **pas encore** valables. Sans horloges d'accord, pas de TLS.

::: summary
- Sans chiffrement, tout ce que contient un journal peut être lu sur le réseau, y compris un mot de passe tapé dans la mauvaise case.
- **TLS** apporte une enveloppe (le chiffrement) et une carte d'identité (le certificat).
- Une **autorité** signe les certificats. Sa clé, comme toutes les clés privées, ne circule jamais.
- `tls.authMode="name"` et `tls.permittedPeer` : seuls les invités nommés, avec une carte signée, peuvent entrer. Le contrôle se fait dans les deux sens.
- Les portes sans TLS restent ouvertes tant qu'on ne les ferme pas. On les surveille et on les restreint.
- Un certificat a une date de fin, et cette date se note.
:::

Nos lettres arrivent, à l'heure, avec accusé de réception et sous enveloppe. Il y en a même tellement que les tiroirs de `SRV-LOGS` se remplissent, jour après jour, sans que personne ne les vide. Que se passera-t-il quand il n'y aura plus de place ?
