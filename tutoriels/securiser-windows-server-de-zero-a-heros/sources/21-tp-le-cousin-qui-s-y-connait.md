## TP : le cousin qui s'y connaît

Un serveur bien entretenu se dérègle de deux façons : lentement, tout seul, ou en dix minutes, avec de l'aide. Ce TP parle de la seconde. Même règle que d'habitude : l'énoncé, les indices, puis la correction.

### Le cahier des charges

Mardi matin. Le patron trouve que « l'ordinateur rame ». Son cousin, qui s'y connaît, passe au cabinet avec une clé USB et un tutoriel vidéo intitulé *Boostez votre Windows en 8 commandes*. On lui ouvre la session `Administrator`. Vous étiez en congé.

C'est encore vous qui jouez son rôle. Tapez ses commandes sur `SRV-ARPEGE`, **sans les lire de trop près** : ce serait lire la fin du roman.

{{step:ch21-visite}}

Vous rentrez de congé cinq jours plus tard. Le patron vous dit que « ça va beaucoup plus vite ». Votre mission :

1. **Les services.** Trouvez ce qui a changé depuis votre inventaire du chapitre 20.
2. **L'inconnu.** Si un programme n'a rien à faire là, dites d'où il vient, depuis quand il tourne, et avec quels droits.
3. **L'antivirus.** Il n'a rien signalé en cinq jours. Est-ce une bonne nouvelle ?
4. **Les mises à jour.** Le serveur en recevra-t-il encore ?
5. **Réparez**, dans le bon ordre, et prouvez que le serveur est revenu à son état de référence.
6. **Le contrôle du matin.** Écrivez un script qui vérifie tout ce que nous avons appris dans cette partie, et faites-le tourner chaque jour à 6 heures.
7. **La contre-visite.** Marie peut-elle travailler ? Et le pirate, que voit-il ?

### Indices

- `services.csv` contient le nom, le mode de démarrage et le chemin de chaque service ;
- l'événement **7045** du journal `System` ;
- `Get-MpPreference` montre les réglages de Defender, et l'événement **5007** de son journal dit quand ils ont changé ;
- un service désactivé peut en priver un autre de ce dont il a besoin : si une réparation échoue, demandez-vous qui elle appelle ;
- un script se lance avec `pwsh -File`, et `>` range sa sortie dans un fichier.

### Correction

#### 1. Ce qui a changé

{{step:ch21-services}}

La photo du chapitre 20 est à gauche (`<=`), le serveur d'aujourd'hui à droite (`=>`). Trois différences :

- `Spooler`, que nous avions coupé, est revenu en `Automatic`. « Il était rouge », a dit le cousin ;
- `wuauserv`, le service des **mises à jour**, est désactivé ;
- `WinTurbo` n'existait pas.

#### 2. L'inconnu

{{step:ch21-turbo}}

Un programme rangé dans `C:\Users\Public`, installé en service, lancé au démarrage, avec les droits de `SYSTEM`. Il tourne depuis cinq jours. Nous ne savons pas ce qu'il fait, et le cousin non plus : la vidéo n'en disait rien.

::: info
Notre `turbo.exe` est inoffensif, c'est une copie d'un programme de Windows. Dans la réalité, vous ne pourriez pas le savoir en regardant son nom. Un inconnu en `SYSTEM` se traite comme un intrus jusqu'à preuve du contraire.
:::

#### 3. Un antivirus bien calme

{{step:ch21-antivirus}}

Trois mauvaises nouvelles d'un coup :

- la protection est active, mais une **exclusion** l'empêche de regarder dans `C:\Users\Public`, justement là où dort `turbo.exe` ;
- à côté de lui, un `cle.com` venu de la clé USB, que personne n'a examiné ;
- les signatures ont cinq jours. Elles étaient du matin même quand vous êtes parti : elles n'ont plus bougé depuis.

« Rien à signaler » ne vaut que si l'antivirus a le droit de regarder. L'exclusion est le réglage préféré des intrus, parce que tous les voyants restent verts.

#### 4. Et les mises à jour ?

{{step:ch21-maj}}

`0x80070422` : le service est désactivé, on ne peut même plus **chercher**. Et si quelqu'un le rallumait, `NoAutoUpdate` à 1 empêcherait les installations automatiques. Le conseil « désactivez les mises à jour, ça ralentit » traîne sur Internet depuis vingt ans. Il a fait plus de victimes que bien des virus.

#### 5. Réparer

L'intrus d'abord. Il tourne : on l'arrête, on retire le service, on efface le programme.

{{step:ch21-turbo-fin}}

::: warning
Au cabinet, vous garderiez une copie de `turbo.exe` avant de l'effacer, dans une archive protégée par un mot de passe. C'est la seule façon de savoir un jour ce qu'il a fait pendant cinq jours.
:::

