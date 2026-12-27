# Partie 5 : Le deuxième rempart {.part}

::: part-intro
Notre serveur a des comptes propres, des partages bien gardés, un pare-feu, des correctifs et un antivirus. Tout cela tient pourtant sur des réglages que nous avons changés un par un, sans jamais regarder où Windows les range. Dans cette partie, nous descendons d'un étage pour ouvrir le **registre**, là où tout est écrit, y compris ce qu'un intrus aimerait y ajouter. Puis nous sortons du serveur pour lui donner un second rempart : le **routeur**, qui voit passer tout ce qui arrive avant lui. Le laboratoire de départ de cette partie est `labs/21-fin-de-la-partie-4.json`.
:::

## Le registre

Depuis le début de ce cours, nous avons déjà touché au registre bien des fois, en recopiant de longs chemins qui commencent par `HKLM:`. Il est temps de s'arrêter devant cette porte et de regarder ce qu'il y a derrière.

Beaucoup de gens ont peur du registre. Ils ont un peu raison : on peut y rendre un serveur muet en une ligne. Ils ont un peu tort aussi : c'est une armoire à tiroirs, avec des étiquettes. Rien de plus.

### Une armoire à cinq tiroirs

PowerShell montre le registre comme un disque. On s'y promène donc avec les commandes que vous connaissez déjà :

{{step:ch22-ruches}}

Deux lecteurs, et cinq grands tiroirs dans le second. Un peu de vocabulaire :

| Mot | Ce que c'est | L'équivalent sur un disque |
|-----|--------------|----------------------------|
| **ruche** (*hive*) | une grande branche, rangée dans son propre fichier | un disque |
| **clé** | un tiroir, qui peut en contenir d'autres | un dossier |
| **valeur** | un réglage, avec un nom, un type et un contenu | un fichier |

`HKLM` (*HKEY_LOCAL_MACHINE*) contient les réglages de la **machine**, valables pour tout le monde. `HKCU` (*HKEY_CURRENT_USER*) contient ceux de la **personne connectée** : chacun voit la sienne.

::: info
Vous reconnaissez `SAM` et `SECURITY` ? Le premier garde les empreintes des mots de passe des comptes locaux. Même `Administrator` n'y entre pas : seul `SYSTEM` peut. C'est la raison pour laquelle un voleur de mots de passe cherche toujours à devenir `SYSTEM`.
:::

### Lire une valeur

Quelle version de Windows avons-nous ? Le registre le sait. Demandons-le-lui de deux façons :

{{step:ch22-lire}}

`Get-ItemProperty` est la façon PowerShell, `reg query` est la vieille commande, qui marche partout. Elles lisent la même armoire. La seconde a un avantage : elle affiche le **type** de la valeur, ici `REG_SZ`. Nous allons voir que ce n'est pas un détail.

### Écrire, et le piège du type

Entraînons-nous dans un tiroir à nous, où nous ne pouvons rien casser :

{{step:ch22-creer}}

Une clé, puis deux valeurs. `-Type DWord` demande un nombre. Voici les types que vous croiserez :

| Dans PowerShell | Dans `reg` | Pour quoi |
|-----------------|------------|-----------|
| `String` | `REG_SZ` | du texte |
| `ExpandString` | `REG_EXPAND_SZ` | du texte avec des variables, comme `%SystemRoot%` |
| `DWord` | `REG_DWORD` | un nombre ; presque tous les « oui / non » |
| `QWord` | `REG_QWORD` | un très grand nombre |
| `MultiString` | `REG_MULTI_SZ` | plusieurs lignes de texte |
| `Binary` | `REG_BINARY` | des octets bruts |

Oublions exprès le type, puis trompons-nous franchement :

{{step:ch22-type}}

Regardez `Jours`. Nous voulions le nombre 7, nous avons écrit le **texte** « 7 ». `Get-ItemProperty` afficherait la même chose dans les deux cas ! Mais un programme qui attend un nombre lit autre chose, ou ne lit rien du tout. C'est l'erreur la plus fréquente avec le registre : le réglage est là, bien orthographié, et il ne fait **rien**.

La suite est plus sournoise. Avec `-Type DWord`, « deux heures » est refusé : ce n'est pas un nombre, on nous le dit. **Sans** `-Type`, la même bêtise passe sans un mot, et `Heure` est devenue du texte. Le nombre d'avant est perdu. La dernière commande le remet.

::: remember
Pour un réglage « oui / non », écrivez toujours `-Type DWord`, et vérifiez avec `reg query`, qui montre le type.
:::

### Exporter avant de toucher

Voici la règle d'or du registre : **avant de modifier une clé, on l'exporte**.

