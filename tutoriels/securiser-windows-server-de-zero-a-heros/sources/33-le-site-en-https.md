## Le site que tout le monde peut lire

Julien a eu une bonne idée. Au lieu d'appeler l'accueil pour savoir qui a rendez-vous avec qui, chacun ouvrirait une page : l'**agenda** du cabinet. Il a même pensé au mot de passe. « Comme ça c'est sécurisé », dit-il.

C'est une bonne idée. C'est même une excellente occasion de vérifier ce que ce mot de passe devient entre le poste et le serveur.

### Ouvrir le guichet

Le serveur web de Windows s'appelle **IIS** (*Internet Information Services*). Nous ajoutons avec lui l'authentification `Basic`, la plus ancienne et la plus simple : le navigateur demande un nom et un mot de passe.

{{step:ch33-role}}

Un site est livré d'office, `Default Web Site`. Il ne sert qu'à dire « ça marche ». Le chapitre 20 nous a appris quoi faire de ce qui ne sert à rien :

{{step:ch33-agenda}}

Lisez la dernière colonne, `Bindings`. Une **liaison** dit par où l'on entre dans le site : un protocole, une adresse, un port. `http *:80:` se lit « en HTTP, par toutes les adresses du serveur, sur le port 80 ».

Puis le mot de passe de Julien : on éteint l'accès anonyme, on allume `Basic`. Et l'on ouvre le pare-feu, aux bureaux seulement :

{{step:ch33-mot-de-passe}}

`401` : « qui êtes-vous ? ». La page n'est donnée qu'à ceux qui répondent. Julien est ravi. (Demandez toujours ce numéro à `curl` avec `-w` quand vous testez un site : il dit en trois chiffres ce que la page dit en trois phrases.)

### Écouter à la porte

Installons-nous sur `PC-ADMIN`, et demandons la page avec un **faux** mot de passe (jamais le vrai dans une démonstration). Nous serons refusés, `401`, et c'est sans importance : ce qui nous intéresse, c'est ce qui voyage. L'option `-v` de `curl` montre tout ce qui part sur le câble :

{{step:ch33-ecoute}}

La ligne qui compte commence par `> Authorization: Basic`. Derrière, une suite de lettres sans queue ni tête. Chiffrée ?

{{step:ch33-decoder}}

Non. C'est du **base64**, une façon d'écrire des octets avec des lettres. Cela se lit à l'envers aussi facilement qu'un mot dans un miroir. Quiconque voit passer ces paquets, sur le Wi-Fi, sur un commutateur mal réglé, sur un routeur piraté, a le mot de passe. Et avec lui le compte Windows, puisque c'est le même.

::: question
**Il suffirait donc de chiffrer le mot de passe avant de l'envoyer ?**

Non, pour deux raisons. D'abord, la page elle-même voyage en clair : « contrôle fiscal de M. Dubois » n'a pas besoin de mot de passe pour intéresser quelqu'un. Ensuite, rien ne prouve que la machine qui répond est bien notre serveur. Un menteur bien placé peut répondre à sa place, et recevoir le mot de passe, chiffré ou non, puisque c'est à lui qu'on l'envoie.
:::

Il nous faut donc deux choses : une conversation que personne ne peut lire, et la preuve de l'identité du serveur. C'est exactement ce que fait **TLS**, et HTTPS n'est rien d'autre que HTTP dans un tuyau TLS.

### Une carte d'identité pour le serveur

La preuve d'identité, c'est le **certificat**. Il contient un nom, une date de fin, et une clé **publique**. La clé **privée** qui va avec ne quitte jamais le serveur : c'est elle qui prouve qu'il est bien le titulaire de la carte, et pas quelqu'un qui en a trouvé une photocopie.

Le nom doit être **exactement** celui que les gens tapent. Chez nous, `srv-arpege.arpege.lan` :

{{step:ch33-certificat}}

`Subject` : à qui appartient la carte. `Issuer` : qui l'a signée. Les deux sont identiques. Ce certificat est **auto-signé** : le serveur a rédigé lui-même sa carte d'identité, et l'a tamponnée. Un douanier apprécierait moyennement. Nous réglerons ce point dans un instant.

::: info
Sur Internet, c'est une **autorité de certification** qui signe, et les navigateurs connaissent déjà les principales. Let's Encrypt le fait gratuitement, mais pour un nom qui existe sur Internet. `arpege.lan` n'existe que chez nous : aucune autorité ne peut le vérifier. Une entreprise de cent personnes installerait sa propre autorité dans le domaine, avec le rôle AD CS. Pour un seul site et deux postes, un certificat auto-signé et bien distribué suffit.
:::

### Une seconde entrée

Ajoutons au site une liaison `https`, sur le port 443 :

