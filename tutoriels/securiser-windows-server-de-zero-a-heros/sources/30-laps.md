## La fin d'un vieux mot de passe

Vous souvenez-vous d'une réplique du chapitre 13 ? « Attendez, `Arpege2020` ? On ne l'avait pas changé, celui-là ? » Sur le serveur, si. Sur les postes, non. Le compte `Administrator` de `PC-ADMIN` et celui de `PC-COMPTA` ont toujours le même mot de passe, qui figure dans l'avant-propos de ce livre, deuxième ligne de la liste des bêtises.

Voyons ce que cela permet.

### Un poste ouvre l'autre

Imaginez qu'une pièce jointe ait piégé le poste de la comptabilité. Le pirate y trouve le mot de passe de l'administrateur local. Son premier réflexe : l'essayer chez le voisin.

{{step:ch30-voisin}}

Il se promène dans le disque de `PC-ADMIN`, le poste d'où l'on administre tout. Aucune faille, aucun virus : une clé qui ouvre deux portes. Cette technique porte un nom, le **mouvement latéral**, et c'est ainsi qu'un incident sur un poste devient un incident sur une entreprise. Le pirate n'a même pas toujours besoin du mot de passe : l'empreinte rangée dans la SAM lui suffit.

::: question
Il n'y a qu'à mettre un mot de passe différent sur chaque poste !
:::

Exactement. Mais qui va les inventer, les noter, les changer tous les mois ? Vous connaissez la fin de l'histoire : un fichier `mots-de-passe.xlsx` sur un partage. La consigne est bonne, il lui manque quelqu'un de patient pour l'appliquer.

### LAPS

Ce quelqu'un s'appelle **LAPS**, *Local Administrator Password Solution*, et il est livré avec Windows. Son principe tient en quatre phrases :

1. chaque poste **invente** un long mot de passe au hasard pour son administrateur local ;
2. il le **dépose** dans l'annuaire, chiffré, dans la fiche de son propre compte d'ordinateur ;
3. il le **change** tout seul, à intervalle régulier ;
4. seules les personnes que vous désignez peuvent le **lire**.

Personne ne connaît ce mot de passe, et personne n'a besoin de le connaître avant le jour où il faudra s'en servir.

### Préparer l'annuaire

La fiche d'un ordinateur n'a pas de case « mot de passe LAPS ». Il faut en ajouter, et donc modifier le **schéma**, c'est-à-dire la définition même de ce que l'annuaire sait ranger :

{{step:ch30-schema}}

::: warning
Une modification de schéma concerne toute la forêt et ne s'annule pas. C'est sans danger ici, puisque c'est Microsoft qui l'a écrite, mais on ne le fait jamais à la légère, ni un vendredi soir.
:::

Les cases existent. Qui a le droit d'y écrire ? L'ordinateur lui-même, et seulement dans **sa** fiche :

{{step:ch30-permission}}

Et qui a le droit de lire ? C'est la question la plus importante du chapitre. Un tiroir plein de mots de passe d'administrateur mérite qu'on regarde qui en a la clé :

{{step:ch30-lecteurs}}

Le système et les administrateurs du domaine : personne d'autre. Nous voulons y ajouter le support, puisque c'est lui qui dépanne les postes (chapitre 28) :

{{step:ch30-support}}

::: info
Dans un vieil annuaire, `Find-LapsADExtendedRights` réserve parfois des surprises : un groupe de stagiaires de 2014 qui avait reçu « tous les droits » sur les postes. C'est pourquoi on lance cette commande **avant** de déposer le premier mot de passe.
:::

### La stratégie

Comment dire à tous les postes de se servir de LAPS ? Vous avez la réponse depuis le chapitre 29 :

{{step:ch30-politique}}

Remarquez la première ligne : `New-GPO … | New-GPLink …` crée la stratégie et la lie dans la foulée. Impossible d'oublier le lien. Les quatre réglages :

| Valeur | Sens |
|--------|------|
| `BackupDirectory` à 2 | déposer le mot de passe dans Active Directory |
| `PasswordAgeDays` à 30 | en changer tous les trente jours |
| `PasswordLength` à 20 | vingt caractères |
| `ADPasswordEncryptionPrincipal` | le chiffrer pour `GG-Support` : même quelqu'un qui volerait la base de l'annuaire ne lirait rien |

Les postes l'appliquent :

{{step:ch30-appliquer}}

Le journal de LAPS se lit de bas en haut : il commence (10003), rappelle sa politique (10021), dépose le nouveau mot de passe dans l'annuaire (10018), et **ensuite seulement** le met en place sur le compte (10020). L'ordre compte : dans l'autre sens, une coupure de réseau au mauvais moment laisserait un poste avec un mot de passe que personne ne connaît.

Le poste d'administration suit le même chemin, sans attendre ses 90 minutes :

{{step:ch30-appliquer-admin}}

### Se servir du mot de passe

Le poste de Marie a perdu le réseau, il faut ouvrir une session locale. Le dépanneur demande la clé :

