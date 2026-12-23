## TP : protéger la sortie web de la Caisse

La direction a reçu un courrier de la banque centrale : les postes de l'agence ne doivent plus pouvoir consulter les sites de jeux d'argent en ligne, ni télécharger d'exécutables depuis Internet. Vous avez maintenant tous les outils pour répondre.

### Les consignes

1. Ajoutez à la liste d'URL `Sites-interdits` une **troisième entrée**, de type joker, qui bloque tous les sous-domaines de `jeux-en-ligne.test`.
2. Vérifiez depuis `PC-ADMIN` que `www.jeux-en-ligne.test` (simulé avec l'en-tête `Host`) est bloqué, et qu'un autre site passe : n'oubliez jamais le **témoin**.
3. Retrouvez dans les journaux UTM la trace du blocage, et notez le champ qui permet de dire **quel profil** a bloqué.
4. Expliquez pourquoi la politique 4 (`LAN-vers-DMZ`) n'est pas concernée par ce filtrage.

Pour vous aider : une entrée de liste d'URL se crée dans `config webfilter urlfilter`, puis `edit 1`, puis `config entries`.

### Déroulement

Ajoutons l'entrée à la liste existante (la liste porte le numéro 1, ses entrées ont les numéros 1 et 2) :

```fortios
FGT-01 # config webfilter urlfilter
FGT-01 (urlfilter) # edit 1
FGT-01 (1) # config entries
FGT-01 (entries) # edit 3
new entry '3' added
FGT-01 (3) # set url "*.jeux-en-ligne.test"
FGT-01 (3) # set type wildcard
FGT-01 (3) # set action block
FGT-01 (3) # next
FGT-01 (entries) # end
FGT-01 (1) # next
FGT-01 (urlfilter) # end
FGT-01 # show webfilter urlfilter
[... 10 lignes omises ...]
                set url "*.example.org"
                set type wildcard
                set action block
            next
            edit 3
                set url "*.jeux-en-ligne.test"
                set type wildcard
                set action block
            next
        end
    next
end
```

Il n'est pas nécessaire de toucher au profil ni à la politique : ils référencent la **liste**, pas ses entrées. Ajouter une entrée prend effet immédiatement, c'est tout l'intérêt des objets. Testons le site interdit, puis le témoin :

```console
root@pc-admin:~# curl -sS -m 5 -H "Host: www.jeux-en-ligne.test" http://198.51.100.10/
<html><head><title>Web Page Blocked</title></head><body><h1>Web Page Blocked</h1><p>You have tried to access a web page that is in violation of your Internet usage policy.</p><p>URL: www.jeux-en-ligne.test/</p></body></html>
```

```console
root@pc-admin:~# curl -sS -m 5 -H "Host: www.autre-site.test" http://198.51.100.10/
<html><body><h1>Bienvenue sur Internet</h1></body></html>
```

Allons voir les journaux :

```fortios
FGT-01 # execute log filter category 3
FGT-01 # execute log filter field action "blocked"
FGT-01 # execute log display
2 logs found.
[... 4 lignes omises ...]
2: date=2026-12-23 time=06:00:10 eventtime=1798002010299522300 logid="0315012544" type="utm" subtype="webfilter" level="warning" vd="root" devname="FGT-01" devid="FGVMEV0084683554" eventtype="urlfilter" policyid=1 sessionid=5 srcip=192.168.10.10 srcport=33592 srcintf="port1" dstip=198.51.100.10 dstport=80 dstintf="wan1" proto=6 service="HTTP" hostname="www.jeux-en-ligne.test" profile="WEB-Agence" action="blocked" url="http://www.jeux-en-ligne.test/" direction="outgoing" msg="URL was blocked because it is in the URL filter list"
```

Le champ `profile="WEB-Agence"` désigne le profil qui a pris la décision, et `url=` l'adresse demandée. Voilà exactement ce que demandera l'auditeur : une preuve horodatée qui dit **quel poste** a essayé d'aller **où**, et **quelle règle** l'a arrêté. Le poste, pas encore la personne : pour lire un nom à la place d'une adresse, rendez-vous au chapitre 22.

Reste la dernière question. La politique 4 autorise le LAN à joindre le serveur de la DMZ ; elle n'a **pas** de profil web attaché. Le filtrage est donc une propriété de **chaque politique**, pas du pare-feu entier : une politique sans profil ne regarde pas le contenu. C'est à la fois la souplesse du système et son piège : en audit, on vérifie politique par politique quelles protections sont réellement attachées.

::: remember
Un profil de sécurité ne protège que les politiques auxquelles il est **attaché**. Créer un profil parfait et oublier de l'attacher est l'erreur la plus classique : tout semble configuré, rien n'est protégé.
:::

### Pour aller plus loin

- Passez l'action de l'entrée 3 à `monitor` : que se passe-t-il, et que lit-on dans les journaux ?
- Créez un second profil `WEB-Direction` sans liste, et attachez-le à une politique réservée à `PC-ADMIN`. Quel est l'intérêt d'avoir deux profils ?
- Ajoutez `bat` et `ps1` dans les types de fichiers bloqués. Pourquoi cette liste n'est-elle jamais définitive ?

À ce stade, le laboratoire est dans l'état du point de contrôle `03-services-et-inspection.json`.

::: summary
- Un filtre s'ajuste en modifiant la **liste** ; les profils et politiques qui s'y réfèrent n'ont pas à changer.
- On teste toujours ce qui doit être bloqué **et** ce qui doit passer.
- Les journaux UTM désignent le **profil** qui a décidé : c'est la preuve d'audit.
- Un profil ne protège que les politiques auxquelles il est attaché.
:::
