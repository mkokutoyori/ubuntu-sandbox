## PowerShell à distance

Le Bureau à distance ouvre un écran, SSH ouvre une ligne de commande. Dans les deux cas, vous êtes assis devant **une** machine. C'est parfait pour réparer un serveur. Mais imaginez que l'on vous demande : « qui est administrateur sur nos trente machines ? » Trente connexions, trente mots de passe, trente fois la même commande… et une erreur vers la vingtième.

PowerShell sait faire autrement : vous écrivez l'ordre **une fois**, il l'envoie à toutes les machines, et les réponses reviennent chez vous. C'est le *remoting*, et c'est l'outil quotidien des administrateurs Windows. C'est aussi un outil quotidien des pirates, et ce chapitre parlera donc des deux.

### Une porte déjà ouverte

Le service qui reçoit ces ordres s'appelle **WinRM** (*Windows Remote Management*). Contrairement à SSH, nous n'avons rien à installer :

{{step:ch14-service}}

Il tourne, il démarre tout seul et il écoute sur le port **5985**. Sur un serveur, Microsoft l'active d'origine ; sur un poste, il est arrêté. Voici donc la troisième porte d'administration du serveur, après le 3389 et le 22, et celle-là, personne au cabinet ne se souvient de l'avoir ouverte. Elle figurait pourtant dans notre état des lieux du chapitre 4.

::: remember
Une porte que l'on n'a pas ouverte soi-même est une porte que personne ne surveille. C'est pour cela que nous avons commencé par un état des lieux.
:::

`Test-WSMan` permet de vérifier, depuis un poste, que quelqu'un répond de l'autre côté :

{{step:ch14-test}}

### Premier refus : à qui parlons-nous ?

Entrons, avec `Enter-PSSession` et le compte `adm-tech` :

{{step:ch14-premier-refus}}

Le message est long, mais il dit une chose que vous connaissez déjà : *je ne peux pas vérifier à qui je parle*. Au chapitre 13, SSH nous montrait une empreinte. WinRM, lui, compte sur l'un de ces trois moyens :

- un **domaine** Active Directory, qui se porte garant des machines ; nous n'en avons pas encore ;
- le **HTTPS**, avec un certificat ; ce sera pour la fin du chapitre ;
- à défaut, une liste de machines auxquelles **vous** décidez de faire confiance : `TrustedHosts`.

::: info
On lit souvent que WinRM envoie tout en clair, puisqu'il parle HTTP. C'est faux : sans HTTPS, il chiffre lui-même le contenu des messages, grâce à un secret issu de l'authentification. Ce qui manque n'est pas le secret, c'est la preuve de l'identité du serveur.
:::

Prenons la troisième voie. C'est un réglage du **poste**, et il faut l'élévation, avec le compte `Administrator` de `PC-ADMIN` et son mot de passe `Arpege2020`. Nous y ajoutons tout de suite `192.168.10.20`, le poste de la comptabilité, dont nous aurons besoin plus loin :

{{step:ch14-trustedhosts}}

::: warning
Beaucoup de guides proposent `-Value *`. L'étoile veut dire « fais confiance à n'importe qui » : au premier faux serveur venu, votre poste lui présentera poliment vos identifiants. Donnez des adresses, une par une.
:::

### Second refus : l'administrateur diminué

{{step:ch14-second-refus}}

*Access is denied*. Le mot de passe est pourtant bon, et `adm-tech` est bien administrateur. Que s'est-il passé ? Le journal de WinRM le raconte, du plus récent au plus ancien :

{{step:ch14-journal-refus}}

L'événement **169** dit que le compte est authentifié ; le **192**, qu'il n'est pas *autorisé*. C'est l'UAC du chapitre 9 : quand un administrateur **local** arrive par le réseau, Windows lui retire ses droits d'administrateur. Sans cela, un pirate qui connaît un seul mot de passe pourrait sauter d'une machine à l'autre, puisque les mots de passe locaux sont si souvent les mêmes partout.

::: question
Mais par SSH, le même compte recevait un jeton complet ?
:::

Oui, et c'est toute la différence. OpenSSH ouvre lui-même la session, comme si vous étiez au clavier. WinRM reçoit une connexion réseau ordinaire, et la règle s'applique.

