## TP : le réseau de la Caisse en production

Notre pare-feu autorise déjà le LAN à sortir, Internet à voir le site web et le LAN à consulter le serveur de la DMZ. Il manque un morceau : **le serveur lui-même doit pouvoir sortir**. Un serveur web qui ne peut pas télécharger ses mises à jour de sécurité est un serveur qu'on finira par ne plus patcher.

### Les consignes

1. Autorisez le serveur web (`SRV-WEB-prive`) à sortir sur Internet, **uniquement** en HTTP, HTTPS et DNS, avec traduction d'adresse. Donnez à la politique le numéro 5 et le nom `DMZ-vers-Internet`. Journalisez tout.
2. Vérifiez que le serveur web atteint bien le serveur Internet en HTTP.
3. Vérifiez que le serveur web **ne peut pas** joindre le poste d'administration du LAN. C'est essentiel : si le serveur est piraté, l'attaquant ne doit pas pouvoir rebondir vers l'intérieur.
4. Expliquez pourquoi l'étape 3 échoue **sans qu'aucune politique de refus n'ait été écrite**.

Pour vous aider : on teste depuis le serveur avec `curl` (option `--connect-timeout 3` pour ne pas attendre longtemps).

### Déroulement

Voici la politique demandée :

```fortios
FGT-01 # config firewall policy
FGT-01 (policy) # edit 5
new entry '5' added
FGT-01 (5) # set name "DMZ-vers-Internet"
FGT-01 (5) # set srcintf "port2"
FGT-01 (5) # set dstintf "wan1"
FGT-01 (5) # set srcaddr "SRV-WEB-prive"
FGT-01 (5) # set dstaddr "all"
FGT-01 (5) # set service "HTTP" "HTTPS" "DNS"
FGT-01 (5) # set action accept
FGT-01 (5) # set schedule "always"
FGT-01 (5) # set nat enable
FGT-01 (5) # set logtraffic all
FGT-01 (5) # next
FGT-01 (policy) # end
```

Notez la précision de `srcaddr "SRV-WEB-prive"` : on n'a pas autorisé toute la DMZ, seulement ce serveur-là ; et `service "HTTP" "HTTPS" "DNS"` : trois services, pas `ALL`. Testons depuis le serveur web :

```console
[root@srv-web ~]# curl -s --connect-timeout 3 http://198.51.100.10/
<html><body><h1>Bienvenue sur Internet</h1></body></html>
```

Le serveur sort. Et vers le LAN ?

```console
[root@srv-web ~]# curl -s --connect-timeout 3 http://192.168.10.10/; echo "code=$?"
code=28
```

Le `curl` s'est terminé par le code 28 (*timeout*) : la connexion n'a jamais abouti. Pourquoi ? Souvenez-vous : un paquet venant de `port2` à destination du LAN ne correspond à aucune politique (la 4 va de `port1` vers `port2`, **pas l'inverse**), donc la politique implicite (la numéro 0) le refuse. Le sens d'une politique compte, et c'est une bénédiction : **la DMZ ne peut pas initier de conversation vers le LAN**, alors que le LAN peut consulter la DMZ. Les réponses reviennent sans problème, grâce à la table des sessions.

::: remember
La sécurité d'une DMZ ne vient pas d'une règle qui interdit : elle vient de l'**absence** de règle qui autorise. Le refus implicite fait le travail ; il suffit de ne rien écrire.
:::

### Vérification finale

Une dernière chose, que fera toujours l'auditeur : relire la politique qu'on vient d'ajouter.

```fortios
FGT-01 # show firewall policy 5
config firewall policy
    edit 5
        set name "DMZ-vers-Internet"
        set uuid 46595824-86fd-13b3-e574-09f1b401f81a
        set srcintf "port2"
        set dstintf "wan1"
        set srcaddr "SRV-WEB-prive"
        set dstaddr "all"
        set service "HTTP" "HTTPS" "DNS"
        set schedule "always"
        set action accept
        set nat enable
        set logtraffic all
    next
end
```

### Pour aller plus loin

- Ajoutez un planning à la politique 5 pour que le serveur ne puisse sortir que de 02 h à 04 h (la fenêtre de mise à jour). Comment vérifiez-vous qu'il est bloqué en dehors ?
- La politique 1 utilise `service ALL`. Remplacez-la par une liste précise (`HTTP`, `HTTPS`, `DNS`, `PING`) et observez ce qui ne marche plus.
- Lisez les journaux : retrouvez, par son `policyid`, la tentative du serveur web vers le LAN. Trouvez-vous quelque chose ? Pourquoi ?

À ce stade, le laboratoire est dans l'état du point de contrôle `02-politiques-et-nat.json`.

::: summary
- Une DMZ se protège par ce qu'on n'autorise pas : pas de politique `DMZ → LAN`, donc un refus implicite.
- Une politique précise (une source, quelques services) vaut mieux qu'une politique large.
- On teste toujours les deux sens : ce qui doit passer, **et ce qui ne doit pas passer**.
:::