{{step:ch33-liaison-vide}}

`Connection reset by peer` : « l'autre a raccroché ». La liaison existe, le port est ouvert, et pourtant la conversation s'arrête net. C'est une panne classique : la porte est posée, mais personne n'a donné sa carte au portier. Il faut **attacher** le certificat à la liaison, en le désignant par son empreinte (`Thumbprint`) :

{{step:ch33-attacher}}

`401`, en HTTPS. Le site répond, à travers TLS, et `netsh` confirme quelle empreinte est servie sur quel port. Le `-k` de `curl` veut dire « ne vérifie rien » ; nous venons de l'utiliser une fois, pour savoir si la porte s'ouvre. Voyons ce qui se passe quand on ne triche pas.

### La méfiance est une qualité

Depuis `PC-ADMIN` :

{{step:ch33-mefiance}}

`self-signed certificate`. Le poste a reçu la carte, l'a trouvée bien écrite, et ne connaît pas le signataire. C'est ce que votre navigateur traduit par une grande page rouge. Il ne dit pas que le serveur est un pirate. Il dit : **je ne peux pas savoir**.

::: warning
La plus mauvaise réponse est « cliquez sur *Continuer quand même*, c'est normal chez nous ». Le jour où un menteur se glissera au milieu, l'écran sera **le même**, et tout le monde aura appris à cliquer. Un avertissement que l'on ignore tous les jours ne protège plus de rien.
:::

La bonne réponse : donner aux postes, **une fois**, et par un chemin sûr, la photo de la carte. On exporte le certificat depuis le serveur. Sans la clé privée, bien sûr :

{{step:ch33-exporter}}

`BEGIN CERTIFICATE`, et rien d'autre. S'il était écrit `PRIVATE KEY` quelque part, il faudrait tout arrêter. Reste à le transporter. Nous avons déjà un chemin sûr : la session chiffrée du chapitre 14, en `adm-tech`. Sur `PC-ADMIN`, on va chercher le fichier par là, puis on le range parmi les autorités de confiance :

{{step:ch33-confiance}}

`401` : on nous demande qui nous sommes, comme prévu. Et le `0` est le plus beau : c'est le résultat de la vérification, « aucune erreur ». Essayons maintenant par l'adresse :

{{step:ch33-autre-nom}}

Le même serveur est refusé : `192.168.20.10` n'est pas écrit sur la carte. Les postes ont confiance dans **ce nom**, pas dans tout ce qui répond au bout du câble.

::: info
Sur vingt postes, on ne passe pas de bureau en bureau : une GPO distribue le certificat, dans *Computer Configuration*, *Public Key Policies*, *Trusted Root Certification Authorities*. Vous connaissez la mécanique depuis le chapitre 29.
:::

### Ce que voit maintenant un curieux

Refaisons l'expérience du début, en HTTPS :

{{step:ch33-chiffre}}

::: question
**Je vois encore `Authorization: Basic` ! Rien n'a changé ?**

Vous le voyez parce que vous êtes **dans** `curl`, à une extrémité du tuyau. Regardez ce qui vient avant : le nom de la version, `TLSv1.3`, et le certificat vérifié. Tout ce qui suit est parti chiffré. Quelqu'un posté sur le câble ne voit que des octets, une adresse, et le nom du serveur demandé.
:::

Au chapitre 22, nous avions éteint dans le registre les vieilles versions de TLS. Nous l'avions vérifié sur l'administration à distance. Un site créé depuis obéit-il aussi ? Et parce qu'un seul témoin ne suffit jamais, demandons à une autre machine, avec un autre outil. `openssl` est le couteau suisse des certificats ; il est installé sur `SRV-SAUVEGARDE` :

{{step:ch33-versions}}

`alert protocol version` : le serveur refuse la version 1.1. La 1.2 passe. Le réglage de **Schannel** vaut pour tout ce qui parle TLS sur ce serveur, sites compris, même ceux que nous n'avions pas encore créés.

Le même outil sait aussi lire la carte d'identité à voix haute :

{{step:ch33-openssl}}

Trois choses à relire dans n'importe quel dépannage : **quel nom**, **signé par qui**, **jusqu'à quand**.

### Laisser entrer les bureaux

`PC-COMPTA` n'y arrive pas encore, et vous savez pourquoi : au chapitre 23, le routeur n'a laissé aux bureaux que quatre services.

{{step:ch33-compta-bloquee}}

Une ligne de plus, et une seule. Le port 80 n'est pas invité :

{{step:ch33-routeur}}

Elle porte le numéro 90 : juste avant la ligne 100, celle qui refuse tout le reste. La comptabilité a maintenant le droit de passer, mais ne connaît toujours pas notre certificat. Depuis `PC-ADMIN`, avec le compte `depannage` du chapitre 28, nous le lui portons :