Une valeur du registre lève cette protection : c'est `LocalAccountTokenFilterPolicy`, celle que le chapitre 9 vous disait de laisser tranquille. Pesons le pour et le contre avant d'y toucher :

| | Avec la protection | Sans la protection |
|---|---|---|
| Administrer par WinRM | seulement avec le compte `Administrator` d'origine, ou un compte du domaine | avec tout administrateur local |
| Un pirate avec le mot de passe d'un administrateur local | bloqué pour WinRM et les partages d'administration | administrateur aussitôt |

Au chapitre 9, nous avons interdit au compte `Administrator` d'ouvrir une session depuis le réseau, et nous n'allons pas revenir en arrière. `adm-tech` a, lui, un mot de passe long, propre à ce serveur. Nous levons donc la protection **ici**, en sachant qu'il faudra réduire le nombre de ceux qui peuvent frapper à la porte :

{{step:ch14-token-filter}}

{{step:ch14-entrer}}

L'invite commence maintenant par le nom de la machine, entre crochets. C'est votre garde-fou : avant toute commande dangereuse, regardez à gauche. `exit` ramène chez soi.

### Un ordre, plusieurs machines

Il nous faut une seconde machine. Passons sur `PC-COMPTA`, où WinRM dort encore, et réveillons-le depuis une console élevée. `Enable-PSRemoting` démarre le service, crée l'écoute et ouvre le pare-feu :

{{step:ch14-activer-compta}}

L'avertissement signale seulement que la commande a réglé PowerShell 7, et pas l'ancienne version livrée avec Windows.

De retour sur `PC-ADMIN`, ouvrons une session **permanente** vers chaque machine, et rangeons-les dans des variables. Le mot de passe d'`Administrator`, sur le poste, est toujours `Arpege2020` :

{{step:ch14-session-serveur}}

{{step:ch14-session-compta}}

`Invoke-Command` envoie un bloc de commandes, écrit entre accolades, à toutes les sessions qu'on lui donne :

{{step:ch14-invoke}}

Une seule ligne tapée, deux machines qui répondent. Et la question du début ? La voici :

{{step:ch14-administrateurs}}

La colonne `PSComputerName` est ajoutée par PowerShell : chaque réponse porte le nom de la machine d'où elle vient. Avec trente sessions, la commande serait la même.

::: info
Ce qui revient n'est pas du texte mais des **objets**, que l'on peut trier, filtrer ou compter comme au chapitre 3. Ce sont toutefois des photographies : on lit l'état d'un service, mais l'arrêter depuis la photographie est impossible. Pour agir, il faut envoyer l'ordre là-bas, dans les accolades.
:::

Une session garde aussi sa mémoire d'un ordre à l'autre. Et pour emporter dans le bloc une variable de **votre** poste, on la fait précéder de `$using:` :

{{step:ch14-using}}

Enfin, `Copy-Item` sait passer par une session, dans les deux sens. Rapportons un fichier, puis fermons tout :

{{step:ch14-copier}}

::: warning
Copier un fichier du serveur vers son poste, c'est aussi faire sortir une donnée du serveur. Le fichier des clients est protégé par les droits NTFS du chapitre 7 ; sa copie, sur votre bureau, ne l'est plus. Supprimez-la dès que vous avez fini.
:::

### Se passer de la confiance aveugle

`TrustedHosts` nous fait croire sur parole que `192.168.20.10` est bien notre serveur. Donnons-lui une vraie carte d'identité : un **certificat**. D'ordinaire, un certificat est signé par une **autorité de certification**, un organisme auquel les deux machines font confiance. Faute d'en avoir une, nous le signons nous-mêmes :

{{step:ch14-certificat}}

