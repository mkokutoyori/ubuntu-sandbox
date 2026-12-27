# Partie 8 : Chiffrer ce qui a de la valeur {.part}

::: part-intro
Comptes, droits, pare-feu, routeur, journaux, domaine : tout ce que nous avons construit suppose que le pirate passe **par Windows**. Et s'il passait à côté ? Un disque se dévisse, une conversation s'écoute. Contre cela, il n'existe qu'une réponse : que ce qu'il emporte soit illisible. Dans cette partie, nous chiffrons les **disques** du serveur, puis le **site** du cabinet, et nous terminons par un exercice où l'on nous vole du matériel. Le laboratoire de départ de cette partie est `labs/31-fin-de-la-partie-7.json`.
:::

## Le disque qu'on peut emporter

Le patron revient d'un petit déjeuner entre confrères, un peu pâle. Chez l'un d'eux, on a forcé la porte du local pendant le week-end. Les voleurs ont laissé les écrans et pris une seule chose : le serveur. « Nous, on ne craint rien, n'est-ce pas ? On a mis des droits partout. »

Silence. On a mis des droits partout, oui. Regardons ce qu'ils valent.

### Ce que les droits ne protègent pas

Au chapitre 7, nous avons posé une serrure sur `C:\Compta`. Mais **qui** la fait respecter ? Windows. Notre Windows, celui qui est démarré, qui connaît les comptes et qui dit non.

Un disque posé sur la table d'un voleur n'a plus de Windows pour dire non. Il le branche sur **sa** machine, où il est administrateur, et il lit. Les droits NTFS sont toujours écrits sur le disque ; simplement, plus personne ne les applique.

::: question
Il ne connaît pourtant aucun de nos mots de passe !
:::

Il n'en a pas besoin. Un mot de passe sert à convaincre un gardien, et il a emporté le coffre en laissant le gardien sur place.

La solution s'appelle **BitLocker** : Windows chiffre le disque entier, morceau par morceau. Sans la clé, il ne reste que du bruit. Avec la clé, tout se passe comme avant, sans que les programmes ne remarquent rien.

::: info
Le vol n'est pas le cas le plus fréquent. Un disque en panne renvoyé au fabricant, un vieux serveur revendu, une clé USB oubliée dans un train : voilà par où sortent la plupart des disques. Personne n'est cambriolé, et les données partent quand même.
:::

### Installer BitLocker

Sur un poste, BitLocker est déjà là. Sur un serveur, c'est une fonctionnalité à ajouter :

{{step:ch32-absente}}

{{step:ch32-installer}}

`Restart Needed` vaut `Yes`, et `Exit Code` commence par `SuccessRest…` : installé, mais il faut redémarrer. `Install State` le confirme avec `InstallPending`, « installation en attente ». Rappelez-vous le chapitre 18 : un redémarrage se prévoit, et l'on prévient les collègues. Ici, il est à peine plus de sept heures du matin, la comptabilité n'est pas arrivée.

{{step:ch32-redemarrer}}

{{step:ch32-volumes}}

Deux volumes. `C:` est celui du système. `D:` est un second disque, livré avec le serveur, que personne n'avait encore utilisé. Aucun n'est protégé : `FullyDecrypted`, « entièrement en clair », et aucun protecteur entre les accolades.

### Une donnée à protéger

Le cabinet garde ses dossiers clos dix ans. Le patron voudrait les sortir du partage de tous les jours et les ranger sur ce second disque. Commençons par y mettre quelque chose qui mérite un coffre :

{{step:ch32-archives}}

Le fichier est en clair. Quelqu'un qui emporterait `D:` maintenant aurait la liste des clients.

### Chiffrer le disque des données

BitLocker chiffre le disque avec une clé qu'il fabrique lui-même, et qu'on ne voit jamais. Ce que nous choisissons, c'est la manière de **protéger cette clé** : c'est le mot *protecteur* que vous lisez partout.