{{step:ch30-depannage}}

Vingt caractères tirés au hasard, valables jusqu'à la date indiquée. Le vôtre est différent du mien, évidemment : c'est tout l'intérêt. Et si Marie essaie, par curiosité ?

{{step:ch30-marie}}

Refusé. Plus surprenant : `ARPEGE\Administrator` lui-même obtiendrait une fiche sans mot de passe, avec la mention `Unauthorized`. Nous avons chiffré pour `GG-Support`, et l'administrateur du domaine n'en fait pas partie. Chacun son étage.

Retour chez notre pirate, toujours sur le poste de la comptabilité, avec sa vieille clé :

{{step:ch30-ancien}}

`Arpege2020` est mort. Même s'il vole le nouveau mot de passe de `PC-COMPTA`, celui-ci n'ouvrira que `PC-COMPTA`. Le mouvement latéral s'arrête à la porte du bureau.

Vérifions que la bonne clé, elle, fonctionne. Au moment de la question, collez le mot de passe que `Get-LapsADPassword` vous a donné :

{{step:ch30-essayer}}

### Après le dépannage

Le mot de passe a servi : le dépanneur l'a vu, l'a peut-être noté sur un papier. Il faut le jeter. Depuis `SRV-DOMAINE`, on avance simplement sa date de péremption :

{{step:ch30-changer}}

`PC-COMPTA` le découvrira à son prochain passage. LAPS passe toutes les heures, mais on peut le presser :

{{step:ch30-nouveau}}

Nouveau mot de passe, trente jours devant lui. Le papier du dépanneur ne vaut plus rien.

Et pour savoir si tout le parc est couvert, un tableau, **sans** aucun mot de passe dedans :

{{step:ch30-table}}

Une ligne sans date, dans un tel tableau, serait un poste que LAPS n'a jamais visité, donc un poste qui ouvre peut-être encore avec `Arpege2020`.

::: info
LAPS sait aussi gérer le compte de restauration des contrôleurs de domaine, celui du chapitre 27 (`ADBackupDSRMPassword`). Pour un compte d'administrateur renommé ou supplémentaire, le réglage `AdministratorAccountName` indique lequel surveiller.
:::

### Les comptes locaux, au fond

Une dernière question se pose : à quoi sert encore le compte local `Administrator`, maintenant que le support a `GG-Support` ? À un seul moment, celui où le poste **ne joint plus le domaine** : carte réseau en panne, câble coupé, relation de confiance rompue. C'est une issue de secours. On la garde fermée, avec une clé unique, et on vérifie de temps en temps qu'elle s'ouvre.

### À vous de jouer

**Périmé, et alors ?** Le technicien a utilisé le mot de passe de `PC-ADMIN` au téléphone, dans le train. Il faut le changer. Sur le contrôleur, vous le déclarez périmé, puis vous le relisez aussitôt :

{{step:ch30-exo-perimer}}

Quelqu'un qui a entendu l'ancien mot de passe peut-il encore entrer, à cet instant ? Comment le savez-vous ? Faites le nécessaire pour que ce soit non.

### Correction

**Périmé, et alors ?** Oui, il peut encore entrer. Regardez `PasswordUpdateTime` : la date n'a pas bougé. Seule `ExpirationTimestamp` a changé. Vous avez collé une étiquette « à changer » dans l'annuaire, et l'annuaire ne change jamais le mot de passe d'un poste. C'est le **poste** qui s'en charge, quand il fait son tour. S'il est éteint, ou dans une valise, rien ne se passe.

Ne l'attendons pas :

{{step:ch30-exo-passage}}

Silencieux, comme d'habitude. Le contrôleur, lui, a la réponse :

{{step:ch30-exo-change}}

La date est neuve, et l'échéance repart pour trente jours. L'ancien mot de passe ne vaut plus rien.

L'erreur est de confondre l'**ordre** et le **travail**. Une commande qui réussit sur le contrôleur prouve que la demande est partie ; pour savoir si elle est exécutée, on regarde `PasswordUpdateTime`. C'est vrai pour LAPS, pour les stratégies de groupe, et un peu aussi pour les collègues.

::: summary
- Le même mot de passe d'administrateur local sur tous les postes permet le **mouvement latéral** : un poste piégé ouvre tous les autres.
- **LAPS** donne à chaque machine un mot de passe unique, aléatoire, renouvelé, rangé chiffré dans l'annuaire.
- Ordre des opérations : `Update-LapsADSchema`, `Set-LapsADComputerSelfPermission`, contrôle avec `Find-LapsADExtendedRights`, lecture pour le support, puis une **GPO**.
- `Get-LapsADPassword -AsPlainText` lit le mot de passe, si l'on fait partie des lecteurs.
- Après usage, `Set-LapsADPasswordExpirationTime` le périme.
- Le compte local n'est plus qu'une **issue de secours**, pour le jour où le domaine est injoignable.
:::