{{step:ch33-distribuer}}

Et depuis `PC-COMPTA` :

{{step:ch33-compta}}

### Fermer l'ancienne porte

Le site répond en HTTPS, et tout le monde est content. Mais il répond **aussi** en HTTP. Qui tape l'adresse sans réfléchir passera par l'ancienne porte, mot de passe compris. Installer une porte blindée à côté de l'ancienne n'a jamais arrêté personne :

{{step:ch33-fermer-http}}

::: info
Sur un site public, on garde souvent le port 80 pour une seule chose : répondre « l'adresse a changé, revenez en `https` ». Chez nous, il y a deux postes, et leur favori est déjà le bon.
:::

### Une date dans le calendrier

Un certificat meurt. Le nôtre est valable un an, et ce jour-là, tout s'arrête d'un coup, un matin, sans prévenir. C'est l'une des pannes les plus fréquentes au monde ; de très grandes entreprises y ont eu droit.

{{step:ch33-expiration}}

Le premier est celui de l'administration à distance, le second celui de l'agenda. La seconde commande ne répond rien : aucun certificat ne meurt dans les trente jours. Gardez cette commande au chaud, elle servira au prochain chapitre.

### Mettre à jour la photographie

Nous avons ouvert un port, ajouté des règles et changé des services. Que dit le contrôle du matin ?

{{step:ch33-controle}}

Il dit la vérité : ce serveur ne ressemble plus à sa photo. Chaque ligne correspond à quelque chose que nous avons voulu, et que nous savons expliquer. **Alors seulement**, on refait la photo :

{{step:ch33-photo}}

Et pour finir, un coup d'œil depuis la rue :

{{step:ch33-pirate}}

Rien n'a changé pour lui. C'est le but.

### À vous de jouer

**1. Le grand nettoyage.** Quelqu'un a « fait le ménage » dans les certificats de `PC-ADMIN`, et l'agenda ne s'ouvre plus :

{{step:ch33-exo-panne}}

Le serveur est-il en panne ? Les autres postes sont-ils touchés ? Réparez sans désactiver la vérification.

**2. L'échéance.** Notre recherche des certificats qui expirent dans les trente jours ne montre rien. Que montrera-t-elle si l'on regarde quatre cents jours devant soi ? Déduisez-en la date à noter dans l'agenda du cabinet.

### Correction

**1. Le grand nettoyage.** Le serveur va très bien, et Marie travaille. Le message parle du **poste** : il reçoit un certificat signé par quelqu'un qu'il ne connaît plus. La confiance se range sur la machine qui vérifie, pas sur celle qui présente. Nous avions gardé une copie du certificat ; rendons-la au magasin :

{{step:ch33-exo-reparer}}

`401 0` : le site demande un mot de passe, comme il se doit, et la vérification du certificat donne 0, aucune erreur.

La tentation, c'est `-k`, ou le bouton « continuer quand même » du navigateur. La page s'ouvre, et le prochain imposteur passera par le même bouton. Remarquez aussi que l'on a comparé l'empreinte avant d'importer : elle doit être celle que le serveur affiche. Une confiance se donne en connaissance de cause.

**2. L'échéance.**

{{step:ch33-exo-dates}}

Rien à trente jours, mais **deux** certificats à quatre cents. Celui de l'agenda, on l'attendait. L'autre, `CN=SRV-ARPEGE`, c'est celui de WinRM, posé au chapitre 14, et il expirera le premier. Ce jour-là, `Enter-PSSession` refusera d'entrer, et vous chercherez la panne partout sauf dans un certificat vieux d'un an. Si vous l'aviez oublié, l'exercice a fait son travail.

Notez les deux dates avec **un mois d'avance**, et le nom de celui qui s'en occupe. Un certificat expire toujours pendant les vacances de la seule personne qui savait le renouveler.

::: summary
- `Basic` n'est pas du chiffrement : le mot de passe voyage en **base64**, lisible par tous.
- **TLS** apporte deux choses : une conversation illisible, et la preuve de l'identité du serveur.
- Un **certificat** porte un nom, un signataire et une date de fin. Le nom doit être celui que l'on tape.
- `New-WebBinding -Protocol https`, puis `AddSslCertificate(empreinte, "My")`. Une liaison sans certificat ouvre le port et ne répond pas.
- Un certificat auto-signé se **distribue** (`Export-Certificate`, `Import-Certificate` dans `Root`, ou une GPO). On n'apprend jamais aux gens à cliquer sur « Continuer ».
- On retire la liaison `http` quand la liaison `https` marche.
- Un certificat expire : la date se surveille.
:::