| Protecteur | Ce qu'il faut pour ouvrir | Pour quel disque |
|------------|---------------------------|------------------|
| `Password` | un mot de passe | les données |
| `RecoveryPassword` | un nombre de 48 chiffres, en secours | tous |
| `Tpm` | la puce de sécurité de **cette** carte mère | le système |
| `TpmPin` | la puce, et un code tapé au démarrage | le système |

Pour `D:`, un mot de passe. `Read-Host -AsSecureString` le demande sans l'afficher, et il ne reste pas dans l'historique :

{{step:ch32-chiffrer-donnees}}

`EncryptionInProgress`. Le chiffrement commence, et il va durer : il faut relire et réécrire tout le disque. Pendant ce temps, on travaille normalement. Allons voir un peu plus tard :

{{step:ch32-progression}}

::: question
`ProtectionStatus` dit `Off` alors qu'une partie est déjà chiffrée ?
:::

Tant que tout n'est pas fini, Windows considère que le disque n'est pas protégé, et il a raison. Ne cochez jamais « chiffré » dans un tableau sur la foi d'une commande lancée : regardez `VolumeStatus` **et** `ProtectionStatus`.

::: info
Il existe un raccourci, `-UsedSpaceOnly`, qui ne chiffre que l'espace occupé. Sur un disque neuf, c'est parfait. Sur un disque qui a déjà servi, non : un fichier supprimé n'est pas effacé, il attend qu'on écrive par-dessus. L'espace « vide » est plein de souvenirs.
:::

### La clé de secours, avant d'en avoir besoin

Que se passe-t-il si l'on oublie le mot de passe ? Rien. C'est bien le problème : il ne se passe plus **jamais** rien avec ce disque. Il faut donc une seconde clé, et tout de suite :

{{step:ch32-secours}}

Quarante-huit chiffres, en huit groupes. Windows nous dit lui-même quoi en faire : l'enregistrer **ailleurs que sur cette machine**. Une clé de secours enregistrée sur `C:\` part avec le voleur ; enregistrée sur `D:`, elle est enfermée dans le coffre qu'elle doit ouvrir. Le second cas est arrivé à plus de gens que vous ne le croyez.

Chez Arpège, elle ira sur une feuille, dans le coffre-fort du patron, avec le nom du serveur, la lettre du disque et l'**identifiant** du protecteur, que `(Get-BitLockerVolume D:).KeyProtector` affiche. Cet identifiant n'est pas secret : c'est l'étiquette qui dira, le jour venu, quelle feuille essayer.

### Dans la peau du voleur

Laissons le chiffrement se terminer :

{{step:ch32-fini}}

`FullyEncrypted`, `On`. Que verrait maintenant quelqu'un qui brancherait ce disque chez lui ? Inutile de sortir le tournevis : `Lock-BitLocker` referme le coffre, et nous met exactement à sa place.

{{step:ch32-verrouiller}}

Le lecteur `D:` n'existe plus. Pas « accès refusé », pas « mot de passe incorrect » : pour PowerShell, il n'y a tout simplement **pas de disque**. L'ancienne invite de commandes est plus bavarde :

{{step:ch32-verrou-cmd}}

Et tout ce que l'on peut apprendre du disque tient en quelques lignes :

{{step:ch32-verrou-etat}}

`Unknown`, `Unknown`, `Unknown`. Même la taille est inconnue. Le voleur sait qu'il y a un coffre et par quels moyens il s'ouvre ; rien de ce qu'il contient. Il essaie quand même :

{{step:ch32-voleur}}

Un mauvais mot de passe, puis un nombre de secours inventé. Le second message est intéressant : il parle de **format**. Chaque groupe de six chiffres doit être divisible par 11. Ce n'est pas une protection contre le pirate, c'est une aide pour vous : si vous vous trompez d'un chiffre en recopiant la feuille, Windows vous le dit tout de suite.

Avec le bon mot de passe, en revanche :

{{step:ch32-ouvrir}}

Tout est revenu, comme si de rien n'était.

