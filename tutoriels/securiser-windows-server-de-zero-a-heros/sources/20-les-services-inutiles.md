## Les services inutiles

Le serveur est à jour, son antivirus est réveillé. Il reste un défaut plus discret : il en fait trop. Il cherche des manettes Bluetooth dans une salle sans fenêtre, il télécharge des cartes routières pour un ordinateur qui ne bouge jamais, et il attend depuis des années qu'on lui demande d'imprimer.

Un programme qui tourne occupe de la mémoire, ce qui n'est pas bien grave. Mais il a aussi des failles, comme tous les programmes, et cela l'est davantage. La mise à jour bouche le trou une fois qu'il est connu. **Arrêter ce qui ne sert pas** bouche aussi ceux que personne n'a encore trouvés.

### Qu'est-ce qu'un service ?

Un **service** est un programme qui tourne sans fenêtre et sans attendre qu'on ouvre une session. Celui qui partage les fichiers répond à Marie à 7 heures du matin, alors que personne n'est devant le serveur. Combien en avons-nous ?

{{step:ch20-compter}}

Une cinquantaine de programmes au travail, sur une machine où personne n'est assis. Vous en connaissez une dizaine. Prenons-en un que nous n'avons jamais croisé :

{{step:ch20-spouleur}}

Quatre lignes méritent votre attention :

| Ligne | Question |
|-------|----------|
| `Status` | tourne-t-il **en ce moment** ? |
| `StartType` | que fera-t-il **au prochain démarrage** ? |
| `UserName` | avec les droits de **qui** ? |
| `BinaryPathName` | quel **programme** se cache derrière ? |

Les deux premières se confondent facilement. Elles sont pourtant indépendantes, comme la lampe et la minuterie : on peut éteindre la lampe ce soir et la voir se rallumer demain matin. `StartType` peut valoir :

- `Automatic` : démarre avec Windows ;
- `Manual` : démarre si quelqu'un, ou un autre service, le demande ;
- `Disabled` : ne démarre pas, même si on le demande.

### Au nom de qui ?

Un programme lancé par Marie a les droits de Marie. Mais un service, personne ne l'a lancé. Il lui faut quand même un compte :

{{step:ch20-comptes}}

Windows possède trois comptes prévus pour cela, sans mot de passe à retenir ni session à ouvrir :

| Compte | Sur la machine | Sur le réseau |
|--------|----------------|---------------|
| `LocalSystem` | tout, plus qu'un administrateur | se présente comme l'ordinateur |
| `NetworkService` | à peu près un utilisateur ordinaire | se présente comme l'ordinateur |
| `LocalService` | à peu près un utilisateur ordinaire | anonyme |

`LocalSystem` est l'ancien nom de `NT AUTHORITY\SYSTEM`, que nous avons rencontré plusieurs fois. Plus de la moitié de nos services tournent sous ce compte. Celui qui trouve une faille dans l'un d'eux ne gagne pas les droits d'un employé : il gagne la machine.

### L'histoire du spouleur

Le `Spooler` (« spouleur » en français) range les documents dans la file d'attente de l'imprimante. Il existe depuis les années 1990, il démarre avec Windows, et il tourne en `LocalSystem`.

En juin 2021, des chercheurs publient par erreur la recette d'une faille de ce service. On la baptise **PrintNightmare**, le cauchemar de l'impression. N'importe quel utilisateur, même le stagiaire, pouvait demander au spouleur d'installer un pilote d'imprimante. Le pilote était un programme à lui, et le spouleur l'exécutait avec ses propres droits. Le tour était joué, y compris **à travers le réseau**.

Pendant les jours qui ont précédé le correctif, le conseil tenait en une phrase : arrêtez le spouleur partout où l'on n'imprime pas. Ceux qui l'avaient fait des mois plus tôt ont lu la nouvelle en buvant leur café.

Personne n'imprime depuis `SRV-ARPEGE`. Il n'a même pas d'imprimante.

### Avant de couper

::: question
Alors on coupe tout ce qu'on ne connaît pas ?
:::

Surtout pas. Essayons d'arrêter un service dont le nom ne dit rien :

{{step:ch20-dependances}}