{{step:ch22-exporter}}

Un fichier `.reg` est un simple texte. On peut le lire, le ranger, le comparer. Remarquez que le nombre 2 y est écrit `dword:00000002`, en **hexadécimal** : une façon de compter avec seize chiffres, de `0` à `9` puis de `a` à `f`. Windows l'annonce souvent par un `0x`, comme dans les codes d'erreur que vous croisez depuis le chapitre 6.

Faisons maintenant deux bêtises, et revenons en arrière :

{{step:ch22-importer}}

`Heure` est revenue à 2. Mais `Essai` est toujours là !

::: question
L'importation n'a pas tout remis comme avant ?
:::

Non, et c'est bon à savoir **avant** d'en avoir besoin. `reg import` réécrit les valeurs qui se trouvent dans le fichier. Il ne supprime pas celles qui n'y sont pas. Une valeur ajoutée depuis l'export doit être retirée à la main, ce que fait la dernière ligne.

### Un réglage ou une stratégie ?

Le même sujet apparaît souvent à **deux** endroits du registre. Voyez le Bureau à distance :

{{step:ch22-reglage}}

`fDenyTSConnections` se lit « refuser les connexions au Bureau à distance ». Dans la clé du service, il vaut 0 : on ne refuse pas. Nous n'y avons pas touché. Nous avons seulement ajouté une valeur du même nom sous `SOFTWARE\Policies`. Depuis `PC-ADMIN` :

{{step:ch22-reglage-poste}}

Fermé ! Le réglage dit « ouvert », la **stratégie** dit « fermé », et c'est elle qui gagne. Un réglage, c'est ce que l'on a choisi sur cette machine. Une stratégie, c'est ce que l'entreprise a décidé pour elle.

Cela explique bien des après-midi perdus : on change dix fois un réglage, rien ne bouge, parce qu'une stratégie décide au-dessus. Le réflexe est donc de regarder du côté de `Policies` :

{{step:ch22-strategie}}

Vous retrouvez nos vieilles connaissances : l'adresse de WSUS (chapitre 18), la fermeture de LLMNR (chapitre 15), la durée des sessions inactives (chapitre 12). Nous avons retiré l'interdiction :

{{step:ch22-strategie-poste}}

### Qui a le droit d'écrire ici ?

Une clé a une liste de droits, exactement comme un dossier au chapitre 7 :

{{step:ch22-droits}}

Les administrateurs peuvent tout. Les utilisateurs ont `ReadKey` : lire, et c'est tout. `IsInherited` à `True` signifie que ces droits viennent de la clé du dessus. Ouvrons une console dans la session de Julien, sur le serveur, et vérifions. L'invite le dit : c'est bien lui qui tape.

{{step:ch22-julien}}

Il lit la valeur, il ne peut pas la changer. En revanche, sa troisième commande passe sans un mot : dans **sa** ruche `HKCU`, il est chez lui.

Maintenant, une histoire vraie. Un logiciel de paie refuse de démarrer pour les utilisateurs. Le support répond au téléphone : « donnez le contrôle total à tout le monde sur notre clé, ça marchera ». On le fait, ça marche, on oublie.

{{step:ch22-ouvrir}}

Quelques mois plus tard, toujours dans la session de Julien :

{{step:ch22-julien-gagne}}

Un programme de sauvegarde qui lirait cette adresse enverrait désormais ses copies chez le pirate. Personne n'a volé de mot de passe ni contourné le pare-feu : la porte était ouverte de l'intérieur. Refermons-la et remettons la bonne adresse, grâce à notre export :

{{step:ch22-refermer}}

::: warning
« Donnez le contrôle total à tout le monde » n'est jamais une bonne réponse, ni sur un dossier, ni sur une clé. Si un programme doit écrire quelque part, on ouvre **cette** clé, à **ce** groupe, avec le droit `SetValue`, rien de plus.
:::

### Les réglages qui comptent vraiment

Sur Internet, vous trouverez des listes de deux cents clés à changer « pour sécuriser Windows ». Beaucoup ne servent plus à rien depuis des années. En voici quatre qui comptent, et que nous pouvons **vérifier**.

#### Refuser les réponses d'un autre siècle

Quand Sophie ouvre le partage, son mot de passe ne voyage pas. Le serveur envoie une question, son poste y répond avec un calcul fait à partir du mot de passe. Ce dialogue s'appelle **NTLM**, et il en existe deux versions. La première date des années 1990 : qui capture une seule réponse peut retrouver de quoi se connecter en quelques heures. Le serveur l'accepte-t-il encore ? Demandons à `smbclient` de faire comme en 1996 :

{{step:ch22-ntlm1}}