### Une clé qu'on n'a jamais essayée

Vous avez une clé de secours. En êtes-vous sûr ? Une clé que l'on n'a jamais tournée dans la serrure n'est pas une clé, c'est un espoir. Refermons, et ouvrons **avec elle** :

{{step:ch32-essai-secours}}

Dans la vraie vie, relisez-la depuis la feuille du coffre-fort, pas depuis l'écran. C'est la feuille que l'on teste.

### Chiffrer le système

Au tour de `C:`. Une question se pose alors : qui tapera le mot de passe quand le serveur redémarrera tout seul à trois heures du matin, après une mise à jour ? Personne. C'est ici qu'intervient le **TPM**, une petite puce soudée à la carte mère. Elle garde la clé, et ne la donne que si le démarrage se déroule comme d'habitude, sur **cette** machine.

La clé de secours d'abord, le TPM ensuite. Dans cet ordre, il n'existe pas un seul instant où le disque n'aurait qu'une porte :

{{step:ch32-chiffrer-systeme}}

`-SkipHardwareTest` commence le chiffrement tout de suite. Sans cette option, Windows demande un redémarrage pour vérifier d'abord que le TPM rend bien la clé ; sur un vrai serveur, dont la carte mère a sept ans, laissez-lui faire cet essai.

::: question
Si le serveur s'ouvre tout seul au démarrage, à quoi sert le chiffrement ?
:::

Tout dépend de ce que l'on vole. Le **disque seul** : illisible, la puce est restée sur la carte mère. Le **serveur entier** : il démarrera, jusqu'à l'écran de connexion, et là vous retrouvez vos comptes, vos mots de passe et votre pare-feu. Pour un serveur posé dans un couloir, on ajoute un code au démarrage (`TpmPin`) ; en échange, quelqu'un devra venir le taper à chaque redémarrage. Pour un serveur dans une pièce fermée à clé, le TPM suffit.

### Que `D:` suive tout seul

Reste `D:`. Si nous redémarrons maintenant, il sera verrouillé, et le mot de passe manquera. BitLocker peut ranger la clé de `D:` sur `C:`, puisque `C:` est chiffré :

{{step:ch32-auto-trop-tot}}

Refusé : `C:` est **en train** d'être chiffré, il ne l'est pas encore. Windows ne range pas la clé du coffre dans un tiroir ouvert. Patientons :

{{step:ch32-auto}}

Et vérifions la seule chose qui compte, un vrai redémarrage :

{{step:ch32-second-redemarrage}}

{{step:ch32-apres}}

Les deux disques sont chiffrés, `D:` s'est ouvert tout seul (`AutoUnlock Enabled` vaut `True`), et le fichier est là.

### Avant de toucher au matériel

Le TPM refuse de donner la clé si le démarrage change. C'est sa qualité, et c'est aussi ce qui vous réveillera après une mise à jour du BIOS : le serveur affichera un écran bleu demandant les 48 chiffres. Pour éviter cela, on **suspend** la protection le temps de l'opération :

{{step:ch32-suspendre}}

Le disque reste chiffré, mais la clé est posée à côté de la serrure. `1 reboots left` : au prochain redémarrage, la protection revient d'elle-même.

{{step:ch32-reprise-redemarrage}}

{{step:ch32-reprise}}

::: warning
Suspendu n'est pas chiffré. Un disque suspendu « juste pour cinq minutes » et oublié se lit comme un livre. C'est pourquoi l'on compte les redémarrages, plutôt que de se promettre d'y penser.
:::

### Ce que le journal en a retenu

Chaque protecteur ajouté ou retiré laisse une trace :

{{step:ch32-journal}}

L'événement **775** signale un protecteur créé, le **776** un protecteur retiré. Si un 776 apparaît un jour où personne n'a touché à BitLocker, posez des questions : c'est ce que fait un rançongiciel qui veut être seul à posséder la clé.

### Ce que BitLocker ne fait pas