Dix-sept services s'appuient sur celui-là. Windows nous retient, et il précise comment lui forcer la main. Le jour où vous lirez « use the Force flag », demandez-vous d'abord ce que ces dix-sept-là font pour vous.

Le spouleur, lui, ne porte personne : zéro dépendant.

La règle tient en trois temps :

1. **chercher** à quoi sert le service, dans sa description puis dans la documentation de Microsoft ;
2. **noter** l'état actuel, pour savoir revenir en arrière ;
3. **couper**, puis vérifier que tout le monde travaille encore.

Le deuxième temps ne coûte rien, et c'est toujours lui qu'on oublie :

{{step:ch20-avant}}

`Export-Csv` range le tableau dans un fichier, `Import-Csv` le relit. Nous venons de prendre la photo du serveur avant travaux.

### Couper le spouleur

{{step:ch20-arreter}}

`Stop-Service` éteint la lampe, `Set-Service -StartupType Disabled` débranche la minuterie. Il faut **les deux** : le premier seul ne tient que jusqu'au redémarrage, le second seul laisse tourner le programme jusque-là. La dernière commande vérifie qu'on ne peut plus le rallumer par mégarde.

Le journal système garde la trace de chaque geste :

{{step:ch20-trace}}

L'événement **7036** note qu'un service a changé d'état, le **7040** qu'on a changé son mode de démarrage. Le jour où vous en trouverez un que vous n'avez pas fait, posez des questions. Couper l'antivirus ou la journalisation est l'un des premiers gestes d'un intrus.

### Et les autres ?

Microsoft a publié une liste de tous les services de Windows Server, avec un avis pour chacun :

| Avis | Ce qu'il faut en comprendre |
|------|-----------------------------|
| *Should be disabled* | à couper ; sur Server 2022, c'est déjà fait |
| *OK to disable* | à couper si vous n'en avez pas l'usage |
| *Do not disable* | n'y touchez pas |
| *No guidance* | Microsoft ne s'engage pas ; dans le doute, laissez |

Cherchez « disabling system services Windows Server » pour la trouver. Voici ceux de la deuxième catégorie dont un serveur de fichiers n'a que faire :

{{step:ch20-candidats}}

Du son, du Bluetooth, de la géolocalisation, des cartes, des notifications… C'est l'héritage de Windows pour particuliers. La plupart dormaient déjà. Un service en `Manual` peut pourtant être réveillé par un programme ; en `Disabled`, il ne le peut plus.

{{step:ch20-desactiver}}

`Set-Service` et `Stop-Service` acceptent des objets par le pipeline : douze services d'un coup, sans une boucle.

::: warning
Une liste trouvée dans un livre, celui-ci compris, n'est pas faite pour **votre** serveur. `SharedAccess` partage une connexion Internet : inutile ici, indispensable sur la machine qui s'en sert. Relisez chaque nom avant de valider.
:::

### Vérifier, et savoir revenir

Troisième temps : le serveur fait-il toujours son travail ? Nous avons un inventaire des ports depuis le chapitre 16, profitons-en :

{{step:ch20-ports}}

Une seule ligne, et la flèche pointe vers la photo : `spoolsv` y était, et n'y est plus. C'est le programme du spouleur, celui qui tenait le 49668, l'un des six numéros étranges du chapitre 15. Un service arrêté, une porte de moins, sans toucher au pare-feu : voilà la surface d'attaque qui rétrécit. Toutes les autres portes sont à leur place. Et le partage de Marie ?

{{step:ch20-partage}}

Tout va bien. Un peu plus tard, pourtant, le technicien se plaint : quand il branche une clé USB sur le serveur, Windows ne lui propose plus rien. C'était le travail de `ShellHWDetection`. Vous pourriez lui répondre qu'on ne branche pas de clé USB sur un serveur. Vous pouvez aussi montrer que vous avez pris une photo :

{{step:ch20-retour}}

On relit la photo, on garde la ligne qui nous intéresse, et on rend au service l'état qu'il avait. Pas besoin de se souvenir, ni de deviner.

### Le programme du fournisseur

Tous les services ne viennent pas de Microsoft. Un fournisseur propose au cabinet un logiciel qui copie les dossiers la nuit. Sa notice demande de créer un service. Nous n'avons pas ce programme sous la main ; `snmptrap.exe`, un vrai service livré avec Windows, jouera son rôle pour la démonstration.

