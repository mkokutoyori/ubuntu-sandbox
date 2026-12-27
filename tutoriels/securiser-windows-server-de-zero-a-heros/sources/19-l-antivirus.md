## L'antivirus

Sophie reçoit un mail : « Facture en retard, voir pièce jointe ». Elle clique. Le pare-feu n'y peut rien, puisque c'est Sophie qui est allée chercher le fichier. Les mots de passe non plus : Sophie est bien Sophie. Il reste une dernière barrière, celle qui regarde **ce qu'il y a dans** le fichier : l'antivirus.

Bonne nouvelle, il est déjà installé. Depuis Windows Server 2016, **Microsoft Defender Antivirus** est livré avec le système. Encore faut-il savoir s'il travaille.

### Est-il réveillé ?

{{step:ch19-service}}

Lisons les lignes qui comptent :

| Ligne | Question |
|-------|----------|
| `AMServiceEnabled` | le service tourne-t-il ? |
| `RealTimeProtectionEnabled` | les fichiers sont-ils examinés au moment où on les touche ? |
| `AntivirusSignatureLastUpdated` | de quand date ce qu'il sait ? |
| `AntivirusSignatureAge` | la même chose, en jours |
| `QuickScanEndTime` | quand a-t-il fait sa dernière ronde ? |
| `FullScanAge` | et la dernière fouille complète ? |

Il est réveillé, il fait sa ronde toutes les nuits à 2 heures, et pourtant quelque chose cloche.

::: question
Une fouille complète il y a 4 294 967 295 jours ? Windows n'existait pas !
:::

Les dinosaures non plus. Ce nombre est le plus grand que l'on puisse écrire sur 32 bits, et Microsoft s'en sert pour dire « **jamais** ». La vraie mauvaise nouvelle est au-dessus : les **signatures** datent de mars 2022.

Une signature est un signe particulier qui permet de reconnaître un programme malveillant, comme une photo dans un avis de recherche. Notre gardien est donc à son poste, bien éveillé, avec un classeur de photos vieux de quatre ans. Tous les bandits arrivés depuis passent devant lui en le saluant.

Nous lui donnerons un classeur neuf. Vérifions d'abord qu'il sait arrêter quelqu'un.

### Un faux virus

On n'essaie pas un antivirus avec un vrai virus, pour la même raison qu'on n'essaie pas une alarme incendie en brûlant la maison. Les éditeurs se sont entendus sur un fichier d'essai, **EICAR** : 68 caractères parfaitement inoffensifs, que tous les antivirus acceptent de traiter comme une menace.

{{step:ch19-eicar}}

La chaîne est coupée en deux, pour que votre propre antivirus ne prenne pas ce livre pour un virus : `+` la recolle.

`Set-Content` n'a rien dit, et `Get-ChildItem` non plus. Le dossier est **vide**. Le fichier a été écrit, reconnu et retiré avant même que nous ayons eu le temps de le lister. Personne n'a été prévenu à l'écran : il faut demander.

{{step:ch19-menace}}

`Get-MpThreat` donne la menace, `Get-MpThreatDetection` les circonstances : quel compte, quel programme, quel fichier. `CleaningActionID` à 2 et `ThreatStatusID` à 3 disent la même chose : mis en **quarantaine**. Le fichier n'est pas détruit, il est enfermé là où personne ne peut l'exécuter.

L'observateur d'événements en garde aussi la trace, dans un journal à part :

{{step:ch19-journal}}

L'événement **1116** veut dire « j'ai trouvé quelque chose », le **1117** qui le suit « voilà ce que j'en ai fait ». Un 1116 sans 1117 est une urgence.

### Et par le réseau ?

La plupart des fichiers n'arrivent pas sur un serveur par son clavier, mais par ses partages. Déposons donc notre facture piégée depuis une autre machine, avec le compte de Marie :

{{step:ch19-partage}}

Le serveur Linux n'a pas d'antivirus et n'a pas sourcillé. Mais le fichier n'est pas dans le partage. Qu'en dit Defender ?

{{step:ch19-partage-vu}}

Le programme est `System`, car c'est le noyau de Windows qui écrit pour le compte des visiteurs du réseau. Et le compte est celui de Marie. Voilà votre journée : ce n'est pas le serveur qu'il faut examiner, il va bien, c'est **le poste de Marie**.

### Le trou dans la clôture

Un jour, l'éditeur du logiciel de comptabilité vous écrira : « Notre programme est lent à cause de votre antivirus. Merci d'exclure le dossier `C:\Compta`. » C'est une demande courante, et parfois justifiée. Voyons ce qu'elle coûte.

{{step:ch19-exclusion}}

Le faux virus est là, bien rangé à côté du fichier clients. Defender ne regarde plus ce dossier **du tout** : ni les fichiers de l'éditeur, ni ceux des autres.