Soyons honnêtes avec le patron. BitLocker protège un disque **éteint** ou **emporté**. Tant que le serveur tourne, le disque est ouvert, et :

- Marie et Sophie lisent `Compta` comme avant, et c'est voulu ;
- un pirate qui vole leur mot de passe aussi ;
- un rançongiciel chiffre par-dessus sans rien remarquer ;
- une copie envoyée sur la sauvegarde y arrive **en clair** : le disque de `SRV-SAUVEGARDE` mérite la même attention.

Autrement dit, BitLocker ne remplace rien de ce que nous avons fait avant. Il ferme la seule porte que ces chapitres ne pouvaient pas fermer.

{{step:ch32-bilan}}

Deux lignes, deux `On`. Le patron peut retourner petit-déjeuner.

### À vous de jouer

**1. Verrouillé, puis redémarré.** Vous verrouillez `D:`, puis vous redémarrez le serveur sans taper le moindre mot de passe. Au retour, `D:` sera-t-il ouvert ou fermé ? Écrivez votre réponse, et surtout votre **pourquoi**.

**2. La pire perte.** Listez les protecteurs des deux disques. Pour chacun des accidents suivants, dites si les données de `C:` et de `D:` sont encore lisibles, et avec quoi : la carte mère grille ; quelqu'un oublie le mot de passe de `D:` ; la feuille des clés de secours brûle ; la feuille brûle **et** la carte mère grille.

### Correction

**1. Verrouillé, puis redémarré.**

{{step:ch32-exo-verrou}}

{{step:ch32-exo-reveil}}

Ouvert ! `Lock-BitLocker` ne ferme que jusqu'au prochain démarrage. `AutoUnlockEnabled` vaut `True` : la clé de `D:` est rangée sur `C:`, et dès que `C:` s'ouvre, grâce à la puce TPM, il ouvre `D:` à son tour. L'un tient la main de l'autre.

Si vous avez répondu « fermé », vous comptiez sur le verrou pour protéger `D:` d'un voleur qui emporterait le serveur **entier**. Il ne le fait pas. Ce qui le protège encore, à ce moment-là, c'est l'écran de connexion de Windows, donc nos mots de passe.

**2. La pire perte.**

{{step:ch32-exo-protecteurs}}

| Accident | `C:` | `D:` |
|----------|------|------|
| la carte mère grille, et la puce avec elle | clé de secours | mot de passe ou clé de secours |
| mot de passe de `D:` oublié | rien ne change | ouverture automatique, ou clé de secours |
| la feuille des clés brûle | la puce ouvre toujours | mot de passe ou ouverture automatique |
| la feuille brûle **et** la carte mère grille | **perdu** | le mot de passe, si quelqu'un s'en souvient |

Un protecteur est une clé de plus, et **une** suffit. Le danger n'est donc pas d'en perdre une, c'est de ne pas s'en apercevoir. Le jour où la feuille brûle, on en imprime une neuve le jour même, tant que la puce répond encore. Et si vous avez pensé « de toute façon, il y a la sauvegarde », gardez cette idée : elle a son propre chapitre.

::: summary
- Les droits NTFS sont appliqués par Windows. Un disque branché ailleurs n'a plus de gardien : seul le **chiffrement** le protège.
- `Install-WindowsFeature BitLocker`, puis un redémarrage. `Get-BitLockerVolume` montre l'état : on veut `FullyEncrypted` **et** `On`.
- Un **protecteur** est un moyen d'obtenir la clé : `Password` pour les données, `Tpm` pour le système, `RecoveryPassword` pour le jour où tout le reste échoue.
- La clé de secours se crée tout de suite, se range **hors de la machine**, et s'**essaie**.
- `Enable-BitLockerAutoUnlock` ouvre un disque de données au démarrage, à condition que `C:` soit chiffré.
- `Suspend-BitLocker -RebootCount 1` avant une mise à jour du BIOS.
- BitLocker protège contre le vol du disque, pas contre le vol d'un mot de passe.
:::