L'installateur a bien fait les choses : il a protégé son dossier, où les utilisateurs ne peuvent que lire.

{{step:ch20-installer}}

Le service tourne, en `SYSTEM`, depuis `C:\Outils Cabinet\copie nuit\copie.exe`. Lisez bien ce chemin. Quelque chose y manque.

Julien, qui a découvert le mot « pirate » le mois dernier, a une session sur le serveur et un après-midi devant lui. Il voudrait que son programme à lui s'exécute à la place du vrai :

{{step:ch20-julien}}

Remplacer le programme : refusé. Déposer un fichier à la racine du disque : refusé. Déposer un `copie.exe` un étage plus haut, dans `C:\Outils Cabinet` : **accepté**. Redémarrer le service pour en profiter : refusé. Il n'en a pas besoin. Il suffit d'attendre que quelqu'un redémarre le serveur, et ce quelqu'un, c'est vous.

{{step:ch20-redemarrer}}

{{step:ch20-prise}}

Le service `CopieNuit` a démarré le programme **de Julien**, avec les droits de **SYSTEM**.

::: question
Mais le chemin du service est toujours le bon ! Comment Windows a-t-il pu se tromper de fichier ?
:::

Le chemin contient des espaces, et rien ne dit où il s'arrête. `Cabinet\copie nuit\copie.exe` pourrait être la suite du nom, ou bien l'argument d'un programme nommé `C:\Outils`. Windows essaie donc, dans l'ordre :

1. `C:\Outils.exe`
2. `C:\Outils Cabinet\copie.exe`
3. `C:\Outils Cabinet\copie nuit\copie.exe`

Il prend le **premier qui existe**. C'est le même malentendu qu'avec « Vends lit pour enfant en bois » : sans ponctuation, chacun coupe la phrase où il veut. La ponctuation, ici, ce sont les guillemets.

### Boucher le trou

Commençons par chercher tous les services dans ce cas : un chemin sans guillemets, avec un espace avant `.exe`.

{{step:ch20-chercher}}

Il n'y en a qu'un, le nôtre. Les services de Microsoft dont le chemin contient un espace ont tous leurs guillemets. Ceux des éditeurs, beaucoup moins souvent : gardez cette commande, elle vous servira. Réparons :

{{step:ch20-reparer}}

Attention à la syntaxe de `sc.exe`, qui date d'un autre siècle : l'espace **après** `binPath=` est obligatoire. Et sous PowerShell, les apostrophes autour préservent les guillemets.

Débarrassons-nous ensuite de l'intrus :

{{step:ch20-intrus}}

Windows refuse d'effacer un programme en train de tourner. On arrête le service, on efface, on redémarre, et cette fois c'est le bon.

Est-ce fini ? Non. Les guillemets ont fermé **ce** passage, mais Julien peut toujours écrire dans `C:\Outils Cabinet`. Un dossier créé à la racine de `C:` donne par défaut aux utilisateurs connectés le droit d'y modifier. C'est ce droit, le vrai défaut.

{{step:ch20-dossier}}

::: info
C'est pour cette raison que les programmes s'installent dans `C:\Program Files` : les utilisateurs n'y ont que la lecture. Un logiciel qui tient à s'installer dans `C:\MonLogiciel` se fait remarquer dès le premier jour.
:::

### Moins de droits

Dernière question : pourquoi une copie de fichiers aurait-elle tous les pouvoirs sur la machine ? Parce que `LocalSystem` est la valeur par défaut, et que personne n'a demandé mieux.

{{step:ch20-compte}}

Le même programme, un compte bien plus petit. Si Julien trouve un jour une autre faille, il n'y gagnera presque rien. En vrai, il faudrait donner à ce compte le droit de lire les dossiers à copier, et l'éditeur devrait vous dire lesquels. S'il répond « mettez administrateur, ça marche », vous savez ce que vaut son logiciel.

### Le journal des arrivées

{{step:ch20-installes}}

L'événement **7045** est écrit chaque fois qu'un service est créé, avec son nom, son programme et son compte. Nous reconnaissons celui du fournisseur, et celui de WSUS, que nous avons installé au chapitre 18. Un 7045 que vous ne reconnaissez pas est l'une des alertes les plus sérieuses du journal : créer un service est le moyen le plus simple de revenir à chaque démarrage, avec tous les droits.