Il l'accepte ! Et il l'a noté dans son journal :

{{step:ch22-ntlm1-trace}}

`Package Name : NTLM V1`. Cherchez cette ligne dans vos journaux **avant** de couper : elle vous donne le nom et l'adresse des appareils anciens, souvent un copieur ou un disque réseau, qu'il faudra mettre à jour. Chez nous, il n'y en a pas. Coupons :

{{step:ch22-ntlm2}}

Le 5 est le niveau le plus strict : « n'envoyer que la version 2, refuser toutes les autres ».

{{step:ch22-ntlm2-essai}}

La vieille méthode est refusée, avec le bon mot de passe pourtant. La nouvelle passe. C'est exactement ce que nous voulions.

#### Fermer les vieux chiffrements

L'administration à distance du chapitre 14 passe par TLS, le même chiffrement que les sites web. Lui aussi a ses vieilles versions. `curl` sait se faire passer pour un ancêtre : `--tlsv1.0` et `--tls-max 1.1` bornent les versions qu'il propose, et `SECLEVEL=0` lui permet d'oublier ses propres exigences, car lui aussi refuse ces vieilleries par défaut :

{{step:ch22-tls-avant}}

TLS 1.1 date de 2006, et il est officiellement abandonné depuis 2021. Windows Server 2022 l'accepte encore, pour ne fâcher personne. Ces versions se règlent dans des clés qui n'existent pas : c'est à nous de les créer. Une boucle évite de tout écrire deux fois :

{{step:ch22-tls}}

{{step:ch22-tls-apres}}

La première tentative reçoit `alert protocol version` : le serveur refuse la version, avant même de parler de mot de passe. La seconde, sans contrainte, négocie TLS 1.3, la version la plus récente.

::: info
Sur un vrai serveur, prévoyez un redémarrage après avoir touché à `SCHANNEL` : les programmes déjà lancés gardent souvent les anciens réglages. Cela tombe bien, nous avons justement un redémarrage à faire.
:::

#### Protéger la mémoire des mots de passe

Le programme `lsass.exe` vérifie les mots de passe et garde en mémoire de quoi ne pas les redemander sans cesse. C'est donc la première chose qu'un pirate devenu administrateur essaie de lire. Deux réglages le concernent :

{{step:ch22-lsass}}

- `UseLogonCredential` décide si Windows garde les mots de passe **en clair**. Chez nous, la valeur est **absente**, et c'est la bonne réponse : depuis Windows Server 2012 R2, « absente » veut dire non. Si un jour vous la trouvez à 1, quelqu'un l'y a mise, et ce n'était pas pour vous rendre service ;
- `RunAsPPL` fait de `lsass` un **processus protégé** : un programme ordinaire ne peut plus lire sa mémoire, même lancé par un administrateur. Il faut redémarrer.

Le journal confirme la protection au démarrage :

{{step:ch22-lsass-apres}}

#### Retrouver ce que nous avions déjà fait

{{step:ch22-smb}}

Surprise : la signature SMB du chapitre 8 est là. `Set-SmbServerConfiguration` n'a rien fait d'autre que d'écrire cette valeur. La plupart des commandes de ce cours finissent dans le registre, et c'est une bonne nouvelle : quand une commande existe, préférez-la. Elle connaît le bon nom, le bon type et la bonne clé.

### Là où les intrus s'installent

Un intrus a réussi à lancer un programme sur le serveur. Demain, on redémarre : son programme est perdu. Il lui faut donc un moyen de **revenir**. Au chapitre 21, le cousin avait installé un service. Il existe plus discret : les clés `Run` et `RunOnce`.

- Ce qui est écrit dans `Run` démarre à **chaque** ouverture de session.
- Ce qui est écrit dans `RunOnce` démarre **une fois**, puis Windows efface la ligne.

Jouons l'intrus :

{{step:ch22-run}}

Rien ne se passe. Personne n'a ouvert de session depuis. Puis, le lendemain, le technicien se connecte depuis `PC-ADMIN` pour tout autre chose :

{{step:ch22-run-technicien}}

Lisez la fin : `assistant` tourne, avec **le compte du technicien**. L'intrus n'a pas eu besoin de son mot de passe, il a attendu que le technicien lance le programme pour lui. Et la commande de `RunOnce` a écrit « adm-tech » dans un fichier : elle aurait pu faire bien pire.

Julien pourrait-il en faire autant ? Retour dans sa session :

{{step:ch22-run-julien}}

Dans la clé de la machine, non. Dans la sienne, oui, mais le programme ne démarrerait que pour lui. Un pirate qui a volé une session ordinaire s'en contente souvent.

Faisons l'inventaire :