{{step:ch19-exclusion-voir}}

`MpCmdRun.exe` est l'outil en ligne de commande de Defender, et `-CheckExclusion` répond à la question « ce fichier est-il surveillé ? ». Il faut le chemin complet et l'opérateur `&`, car son dossier n'est pas dans le `PATH`.

::: warning
Les exclusions sont la première chose qu'un pirate cherche : un dossier exclu est une chambre d'ami. C'est pourquoi un utilisateur ordinaire qui les demande n'obtient que `N/A: Must be admin to view exclusions`. S'il en faut une, excluez un **fichier** ou un programme précis, jamais un dossier où tout le monde peut écrire, et notez pourquoi dans votre inventaire.
:::

Refermons, et essayons de lire le fichier :

{{step:ch19-exclusion-fin}}

La lecture a suffi. La protection en **temps réel** examine un fichier quand on l'écrit, mais aussi quand on l'ouvre : le nouvel examen l'a condamné.

### Faire taire le gardien

Mettons-nous à la place d'un pirate qui vient de devenir administrateur. Son premier geste sera d'arrêter l'antivirus. Peut-il ?

{{step:ch19-arret}}

Non, non et non. Le service est **protégé** : même `Administrator` ne peut ni l'arrêter, ni le désactiver, ni tuer son programme `MsMpEng`. Mais il y a plus discret :

{{step:ch19-coupure}}

Un seul réglage, aucun message d'erreur, et le faux virus s'installe. Le service tourne toujours, `Get-Service` affiche fièrement `Running`, et plus rien n'est surveillé. Il reste une trace, une seule :

{{step:ch19-coupure-trace}}

Le **5007** note tout changement de réglage, avec l'ancienne valeur et la nouvelle. Le **5001** annonce que la protection est coupée. Ce sont, avec le 1116, les trois numéros à surveiller.

Rallumons la lumière :

{{step:ch19-analyse}}

Remarquez que `cache.com` est resté là après le rallumage : la protection en temps réel ne regarde que les fichiers **qu'on touche**, et personne ne touchait celui-ci. Il a fallu une **analyse** pour le débusquer. Il en existe trois sortes :

- `QuickScan`, la rapide, visite les endroits où les programmes malveillants aiment s'installer ;
- `FullScan`, la complète, ouvre tout ;
- `CustomScan`, avec `-ScanPath`, n'examine que ce qu'on lui montre.

::: info
Après une coupure, volontaire ou non, une analyse complète s'impose. On ne sait pas ce qui est entré pendant ce temps-là.
:::

### Le poste, lui, se défend

La même manœuvre, dans une console administrateur du poste de la comptabilité :

{{step:ch19-poste}}

La commande n'a rien refusé… et n'a rien fait. Sur Windows 11, la **protection contre les falsifications** (*Tamper Protection*) est active d'origine : ces réglages-là ne se changent plus en ligne de commande, et l'événement **5013** note la tentative.

Et sur le serveur ? Elle n'y est pas active, et elle ne s'allume pas depuis PowerShell, ce qui est logique : un verrou que l'on ouvre avec une commande n'arrêterait pas celui qui sait taper des commandes. Elle s'allume dans l'application *Sécurité Windows*, ou depuis les services en ligne de Microsoft. Notre laboratoire ne va pas jusque-là : nous nous reposerons sur le 5001.

### Ce qui dort en quarantaine

{{step:ch19-quarantaine}}

Nos quatre essais y sont. Defender vide lui-même la quarantaine, au bout de 90 jours si l'on ne change rien. S'il a pris un fichier innocent, on le récupère avec `-Restore -Name`, suivi du nom de la menace. On y réfléchit à deux fois : un antivirus se trompe rarement, un utilisateur pressé souvent.

### Un classeur neuf

Il est temps de s'occuper de ces signatures de 2022.

{{step:ch19-maj-echec}}

Même cause qu'au chapitre précédent : pas d'Internet. Et même remède, notre guichet WSUS. S'il n'en distribue pas encore, c'est que personne ne le lui a demandé :

{{step:ch19-wsus-produit}}

La première liste montre les produits que WSUS connaît. Nous cochons l'antivirus, nous lançons une **synchronisation**, et les définitions apparaissent. Elles portent toujours le même numéro, `KB2267602` ; c'est la **version** qui change.

Comme toujours, WSUS attend qu'on approuve. Le serveur, lui, doit savoir où se servir :

{{step:ch19-maj}}

`SignatureFallbackOrder` est la liste des endroits où Defender cherche ses signatures. `InternalDefinitionUpdateServer` désigne notre WSUS. Plus de quatre ans rattrapés d'un coup, et cette fois **sans redémarrer** : le classeur de photos n'est pas un morceau de Windows.

### Tous les jours, sans y penser

