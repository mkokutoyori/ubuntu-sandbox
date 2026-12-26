## Un nom, des droits : comptes, niveaux et vues

« Je ne veux pas le mot de passe, dit Firmin. Je veux juste savoir, la nuit, si c'est la machine qui est tombée ou si c'est moi qui m'inquiète. »

Demande raisonnable. Aujourd'hui, vous n'avez que deux réponses à lui offrir : rien, ou *tout*.

### Seize étages

IOS range ses commandes sur seize niveaux. Le 1 regarde un peu, le 15 fait tout, et entre les deux, il n'y a… rien : c'est à vous de meubler les étages. Donnons à Firmin le cinquième, et descendons-y deux commandes :

{{step:ch19-niveau}}

{{step:ch19-niveau-essai}}

Firmin voit l'état des interfaces, ne peut rien configurer, et ne lit pas la configuration. C'est déjà bien mieux qu'un mot de passe partagé.

::: warning
Le piège des niveaux : ils sont **empilés**. Descendre une commande au niveau 5, c'est la donner à tous ceux du 5, mais aussi du 6, du 7… Et descendre une commande de plusieurs mots déplace parfois toute la branche avec elle. Avec deux profils, cela va. Avec cinq, on ne sait plus qui a droit à quoi.
:::

### Des vues, sur mesure

L'outil fait pour cela s'appelle une **vue** (*parser view*). Au lieu d'empiler, on écrit une liste : ce profil voit **ces** commandes, et aucune autre. Les vues demandent d'allumer d'abord le nouveau système d'identification, **AAA** :

{{step:ch19-aaa}}

- `aaa new-model` active le système (nous l'explorerons au prochain chapitre) ;
- `aaa authentication login default local` : « qui êtes-vous ? », réponse dans la liste locale ;
- `aaa authorization exec default local` : « qu'avez-vous le droit de faire ? », au même endroit.

::: warning
`aaa new-model` change **immédiatement** la façon d'entrer, sur toutes les lignes. Créez votre compte d'abord, gardez une session ouverte pendant que vous essayez dans une autre, et n'enregistrez qu'après avoir réussi à vous reconnecter. Beaucoup de gens ont scié cette branche-là.
:::

{{step:ch19-vue}}

`commands exec include all show logging` : le mot `all` ajoute tout ce qui peut suivre. Sans lui, seule la forme exacte est admise. Et nous avons effacé l'ancien compte et ses niveaux : deux systèmes pour une même question, c'est un de trop.

{{step:ch19-vue-essai}}

`show running-config` n'est pas *interdite* à Firmin : pour lui, elle **n'existe pas**. Le `?` ne la lui montrerait même pas.

{{step:ch19-vue-lecture}}

### De meilleures empreintes

Regardez le `5` devant les secrets. C'est la vieille empreinte MD5 du chapitre 4. Votre routeur sait faire mieux :

{{step:ch19-type9}}

{{step:ch19-type9-lecture}}

Le type `9` (*scrypt*) est **lent et gourmand exprès**. Pour vous, qui tapez un mot de passe par jour, la différence est invisible. Pour quelqu'un qui en essaie des milliards sur une configuration volée, elle est décourageante.

{{step:ch19-admin-toujours}}

::: info
Tous les équipements ne le connaissent pas. Nos commutateurs, plus anciens, en restent au type 5, et cela aussi se note sur la liste des dettes. Un secret long compense en partie une empreinte faible.
:::

### Refuser les mauvais mots de passe

{{step:ch19-longueur}}

{{step:ch19-trop-court}}

`1234` n'entrera pas. La règle vaut pour les **nouveaux** mots de passe : les anciens restent, il faut les changer.

::: remember
Un compte par personne, et le strict nécessaire dans chaque compte. Le jour où quelqu'un part, on supprime **un** nom, au lieu de changer un mot de passe que six personnes connaissent.
:::

### Exercice

Faites la même chose sur `R-SECOURS` : empreintes de type 9, AAA, et une vue `RONDE` qui permette à Firmin de voir les interfaces **et** l'état de la doublure (`show standby`), et rien d'autre. Vérifiez depuis `PC-RESEAU`.

::: info
**Correction.**

{{step:ch19-ex}}

{{step:ch19-ex-essai}}

`show interfaces` est refusée : nous ne l'avons pas écrite dans *cette* vue. Une vue ne devine pas, et c'est sa plus grande qualité.
:::

### En résumé

- Un mot de passe partagé ne désigne personne ; un compte par personne, si.
- Les niveaux de privilège s'empilent ; les **vues** listent exactement ce qui est permis.
- `aaa new-model` d'abord, compte créé, session de secours ouverte.
- `algorithm-type scrypt` partout où l'équipement le connaît.
- `security passwords min-length` refuse les mots de passe trop courts.