Ajoutons à WinRM une seconde écoute, en HTTPS, qui présentera ce certificat. Son port est le **5986**. Et puisque nous touchons à cette porte, limitons-la tout de suite, comme au chapitre 12, avec une règle qui bloque tout le monde sauf `PC-ADMIN` (la plage d'adresses saute par-dessus `192.168.10.10`) :

{{step:ch14-https}}

Un certificat signé par soi-même ne prouve rien à celui qui ne le connaît pas. Il faut le porter **à la main** sur le poste, comme on a comparé l'empreinte SSH à la main. Ouvrons une dernière fois la session ancienne pour le rapporter :

{{step:ch14-rapporter-certificat}}

Puis, dans une console élevée, rangeons-le parmi les autorités reconnues par ce poste. Le certificat est au nom de `SRV-ARPEGE` et non d'une adresse : une ligne dans le fichier `hosts` apprend ce nom à `PC-ADMIN`. Et `TrustedHosts` ne sert plus à rien, on le vide :

{{step:ch14-confiance}}

{{step:ch14-entrer-https}}

Plus de `TrustedHosts`, et le serveur a prouvé son identité. S'il s'agissait d'une copie, la connexion échouerait avant même l'envoi de vos identifiants.

Il reste à fermer l'ancienne écoute, le 5985, sur le serveur :

{{step:ch14-fermer-http}}

### Retour chez le pirate

{{step:ch14-pirate}}

`filtered` sur les deux lignes : le pare-feu ne répond même pas à qui n'est pas `PC-ADMIN`. Le pirate ne sait donc pas que le 5985 est fermé, ni que le 5986 attend quelqu'un. La porte que personne ne se souvenait d'avoir ouverte n'a plus qu'une clé, un seul visiteur admis, et un journal.

Ce journal, prenez l'habitude de le lire. L'événement **169** dit qui s'est présenté, le **91** qu'une session s'est ouverte juste après :

{{step:ch14-journal}}

Une ouverture à trois heures du matin, ou depuis un compte qui n'administre rien : voilà ce qu'il faudra apprendre à repérer. Nous y consacrerons deux chapitres.

### À vous de jouer

**1. Le bon serveur, le mauvais nom.** Un collègue ne se souvient jamais des noms. Il tape l'adresse :

{{step:ch14-exo-adresse}}

L'adresse est juste, le mot de passe aussi, et le certificat est celui que nous avons installé nous-mêmes. Pourquoi est-ce refusé ? Et que lui conseillez-vous ?

**2. La valise oubliée.** Prédisez ce que le serveur va afficher entre les crochets, puis tapez ces trois lignes :

```powershell
$serveur = New-PSSession -ComputerName SRV-ARPEGE -UseSSL -Credential adm-tech
$service = "sshd"
Invoke-Command -Session $serveur { "Service demande : [$service]" }
```

### Correction

**1. Le bon serveur, le mauvais nom.** Le certificat est une carte d'identité au nom de `SRV-ARPEGE`. Le poste a demandé `192.168.20.10`. Ce sont deux noms différents, et le poste n'a pas à deviner qu'ils désignent la même machine : c'est justement ce que ferait croire un imposteur.

Le bon conseil est de taper le nom. Le mauvais, que l'on trouve partout sur Internet, est d'ajouter `-SkipCNCheck` dans les options de session. Cela revient à regarder la photo sur la carte et à se dire que tout le monde peut changer de tête.

**2. La valise oubliée.**

{{step:ch14-exo-valise-vide}}

Rien du tout. Le bloc entre accolades part sur le serveur, et là-bas, personne n'a jamais défini `$service`. PowerShell ne se plaint pas : une variable inconnue est simplement vide. C'est ce qui rend cette erreur si pénible, surtout avec une commande qui efface.

Il fallait la mettre dans la valise, avec `$using:` :

{{step:ch14-exo-valise-pleine}}

Cette fois, le nom a fait le voyage. Et nous avons refermé la session, pour ne pas laisser une porte entrouverte derrière un exercice.

::: summary
- **WinRM** est actif d'origine sur un serveur : port **5985** en HTTP, **5986** en HTTPS.
- Hors domaine, le poste doit pouvoir identifier le serveur : `TrustedHosts` (jamais `*`), ou mieux, un certificat.
- Un administrateur **local** qui arrive par le réseau perd ses droits ; `LocalAccountTokenFilterPolicy` lève cette protection, et ce n'est pas anodin.
- `Enter-PSSession` ouvre une session interactive ; `Invoke-Command` envoie un bloc à une ou plusieurs machines ; `New-PSSession` crée une session que l'on réutilise, et `Remove-PSSession` la ferme.
- Les réponses sont des **objets** étiquetés par `PSComputerName` ; `$using:` emporte une variable locale.
- `Copy-Item -ToSession` et `-FromSession` transportent des fichiers.
- Le journal `WinRM/Operational` garde les accès : 169 pour un compte authentifié, 91 pour une session ouverte, 192 pour un refus.
:::
