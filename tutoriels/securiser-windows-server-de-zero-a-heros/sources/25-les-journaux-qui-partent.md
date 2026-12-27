## Les journaux qui partent

Le chapitre précédent s'est mal terminé : une commande a suffi pour effacer des semaines d'histoire. Nous avions pourtant tout bien allumé. C'est le **défaut n° 10** : des journaux que personne ne lit, rangés à l'endroit exact où l'intrus se trouvera.

Trois choses à faire, dans l'ordre : leur donner de la place, apprendre à les lire vite, et en envoyer une copie **ailleurs**.

### Un cahier qui tourne en rond

Regardons les réglages du journal de sécurité :

{{step:ch25-taille}}

`maxSize` vaut 128 Mo et `retention: false` signifie : « quand c'est plein, écrase le plus ancien ». C'est un cahier dont on gommerait la première page pour écrire la suivante.

::: question
Combien de temps tient-il ?
:::

Cela dépend du bavardage. Un serveur calme garde des mois ; un serveur dont on a allumé `Filtering Platform Connection` garde quelques heures. Un intrus patient peut même en profiter : il fait du bruit jusqu'à ce que sa première visite soit gommée.

Quadruplons la taille. Le disque ne le sentira pas :

{{step:ch25-agrandir}}

`Circular` confirme le fonctionnement en boucle. Il existe un autre réglage, `/rt:true`, qui refuse d'écraser. Il paraît plus sûr et c'est un piège : une fois plein, le journal cesse d'enregistrer. Il suffirait de le remplir pour devenir invisible.

::: info
Sur Internet, vous croiserez `Limit-EventLog`, `Get-EventLog` et `Clear-EventLog`. Ces commandes appartiennent à l'ancien PowerShell 5.1 et n'existent plus dans PowerShell 7. `wevtutil` et `Get-WinEvent` les remplacent.
:::

### Lire sans attendre

Pour avoir de la matière, laissons quelqu'un essayer le même mot de passe sur cinq comptes :

{{step:ch25-essais}}

Comment les retrouver ? La méthode du débutant prend tout le journal et trie ensuite :

{{step:ch25-lent}}

Ça marche, mais PowerShell a dû lire **chaque** événement pour en garder une poignée. Sur un vrai serveur, l'attente se compte en minutes. La bonne méthode demande au journal de trier lui-même :

{{step:ch25-filtre}}

`-FilterHashtable` accepte notamment `LogName`, `Id`, `StartTime` et `EndTime`. Prenez l'habitude de toujours y mettre une date : « depuis hier » est presque toujours la vraie question.

Cinq échecs en une journée. Est-ce grave ? Un nombre seul ne dit rien, il faut le **découper** :

{{step:ch25-regrouper}}

Voilà deux portraits du même événement. `Properties[19]` est l'adresse d'où vient l'essai, `Properties[5]` le compte visé. Lisez-les ensemble :

| Ce qu'on voit | Ce que c'est, le plus souvent |
|---------------|-------------------------------|
| une adresse, un compte, beaucoup d'échecs | un appareil mal réglé, souvent resté sur l'ancien mot de passe |
| une adresse, **beaucoup de comptes** | quelqu'un essaie un mot de passe sur tout le monde |
| beaucoup d'adresses, un compte | une attaque répartie sur ce compte |

Une seule adresse, cinq comptes, un essai chacun : c'est la deuxième ligne. Remarquez que **personne** n'a été verrouillé, puisque notre limite est de cinq essais par compte. Cette attaque porte un nom, le *password spraying*, et seul un journal lu la révèle.

### Pourquoi la copie doit partir

Le journal est maintenant grand, et nous savons le lire. Mais il est toujours sur le serveur, et celui qui a volé un compte administrateur peut l'effacer.

Une copie sur un autre disque ? Il a aussi accès à ce disque. Un zip dans `C:\Administration` ? Même chose. Il faut une **autre machine**, avec d'autres comptes, à laquelle le serveur puisse **ajouter** des lignes sans pouvoir en **retirer**.

Nous en avons une : `SRV-SAUVEGARDE`. C'est un Linux, le mot de passe de `root` (l'administrateur, chez les Linux) n'a rien de commun avec ceux de Windows, et il contient déjà un programme dont c'est le métier : **rsyslog**.

::: question
Windows sait-il parler à rsyslog ?
:::

Non, pas tout seul. Le protocole **syslog**, que parlent les Linux, les routeurs et les imprimantes, n'a jamais été intégré à Windows. Trois solutions existent :

- un **agent** à installer, comme NXLog ou Winlogbeat. C'est le choix courant dans les entreprises ;
- **Windows Event Forwarding**, intégré, mais qui n'envoie que vers un autre Windows ;
- un **petit script**, lancé par une tâche planifiée.

Pour un cabinet de six personnes, un script de quinze lignes suffit, et vous comprendrez chacune d'elles.