### Désinstaller plutôt que désactiver

Après réflexion, le cabinet ne gardera pas ce logiciel : nous fabriquerons nous-mêmes les copies, au chapitre 35. Que faire de `CopieNuit` ? Le mettre en `Disabled` serait dommage : un programme qui reste sur le disque vieillit sans mises à jour, et quelqu'un le rallumera. La désactivation convient aux services **de Windows**, qu'on ne peut pas retirer. Les autres, on les enlève :

{{step:ch20-desinstaller}}

Et l'inventaire, pour finir. Comparons la photo d'avant et celle d'après. Une porte a disparu : nous refaisons aussi la liste des ports, sinon elle nous réclamerait `spoolsv` à chaque contrôle :

{{step:ch20-inventaire}}

Douze services de moins, tous choisis, et `services.csv` rejoint `regles.txt` et un `ports.txt` remis à jour dans `C:\Administration`. Le jour où un service apparaîtra, vous le saurez en une commande.

### À vous de jouer

**1. Le service au nom bizarre.** Dans la liste, un collègue remarque `LanmanServer`. « LAN Man, ça date des années 1980, ça doit être un vieux truc. Je l'arrête ? » Trouvez à quoi il sert, puis prédisez : qui va vous téléphoner en premier ? Le soir, quand le cabinet est vide, faites l'essai, et remettez tout en marche.

**2. Le chemin du fax.** Un logiciel de télécopie s'est installé dans `C:\Program Files\Outil Fax`, un dossier où les utilisateurs ne peuvent pas écrire. Pour jouer l'installateur :

{{step:ch20-exo-installateur}}

Ce service a pourtant le même défaut que celui de la copie de nuit. Faites comme si vous ne connaissiez pas son nom : retrouvez-le, corrigez-le, puis supprimez-le, puisque plus personne n'envoie de fax. Est-ce aussi grave que tout à l'heure ?

### Correction

**1. Le service au nom bizarre.** Son nom est vieux, mais sa description est claire :

{{step:ch20-exo-serveur}}

C'est le partage de fichiers. Marie serait la première à vous appeler :

{{step:ch20-exo-marie}}

Remettons-le en marche tout de suite, et vérifions :

{{step:ch20-exo-relancer}}

Le service tourne, il démarre toujours avec Windows, la liste des ports est la même qu'avant, et les partages sont revenus tout seuls. L'erreur était de juger un service sur son nom. Chez Microsoft, les vieux noms cachent souvent les services les plus utiles, justement parce que personne n'ose plus y toucher.

**2. Le chemin du fax.** Notre recherche le trouve, et la même correction s'applique. Comme personne n'envoie plus de fax, nous l'avons ensuite supprimé :

{{step:ch20-exo-telecopie}}

Était-ce aussi grave ? Pas aujourd'hui. Windows essaierait `C:\Program.exe`, puis `C:\Program Files\Outil.exe`, et Julien ne peut écrire ni à la racine du disque, ni dans `Program Files`. Il faut **deux** défauts pour faire une brèche : un chemin ambigu et un dossier ouvert.

On corrige quand même. Un droit de trop, ajouté dans deux ans pour « dépanner » un logiciel, et le premier défaut attendait déjà le second.

::: summary
- Un **service** tourne sans session ouverte. `Status` dit ce qu'il fait maintenant, `StartType` ce qu'il fera au démarrage.
- `LocalSystem` peut tout. Un service qui n'en a pas besoin doit tourner en `LocalService` ou en `NetworkService`.
- Pour couper : `Stop-Service` **et** `Set-Service -StartupType Disabled`. Le spouleur d'abord, si personne n'imprime.
- Avant de couper : chercher à quoi il sert, regarder qui en dépend, **exporter l'état actuel**.
- Un chemin de service avec des espaces et **sans guillemets** laisse Windows essayer d'autres programmes. On le corrige avec `sc.exe config … binPath=`, et on ferme le dossier en écriture.
- Un service de Windows se désactive, un logiciel dont on ne veut plus se **désinstalle**.
- À surveiller : **7036** (état), **7040** (mode de démarrage), et surtout **7045** (nouveau service).
:::