Microsoft publie de nouvelles signatures plusieurs fois par jour. Pour les correctifs de Windows, nous tenions à approuver à la main. Ici, attendre est plus dangereux que se tromper : on automatise tout. Une tâche planifiée se chargera du guichet, chaque matin à 5 heures.

Elle s'exécutera en tant que `SYSTEM`. Qui peut modifier son script devient donc `SYSTEM` à 5 heures du matin : voyons d'abord qui peut écrire dans notre dossier d'administration.

{{step:ch19-dossier}}

Les administrateurs et `SYSTEM`, personne d'autre : nous l'avions fermé en le créant, et c'est maintenant que cela paie. Un script lancé par `SYSTEM` dans un dossier ouvert à tous est l'un des moyens les plus classiques de devenir maître d'un serveur.

La tâche, à présent :

{{step:ch19-script}}

Le `@'…'@` permet d'écrire un texte de plusieurs lignes, sans que PowerShell y remplace quoi que ce soit. Les `>>` ne se tapent pas : c'est l'invite qui dit « continuez, je n'ai pas encore tout ». `SignatureUpdateInterval` à 4 demande à Defender de se servir toutes les quatre heures.

Ajoutons une analyse complète le dimanche à 1 heure du matin, deux heures avant les mises à jour de Windows :

{{step:ch19-horaire}}

PowerShell a traduit `FullScan` en 2 et `Sunday` en 1 : ce sont les nombres rangés dans le registre. Comme pour Windows Update, 0 signifie « tous les jours ».

Le poste de la comptabilité a droit au même traitement. Il connaît déjà l'adresse du guichet :

{{step:ch19-poste-maj}}

Puis nous laissons passer une semaine.

{{step:ch19-semaine}}

Les signatures ont été rafraîchies sans nous, et l'analyse complète a eu lieu le dimanche 3 janvier à 1 heure. `LastFullScanSource` à 2 veut dire « lancée par l'horaire », et non par quelqu'un. Quant aux huit définitions du guichet, ce sont celle que nous avons approuvée à la main et les sept que notre tâche a rapportées depuis, une par matin.

### Ce qu'un antivirus ne fera pas

Souvenez-vous du chapitre 17 : la porte dérobée n'utilisait que des outils de Windows. Defender n'avait rien à dire, car il n'y avait aucun fichier à reconnaître. Un antivirus arrête ce qui ressemble à ce qu'il a déjà vu. C'est beaucoup, et ce n'est pas tout.

Il reste une barrière parmi d'autres. Celles des chapitres précédents gardent leur rôle : comme Sophie n'est pas administratrice, un programme malveillant qui passe entre les mailles n'aura que les droits de Sophie.

### À vous de jouer

**L'exclusion étroite.** L'éditeur du logiciel de comptabilité rappelle. Son `calcul.exe` est, dit-il, « injustement soupçonné ». Cette fois, vous n'excluez pas le dossier, mais **ce fichier-là**. Un virus déposé juste à côté, dans le même dossier, passera-t-il ? Faites votre pronostic, demandez son avis à `MpCmdRun`, puis essayez avec notre faux virus. N'oubliez pas de retirer l'exclusion.

### Correction

**L'exclusion étroite.** Demandons d'abord à Defender ce qu'il a compris :

{{step:ch19-exo-exclusion}}

L'exclusion vaut pour `calcul.exe` et pour lui seul. Déposons maintenant EICAR à côté :

{{step:ch19-exo-essai}}

`facture.com` n'a pas survécu une seconde, et `clients.csv` va bien. Comparez avec l'exclusion de dossier de tout à l'heure : la même demande de l'éditeur, le même dossier, et une différence énorme.

Est-ce parfait ? Non. Un pirate qui connaît l'exclusion nommera son programme `calcul.exe`. C'est pourquoi on l'a retirée, et pourquoi la bonne réponse à un éditeur reste : « envoyez le fichier à Microsoft pour analyse ». L'exclusion étroite est un pansement ; l'exclusion large est une porte.

::: summary
- `Get-MpComputerStatus` dit si Defender travaille, et surtout **de quand datent ses signatures**.
- Le fichier **EICAR** sert à essayer un antivirus sans danger.
- `Get-MpThreatDetection` donne le compte, le programme et le fichier. Si le programme est `System`, le fichier est venu du réseau : allez voir le poste.
- Une **exclusion** est un trou : la plus étroite possible, et notée. `MpCmdRun.exe -CheckExclusion` les vérifie.
- À surveiller : **1116** (menace trouvée), **5001** (protection coupée), **5007** (réglage changé), **5013** (falsification bloquée).
- Après une coupure, `Start-MpScan -ScanType FullScan`.
- Sans Internet, les signatures passent par WSUS : le produit, la synchronisation, l'approbation, puis `SignatureFallbackOrder`.
- Les correctifs s'approuvent à la main, les signatures automatiquement.
:::