### Préparer la réception

Sur `SRV-SAUVEGARDE`, un nouveau fichier de configuration :

{{step:ch25-recevoir}}

De haut en bas :

- `imtcp` est le module qui reçoit des journaux par TCP ;
- `Fichier` donne un fichier à chaque machine. Nous le nommons d'après `fromhost-ip`, l'**adresse réelle** de l'expéditeur, et pas d'après le nom qu'il prétend porter : un menteur n'écrira que dans son propre fichier ;
- `Ligne` décrit le format : date, machine, numéro d'enregistrement, numéro d'événement, texte ;
- `ruleset` range tout cela à part, sans mélanger avec les journaux du Linux ;
- `0640` interdit la lecture au reste du monde. Ces fichiers contiennent des lignes de commande, donc peut-être des mots de passe.

`rsyslogd -N1` vérifie la configuration sans rien lancer, et le port 514 est ouvert.

::: info
Pourquoi TCP, alors que syslog utilise souvent UDP ? UDP envoie sans vérifier que quelqu'un écoute. Une ligne perdue ne laisserait aucune trace, ce qui est fâcheux pour une preuve.
:::

### Le script qui envoie

Retour sur le serveur Windows :

{{step:ch25-script}}

Prenons-le par morceaux.

1. `envoye.txt` est un **marque-page** : le numéro du dernier événement parti.
2. On prend ce qui le suit, du plus ancien au plus récent. S'il n'y a rien, on s'arrête.
3. `TcpClient` ouvre la connexion. S'il n'y arrive pas, le script s'arrête **ici**, avant d'avoir touché au marque-page.
4. Chaque événement devient une ligne : `<109>` est la priorité (109, « sécurité, à noter »), puis la date, la machine, le numéro d'enregistrement, le numéro d'événement et le texte, débarrassé de ses retours à la ligne.
5. Le marque-page n'avance qu'à la **fin**. En cas de coupure, le pire qui puisse arriver est une ligne en double, jamais une ligne perdue.

Un essai à la main :

{{step:ch25-premier-envoi}}

Et de l'autre côté :

{{step:ch25-arrivee}}

Le journal de Windows est devenu un fichier texte, sur un Linux. Tout l'outillage de `grep` et d'`awk` s'applique.

Confions le script à une tâche, chaque minute :

{{step:ch25-tache}}

`SYSTEM` a le droit de lire le journal de sécurité, et aucun mot de passe n'est à ranger quelque part. En revanche, protégeons le script : ce que `SYSTEM` exécute, un simple utilisateur ne doit pas pouvoir le modifier. Seuls les administrateurs peuvent écrire dans `C:\Administration`, vérifions :

{{step:ch25-droits}}

### Et si la réception tombe ?

Un mécanisme de secours s'essaie avant d'en avoir besoin. Coupons rsyslog, et travaillons pendant ce temps :

{{step:ch25-panne}}

{{step:ch25-pendant}}

Trois minutes et trois essais plus tard :

{{step:ch25-bloque}}

Le marque-page n'a pas bougé. Rallumons, et attendons un peu :

{{step:ch25-rallumer}}

{{step:ch25-reprise}}

Le compte `essai`, créé **pendant** la panne, est bien arrivé. Le script a rattrapé son retard tout seul.

### L'intrus efface tout

Voici le moment que nous attendions. Quelqu'un crée un compte administrateur :

{{step:ch25-intrus}}

Il fait ce qu'il a à faire, puis nettoie derrière lui, deux minutes plus tard :

{{step:ch25-nettoyage}}

Localement, plus une ligne ne parle de `fantome`. L'intrus est tranquille. Sur `SRV-SAUVEGARDE` :

{{step:ch25-copie}}

L'essentiel est là : la création du compte `fantome`, son entrée chez les administrateurs, puis l'effacement du journal, signé. Il peut formater le serveur s'il le souhaite, ces lignes ne lui appartiennent plus.

Une ligne manque pourtant : la **suppression** du compte. L'intrus l'a faite juste avant de vider le journal, dans la même minute, et notre envoi est passé trop tard.

::: question
Peut-on au moins savoir qu'il manque quelque chose ?
:::

Oui, car Windows numérote ses événements sans jamais sauter. Ce qui disparaît laisse un **trou** :

{{step:ch25-trous}}

`awk` compare chaque numéro au précédent. Un seul trou, à l'endroit exact où le journal a été vidé. Vous ne saurez pas ce que disaient ces lignes, mais vous savez combien il y en avait, et à quelle heure. L'intrus a gagné une minute, pas davantage.

Reste une dernière ruse : arrêter la tâche avant d'agir. Le journal distant ne montrerait alors rien de suspect, seulement du **silence**. Un serveur qui ne dit plus rien pendant une heure est une alerte à lui tout seul :

{{step:ch25-silence}}