L'antivirus ensuite : retirer l'exclusion, rafraîchir les signatures, et tout examiner.

{{step:ch21-antivirus-fin}}

L'analyse a trouvé `cle.com` et l'a mis en quarantaine (`ThreatStatusID : 3`). Le dossier est vide. Mais la première ligne est une erreur : les signatures ne se sont **pas** mises à jour. Pourquoi ? Parce que Defender les demande au service `wuauserv`, qui est toujours désactivé. En coupant les mises à jour de Windows, le cousin avait aussi coupé celles de l'antivirus.

Réparons donc le reste, puis recommençons :

{{step:ch21-reste}}

Âge des signatures : zéro jour. Et `Compare-Object` ne dit rien, le plus beau des silences : les services sont exactement ceux de l'inventaire.

Il faudrait maintenant relancer une analyse complète, puisque la première s'est faite avec de vieilles signatures. Allez-y, vous connaissez la commande.

#### 6. Le contrôle du matin

Vous avez mis cinq jours à découvrir les dégâts, et seulement parce que vous avez cherché. Un script peut chercher à votre place :

{{step:ch21-controle}}

Ce qui se trouve entre `@'` et `'@` est un texte sur plusieurs lignes, que `Set-Content` écrit dans un fichier. Chaque ligne du script affiche une étiquette et une réponse, et chaque réponse est une commande que vous connaissez déjà. `$( )` glisse le résultat d'une commande au milieu d'une phrase. Pour les ports, il appelle notre `ports.ps1` du chapitre 16 : si Windows redistribue ses postes RPC au prochain redémarrage, la ligne restera vide, et c'est ce que nous voulons.

Lisez le résultat comme un tableau de bord : en haut, trois valeurs à surveiller ; en bas, quatre lignes qui doivent rester **vides**. Il ne reste plus qu'à le faire travailler tous les matins, comme nous l'avons fait pour les signatures au chapitre 19 :

{{step:ch21-planifier}}

Un contrôle qui n'a jamais rien trouvé n'a rien prouvé. Faisons donc une bêtise volontaire, en rallumant l'un des services coupés au chapitre 20 :

{{step:ch21-essai}}

Et rentrons chez nous. Le lendemain matin :

{{step:ch21-lendemain}}

Le rapport de 6 heures dénonce `bthserv`. Nous réparons, nous relançons le contrôle à la main, et la ligne redevient vide.

::: question
Et si le cousin efface aussi le script ?
:::

Très bonne question. Un administrateur, ou celui qui a volé son mot de passe, peut tout effacer sur la machine, y compris ce qui la surveille. C'est pourquoi les journaux doivent partir **ailleurs**, et nous nous en occuperons au chapitre 25.

#### 7. La contre-visite

Le partage de Marie, depuis le serveur de sauvegarde :

{{step:ch21-sauvegarde}}

Le poste de la comptabilité a-t-il lui aussi son antivirus à jour ?

{{step:ch21-poste}}

Et le pirate, toujours devant ses dix mille ports :

{{step:ch21-pirate}}

Le pare-feu a tenu bon pendant toute l'histoire. Il ne pouvait pourtant rien contre une clé USB et un compte `Administrator`.

### Bilan de la partie

Nos trois sujets n'étaient pas dans la liste des défauts du chapitre 4, et c'est normal : un état des lieux photographie un jour donné. L'entretien, lui, recommence :

| Quand | Quoi | Comment |
|-------|------|---------|
| chaque matin | lire le rapport | `C:\Administration\controle.txt` |
| chaque jour | signatures de l'antivirus | tâche `Arpege-Definitions` |
| chaque mois | correctifs de Windows | WSUS, après essai sur un poste |
| à chaque changement | refaire l'inventaire | `services.csv`, `ports.txt`, `regles.txt` |

La dernière ligne est la plus oubliée. Le jour où vous installerez vraiment un logiciel, le contrôle du matin criera. Mettez l'inventaire à jour **ce jour-là**, sinon vous prendrez l'habitude de ne plus l'écouter.

La fin du laboratoire est enregistrée dans `labs/21-fin-de-la-partie-4.json`.

::: summary
- Un **inventaire des services** et `Compare-Object` montrent en une ligne ce qu'un visiteur a ajouté, rallumé ou coupé.
- Un programme inconnu, en `SYSTEM`, dans un dossier public : arrêter le service, le supprimer, **puis** effacer le fichier.
- Une **exclusion** rend l'antivirus aveugle sans éteindre un seul voyant. Événement **5007**.
- Couper `wuauserv` prive le serveur de ses correctifs **et** Defender de ses signatures.
- On répare d'abord ce dont le reste dépend, et on relit chaque message d'erreur.
- Un **contrôle quotidien** se teste en provoquant une anomalie. S'il ne la voit pas, il ne sert à rien.
- Personne ne se sert du compte `Administrator` « juste pour dix minutes ».
:::