{{step:ch22-inventaire}}

`Win32_StartupCommand` liste ce qui démarre tout seul, avec l'emplacement. `User : Public` veut dire « tout le monde ». Notez l'absence de `Bienvenue` : `RunOnce` a effacé la trace en l'exécutant. Une clé `RunOnce` vide ne prouve donc pas qu'il ne s'est rien passé.

Nettoyons, et apprenons à notre contrôle du matin à regarder là aussi :

{{step:ch22-nettoyer}}

Une ligne de plus dans `controle.txt`, qui doit rester vide.

::: question
Il n'y a que ces deux clés ?
:::

Hélas non : les services, les tâches planifiées, le dossier « Démarrage »… Microsoft offre un outil gratuit, *Autoruns*, qui les passe tous en revue. Mais ces deux-là, les services et les tâches couvrent la grande majorité des cas, et vous savez désormais lister les quatre.

### Ranger avant de partir

Gardons une copie des clés que nous avons réglées, et retirons notre tiroir d'exercice :

{{step:ch22-ranger}}

Le jour où quelqu'un aura « nettoyé le registre » avec un logiciel miracle, `reg import` remettra nos réglages en place en deux lignes. Et vous direz à ce quelqu'un qu'un registre ne se nettoie pas : il se règle.

Notre serveur est maintenant bien fermé. Mais tout ce que nous avons fait se passe **sur lui**. S'il tombe, il n'y a plus rien derrière. Au prochain chapitre, nous allons donc placer un garde devant.

### À vous de jouer

**1. Le retour du fichier `.reg`.** Dans une clé d'essai, on écrit `Pain` à 1 et `Lait` à 2, puis on exporte. Ensuite, on change `Pain` en 12, on supprime `Lait`, et on ajoute `Biere` à 6 :

{{step:ch22-exo-prediction}}

On importe maintenant le fichier. Que contiendra la clé ? Écrivez les trois valeurs avant de regarder.

**2. Trente minutes, ou presque.** Un collègue trouve notre `MaxIdleTime` illisible. « Un million huit cent mille, qui peut comprendre ça ? » Il le remplace par quelque chose de plus humain :

{{step:ch22-exo-collegue}}

Pourquoi n'a-t-il reçu aucune erreur ? La limite s'applique-t-elle encore ? Réparez sans avoir à ressortir la calculatrice.

### Correction

**1. Le retour du fichier `.reg`.**

{{step:ch22-exo-retour}}

`Pain` est revenu à 1, `Lait` est ressuscité, et `Biere` est restée. L'importation **écrit** ce que contient le fichier, elle ne retire rien. Si vous aviez parié sur la disparition de la bière, vous pensiez à une photo que l'on remet en place. C'est plutôt une liste de courses : ce qui n'est pas dessus reste dans le frigo.

La clé et le fichier sont partis à la poubelle : ils n'avaient pas d'autre but.

**2. Trente minutes, ou presque.** Le registre range ce qu'on lui donne. « 30 minutes » est un texte tout à fait correct, donc `REG_SZ`, donc aucune erreur. Mais le Bureau à distance attend un **nombre**. Il trouve du texte, il l'ignore, et les sessions oubliées ne se ferment plus. Rien ne vous préviendra : seul `reg query` montre le type, et sa ligne détonne à côté de `MaxDisconnectionTime`.

{{step:ch22-exo-type}}

Laissons PowerShell faire la multiplication : trente minutes, soixante secondes, mille millisecondes. La valeur est redevenue un `REG_DWORD`. Le `0x1b7740` de `reg query` et le `1800000` de `Get-ItemProperty` sont le même nombre, l'un en hexadécimal, l'autre comme à l'école.

::: summary
- Le registre est une armoire : des **ruches**, des **clés**, des **valeurs**. `HKLM` pour la machine, `HKCU` pour la personne connectée.
- Une valeur a un **type**. Un `REG_SZ` à la place d'un `REG_DWORD`, et le réglage ne fait rien.
- On **exporte** avant de toucher. `reg import` remet les valeurs du fichier, mais ne retire pas celles ajoutées depuis.
- Une valeur sous `SOFTWARE\Policies` est une **stratégie** : elle l'emporte sur le réglage.
- Une clé a des droits comme un dossier : jamais de contrôle total pour tout le monde.
- `LmCompatibilityLevel` à 5 refuse NTLM version 1 ; les clés `SCHANNEL` ferment TLS 1.0 et 1.1 ; `RunAsPPL` protège la mémoire de `lsass`.
- `Run` et `RunOnce` lancent un programme à l'ouverture de session, avec le compte de **celui qui se connecte** : on les inventorie régulièrement.
:::