`find` affiche ici les fichiers qui n'ont pas bougé depuis plus d'une heure. Une réponse vide est une bonne nouvelle. Une tâche `cron`, la tâche planifiée de Linux, peut poser la question toutes les heures.

### Le contrôle du matin, complété

Notre `controle.ps1` surveille les services et les ports. Ajoutons-lui la mémoire :

{{step:ch25-controle}}

Quatre lignes de plus : l'audit est-il toujours celui de `audit.csv` ? Combien d'échecs depuis hier ? Le journal a-t-il été effacé ? L'envoi est-il à jour ? Ce matin, la troisième dit la vérité : `1`. C'est notre intrus. La deuxième dit `0`, et c'est sa faute aussi : les cinq essais de tout à l'heure ont disparu avec le journal. Le Linux, lui, les a gardés.

Et pour l'œil humain, voici la ronde que nous ferons désormais :

| Quand | Quoi | Numéros |
|-------|------|---------|
| chaque matin | échecs de connexion, par compte et par adresse | 4625, 4740 |
| chaque matin | comptes et groupes modifiés | 4720, 4726, 4732 |
| chaque matin | services et tâches installés | 7045, 4697, 4698 |
| **tout de suite** | journal effacé, audit modifié | 1102, 4719 |
| au premier doute | qui a lu, écrit, effacé | 4663 |
| au premier doute | quels programmes, avec quels arguments | 4688 |

Dix minutes avec le café. Le **défaut n° 10** est fermé, et avec lui le dernier de la liste.

### À vous de jouer

**1. Dressez le portrait.** Le téléphone sonne : Sophie ne peut plus rien ouvrir « depuis la nouvelle tablette ». Sur le réseau, voici ce qui se passe :

{{step:ch25-exo-tablette}}

(Le cabinet n'a pas les moyens d'une vraie tablette de démonstration : `SRV-SAUVEGARDE` tient le rôle.)

En **une** commande, faites apparaître sur la même ligne l'adresse, le compte et le nombre d'échecs. À quelle ligne du tableau des portraits cela ressemble-t-il ?

**2. Un silence suspect.** Un quart d'heure plus tard, sur `SRV-SAUVEGARDE`, vous cherchez les journaux immobiles depuis plus de dix minutes :

{{step:ch25-exo-silence}}

Notre serveur ne dit plus rien. Est-il éteint, attaqué, ou simplement en panne de facteur ? Trouvez la cause, et surtout **qui** en est responsable. Puis réparez : a-t-on perdu des lignes ? Un indice : la vie des tâches planifiées s'écrit à partir du numéro **4698**, et la suite n'est pas loin.

(Pour rejouer la panne, tapez d'abord la deuxième commande de la correction, `Disable-ScheduledTask`, puis laissez passer un quart d'heure.)

### Correction

**1. Dressez le portrait.** On regroupe sur les deux champs à la fois, en les collant dans un même texte :

{{step:ch25-exo-portrait}}

Une adresse, un compte, plusieurs échecs : un appareil mal réglé, ici la tablette à qui l'on a donné un mauvais mot de passe. Rien à voir avec les cinq comptes de tout à l'heure, essayés une fois chacun. On corrige la tablette avant le cinquième essai, sinon c'est le compte de Sophie qui se verrouille, et elle rappellera.

**2. Un silence suspect.** Le serveur tourne, la réception aussi. Reste le facteur :

{{step:ch25-exo-chercher}}

`Arpege-Journaux` est **Disabled**, et l'événement **4701**, « tâche désactivée », nomme l'auteur. Le voici, son geste, avec un quart d'heure de retard :

{{step:ch25-exo-couper}}

C'était nous, bien sûr. Un intrus aurait fait exactement la même chose, et c'est pour cela que le silence est une alerte.

{{step:ch25-exo-rattrape}}

`find` ne trouve plus rien d'immobile, et le 4701 lui-même est arrivé à bon port. Le marque-page a fait son travail : rien n'est perdu, tant que personne ne vide le journal pendant la pause. Un intrus soigneux ferait les deux.

::: summary
- Un journal **circulaire** écrase ses plus vieilles lignes : `wevtutil gl` pour voir, `wevtutil sl /ms:` pour agrandir.
- `Get-WinEvent -FilterHashtable` trie **dans** le journal. `Where-Object` lit tout, puis jette.
- On découpe les 4625 par **compte** et par **adresse** : une adresse et beaucoup de comptes trahissent un *password spraying*, sans aucun verrouillage.
- Un journal resté sur la machine ne prouve rien : celui qui prend la machine prend le journal.
- La copie part vers une machine qui n'a **ni les mêmes comptes, ni les mêmes mots de passe**.
- Le marque-page n'avance qu'après un envoi réussi, et l'envoi rattrape son retard après une panne.
- Un trou dans la numérotation, ou un long silence, sont aussi des informations.
:::
