## Connaître les personnes : comptes, annuaire et portail

Nos politiques disent « ce qui vient du VLAN des guichets a le droit de… ». C'est mieux que rien, mais ce n'est pas ce que demande la direction. Elle dit : « **Rosalie** a le droit de… ». Et si Rosalie s'assoit au bureau d'un conseiller ? Et si quelqu'un d'autre s'assoit au sien ?

Une adresse IP désigne une machine, pas une personne. Dans ce chapitre, nous allons apprendre au FortiGate à demander : « Qui êtes-vous ? », et à tenir compte de la réponse.

### Les comptes locaux

La façon la plus simple est de créer les comptes sur le pare-feu lui-même. Nous l'avons fait au chapitre 16 pour les télétravailleurs. Un stagiaire arrive lundi ? Un compte, un groupe :

```fortios
FGT-CLV # config user local
FGT-CLV (local) # edit "stagiaire"
new entry 'stagiaire' added
FGT-CLV (stagiaire) # set type password
FGT-CLV (stagiaire) # set passwd "Accueil#2026"
FGT-CLV (stagiaire) # next
FGT-CLV (local) # end
FGT-CLV # config user group
FGT-CLV (group) # edit "GRP-Stagiaires"
new entry 'GRP-Stagiaires' added
FGT-CLV (GRP-Stagiaires) # set member "stagiaire"
FGT-CLV (GRP-Stagiaires) # next
FGT-CLV (group) # end
FGT-CLV # show user group GRP-Stagiaires
config user group
    edit "GRP-Stagiaires"
        set member "stagiaire"
    next
end
```

Pour un stagiaire, c'est parfait. Pour deux cents employés, c'est un cauchemar : deux cents mots de passe de plus à retenir, et surtout, le jour où quelqu'un quitte la Caisse, il faut **penser** à supprimer son compte sur chaque pare-feu. On n'y pense jamais.

::: audit
Les comptes locaux d'un pare-feu qui n'appartiennent à aucun employé actuel sont l'un des constats les plus fréquents. Le contrôle est simple : on rapproche `show user local` de la liste du personnel.
:::

### L'annuaire : une seule source de vérité

La Caisse possède déjà la liste de ses employés, avec leurs mots de passe et leurs services : c'est l'**annuaire**. Chez Clairval, comme dans la plupart des entreprises, il s'agit d'**Active Directory**, sur le serveur Windows `SRV-AD`. Autant le lui demander !

On lui parle avec un protocole standard, **LDAP** (*Lightweight Directory Access Protocol*). Un annuaire LDAP est un arbre, et chaque objet y a une adresse complète, son **DN** (*Distinguished Name*). Celle de Rosalie se lit de droite à gauche, comme une adresse postale :

```text
CN=Rosalie Menard,OU=Agence,DC=clairval,DC=lan
   la personne     le service   le domaine clairval.lan
```

Déclarons l'annuaire au FortiGate :

```fortios
FGT-CLV # config user ldap
FGT-CLV (ldap) # edit "AD-CLAIRVAL"
new entry 'AD-CLAIRVAL' added
FGT-CLV (AD-CLAIRVAL) # set server "10.60.30.10"
FGT-CLV (AD-CLAIRVAL) # set cnid "sAMAccountName"
FGT-CLV (AD-CLAIRVAL) # set dn "DC=clairval,DC=lan"
FGT-CLV (AD-CLAIRVAL) # set type regular
FGT-CLV (AD-CLAIRVAL) # set username "CN=svc-fortigate,CN=Users,DC=clairval,DC=lan"
FGT-CLV (AD-CLAIRVAL) # set password "Lecture#2026"
FGT-CLV (AD-CLAIRVAL) # next
FGT-CLV (ldap) # end
```

Ligne à ligne :

- `server` : l'adresse de l'annuaire ;
- `dn` : la branche où chercher. Ici, la racine du domaine : on cherche partout ;
- `cnid "sAMAccountName"` : l'attribut qui contient l'identifiant de connexion. Rosalie ne tape pas `Rosalie Menard`, elle tape `rosalie.menard`, et c'est dans cet attribut que Windows le range ;
- `type regular` : la façon de procéder. Le FortiGate se présente d'abord avec un **compte de service**, cherche l'utilisateur, puis vérifie son mot de passe ;
- `username` et `password` : ce compte de service.

::: warning
Ce compte de service est enregistré dans la configuration du pare-feu, donc dans toutes ses sauvegardes. Il ne doit servir qu'à **lire** l'annuaire. On voit régulièrement `Administrator` à cet endroit : une sauvegarde de pare-feu égarée, et c'est tout le domaine qui est perdu.
:::

FortiOS propose une commande pour essayer sans déranger personne. Profitons-en : c'est là qu'on règle les problèmes, pas devant le guichet un lundi matin.

```fortios
FGT-CLV # diagnose test authserver ldap AD-CLAIRVAL rosalie.menard Guichet#2026
authenticate 'rosalie.menard' against 'AD-CLAIRVAL' succeeded!
Group membership(s) - CN=Domain Users,CN=Users,DC=clairval,DC=lan
                      CN=GG-Guichet,OU=Agence,DC=clairval,DC=lan
```

Le mot de passe est bon, et l'annuaire a répondu bien plus : la liste des **groupes** de Rosalie. Gardez-la en tête, elle va nous servir dans une minute. Avec un mauvais mot de passe :

```fortios
FGT-CLV # diagnose test authserver ldap AD-CLAIRVAL rosalie.menard Printemps2026
authenticate 'rosalie.menard' against 'AD-CLAIRVAL' failed!
```

::: info
En cas d'échec, la commande ne dit pas *pourquoi*. Il y a quatre suspects : le serveur ne répond pas, le compte de service est refusé, l'utilisateur est introuvable sous le `dn` indiqué, ou son mot de passe est faux. On les élimine dans cet ordre, en commençant par un simple `execute ping`.
:::

### Pas de mots de passe en clair

Il y a un détail gênant. En LDAP simple, sur le port 389, le mot de passe de Rosalie voyage **en clair** entre le pare-feu et l'annuaire. Quiconque écoute le câble le lit. La version chiffrée s'appelle **LDAPS** ; une ligne suffit :

```fortios
FGT-CLV # config user ldap
FGT-CLV (ldap) # edit "AD-CLAIRVAL"
FGT-CLV (AD-CLAIRVAL) # set secure ldaps
port is set to default 636.
FGT-CLV (AD-CLAIRVAL) # next
FGT-CLV (ldap) # end
FGT-CLV # diagnose test authserver ldap AD-CLAIRVAL rosalie.menard Guichet#2026
authenticate 'rosalie.menard' against 'AD-CLAIRVAL' succeeded!
Group membership(s) - CN=Domain Users,CN=Users,DC=clairval,DC=lan
                      CN=GG-Guichet,OU=Agence,DC=clairval,DC=lan
```

FortiOS nous prévient qu'il a changé le port tout seul : LDAPS utilise le **636**. Et le test passe toujours.

::: warning
Le trafic est maintenant chiffré, mais **avec qui** ? Tant qu'on n'a pas indiqué d'autorité de certification (`set ca-cert`), le FortiGate accepte n'importe quel certificat, y compris celui d'un imposteur. En production, on importe l'autorité qui a signé le certificat de l'annuaire et on la désigne ici. Le contrôle `server-identity-check`, actif par défaut, vérifie alors aussi que le **nom** correspond.
:::

### Des groupes de l'annuaire aux groupes du pare-feu

Le FortiGate sait vérifier un mot de passe. Il reste à lui dire **qui a droit à quoi**. Nous n'allons pas nommer les gens un par un : nous allons nous appuyer sur les groupes que l'annuaire tient déjà à jour, `GG-Guichet` et `GG-Conseil`.

```fortios
FGT-CLV # config user group
FGT-CLV (group) # edit "GRP-Guichet"
new entry 'GRP-Guichet' added
FGT-CLV (GRP-Guichet) # set member "AD-CLAIRVAL"
FGT-CLV (GRP-Guichet) # config match
FGT-CLV (match) # edit 1
new entry '1' added
FGT-CLV (1) # set server-name "AD-CLAIRVAL"
FGT-CLV (1) # set group-name "CN=GG-Guichet,OU=Agence,DC=clairval,DC=lan"
FGT-CLV (1) # next
FGT-CLV (match) # end
FGT-CLV (GRP-Guichet) # next
FGT-CLV (group) # edit "GRP-Conseil"
new entry 'GRP-Conseil' added
FGT-CLV (GRP-Conseil) # set member "AD-CLAIRVAL"
FGT-CLV (GRP-Conseil) # config match
FGT-CLV (match) # edit 1
new entry '1' added
FGT-CLV (1) # set server-name "AD-CLAIRVAL"
FGT-CLV (1) # set group-name "CN=GG-Conseil,OU=Agence,DC=clairval,DC=lan"
FGT-CLV (1) # next
FGT-CLV (match) # end
FGT-CLV (GRP-Conseil) # next
FGT-CLV (group) # end
```

Un groupe du pare-feu contient un **serveur** (`member "AD-CLAIRVAL"`) et, dans `config match`, le DN du groupe demandé. Traduction : « est membre de `GRP-Guichet` toute personne que l'annuaire reconnaît **et** range dans `GG-Guichet` ».

::: warning
Oublier le `config match` est une erreur redoutable : le groupe contient alors **tous** les comptes de l'annuaire. Tout fonctionne, personne ne se plaint, et l'agent d'entretien a les droits du guichet.
:::

Appliquons ce groupe à la politique de sortie :

```fortios
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 1
FGT-CLV (1) # set groups "GRP-Guichet"
FGT-CLV (1) # next
FGT-CLV (policy) # end
FGT-CLV # config user setting
FGT-CLV (setting) # set auth-timeout 480
FGT-CLV (setting) # end
FGT-CLV # show firewall policy 1
config firewall policy
    edit 1
        set name "Agents-vers-Internet"
        set uuid 425951d8-8f9d-7513-924b-f97c3c22a186
        set srcintf "AGENTS"
        set dstintf "wan1"
        set srcaddr "all"
        set dstaddr "all"
        set service "ALL"
        set schedule "always"
        set action accept
        set nat enable
        set logtraffic all
        set groups "GRP-Guichet"
    next
end
```

Une ligne de plus, `set groups "GRP-Guichet"`, et tout change : la politique ne se contente plus d'une adresse, elle exige une identité. (Nous en profitons pour porter à huit heures, soit une journée de travail, la durée au bout de laquelle un poste inactif doit se réidentifier.)

### Le portail captif

Rosalie ouvre son journal habituel :

```console
root@pc-guichet:~# curl -sS -m 5 -i http://actualites.example.com/
HTTP/1.1 303 See Other
Location: http://10.60.10.1:1000/fgtauth
Content-Type: text/html
Content-Length: 0
Connection: close
```

Pas de journal : une **redirection** vers `10.60.10.1:1000`, une page servie par le FortiGate lui-même. Dans un navigateur, Rosalie verrait apparaître un formulaire lui demandant son identifiant. C'est le **portail captif**, le même principe que dans les hôtels et les gares.

Répondons au formulaire. Nous le faisons ici avec `curl`, mais c'est exactement ce que fait le bouton « Continuer ». D'abord avec un mauvais mot de passe :

```console
root@pc-guichet:~# curl -sS -m 5 --data-urlencode "username=rosalie.menard" --data-urlencode "password=Printemps2026" http://10.60.10.1:1000/fgtauth
<html><head><title>Firewall Authentication</title></head><body><h1>Authentication failed</h1><p>Firewall authentication failed. Please try again.</p></body></html>
```

Puis avec le bon, et dans la foulée, le journal :

```console
root@pc-guichet:~# curl -sS -m 5 --data-urlencode "username=rosalie.menard" --data-urlencode "password=Guichet#2026" http://10.60.10.1:1000/fgtauth
<html><head><title>Firewall Authentication</title></head><body><h1>Authentication successful</h1><p>Welcome, rosalie.menard.</p></body></html>
root@pc-guichet:~# curl -sS -m 5 http://actualites.example.com/
<html><body><h1>Le Journal du Port</h1></body></html>
```

Bienvenue, Rosalie. Le FortiGate a interrogé l'annuaire, puis noté dans un carnet que l'adresse `10.60.10.10` est, pour l'instant, celle de Rosalie. Elle n'aura plus à s'identifier tant qu'elle travaille.

Au tour de Hugo, qui est conseiller :

```console
root@pc-conseil:~# curl -sS -m 5 --data-urlencode "username=hugo.delmas" --data-urlencode "password=Conseil#2026" http://10.60.40.1:1000/fgtauth
<html><head><title>Firewall Authentication</title></head><body><h1>Authentication successful</h1><p>Welcome, hugo.delmas.</p></body></html>
root@pc-conseil:~# curl -sS -m 5 http://actualites.example.com/; echo "[code=$?]"
[code=0]
```

Voilà un cas intéressant. Son mot de passe est bon, le portail l'accueille… et le journal ne s'affiche pas. Hugo est bien **authentifié** (on sait qui il est), mais il n'est pas **autorisé** (il n'est pas dans le bon groupe). Ces deux mots se ressemblent, et toute la sécurité tient dans leur différence. Le carnet du FortiGate montre les deux :

```fortios
FGT-CLV # diagnose firewall auth list
10.60.10.10, rosalie.menard
	type: fw, id: 0, duration: 0, idled: 0
	expire: 28799, allow-idle: 28800
	server: AD-CLAIRVAL
	packets: in 1 out 0, bytes: in 60 out 0
	group_id: 4
	group_name: GRP-Guichet
10.60.40.10, hugo.delmas
	type: fw, id: 0, duration: 0, idled: 0
	expire: 28799, allow-idle: 28800
	server: AD-CLAIRVAL
	packets: in 0 out 0, bytes: in 0 out 0
	group_id: 5
	group_name: GRP-Conseil
----- 2 listed, 0 filtered ------
```

Chacun avec son adresse, son annuaire et son groupe. Les conseillers ont bien sûr droit au web : ajoutons leur groupe, ainsi que celui des stagiaires.

```fortios
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 1
FGT-CLV (1) # set groups "GRP-Guichet" "GRP-Conseil" "GRP-Stagiaires"
FGT-CLV (1) # next
FGT-CLV (policy) # end
```

```console
root@pc-conseil:~# curl -sS -m 5 --data-urlencode "username=hugo.delmas" --data-urlencode "password=Conseil#2026" http://10.60.40.1:1000/fgtauth
<html><head><title>Firewall Authentication</title></head><body><h1>Authentication successful</h1><p>Welcome, hugo.delmas.</p></body></html>
root@pc-conseil:~# curl -sS -m 5 http://actualites.example.com/
<html><body><h1>Le Journal du Port</h1></body></html>
```

### Des journaux qui portent un nom

C'est ici que l'auditeur sourit. Au chapitre 9, nos journaux disaient « `192.168.10.10` a visité… ». Voyons ce qu'ils racontent maintenant. D'abord les identifications :

```fortios
FGT-CLV # execute log filter reset
FGT-CLV # execute log filter category 1
FGT-CLV # execute log filter field subtype user
FGT-CLV # execute log display
4 logs found.
4 logs returned.
100.0% of logs has been searched.

1: date=2026-12-23 time=06:10:00 eventtime=1798002600909460200 logid="0102043009" type="event" subtype="user" level="notice" vd="root" devname="FGT-CLV" devid="FGVMEV0025209356" logdesc="Authentication failed" srcip=10.60.10.10 user="rosalie.menard" group="N/A" authproto="HTTP(10.60.10.10)" action="authentication" status="failure" reason="N/A" msg="User rosalie.menard failed in authentication"
2: date=2026-12-23 time=06:10:00 eventtime=1798002600910412300 logid="0102043008" type="event" subtype="user" level="notice" vd="root" devname="FGT-CLV" devid="FGVMEV0025209356" logdesc="Authentication success" srcip=10.60.10.10 user="rosalie.menard" group="GRP-Guichet" authproto="HTTP(10.60.10.10)" action="authentication" status="success" reason="N/A" msg="User rosalie.menard succeeded in authentication"
3: date=2026-12-23 time=06:10:00 eventtime=1798002600911589600 logid="0102043008" type="event" subtype="user" level="notice" vd="root" devname="FGT-CLV" devid="FGVMEV0025209356" logdesc="Authentication success" srcip=10.60.40.10 user="hugo.delmas" group="GRP-Conseil" authproto="HTTP(10.60.40.10)" action="authentication" status="success" reason="N/A" msg="User hugo.delmas succeeded in authentication"
4: date=2026-12-23 time=06:10:00 eventtime=1798002600912638700 logid="0102043008" type="event" subtype="user" level="notice" vd="root" devname="FGT-CLV" devid="FGVMEV0025209356" logdesc="Authentication success" srcip=10.60.40.10 user="hugo.delmas" group="GRP-Conseil" authproto="HTTP(10.60.40.10)" action="authentication" status="success" reason="N/A" msg="User hugo.delmas succeeded in authentication"
```

Un échec, puis des succès, avec le nom, le poste et l'heure. Dix échecs en une minute sur le même nom, et vous tenez une tentative d'intrusion. Et le trafic lui-même ?

```console
root@pc-guichet:~# curl -sS -m 5 http://actualites.example.com/
<html><body><h1>Le Journal du Port</h1></body></html>
```

```fortios
FGT-CLV # execute log filter reset
FGT-CLV # execute log filter category 0
FGT-CLV # execute log filter field user "rosalie.menard"
FGT-CLV # execute log display
[... 5 lignes omises ...]
2: date=2026-12-23 time=06:10:01 eventtime=1798002601913153000 logid="0000000013" type="traffic" subtype="forward" level="notice" vd="root" devname="FGT-CLV" devid="FGVMEV0025209356" sessionid=3 srcip=10.60.10.10 srcport=33722 srcintf="VLAN-GUICHET" dstip=198.51.100.20 dstport=80 dstintf="wan1" proto=6 policyid=1 policyname="Agents-vers-Internet" service="HTTP" user="rosalie.menard" group="GRP-Guichet" authserver="AD-CLAIRVAL" trandisp="snat" transip=203.0.113.18 transport=33722 action="close" duration=1 sentbyte=405 rcvdbyte=558 sentpkt=6 rcvdpkt=5
```

`user="rosalie.menard" group="GRP-Guichet"` : la ligne ne désigne plus une machine, mais une personne.

::: audit
Un journal nominatif est une donnée personnelle. Avant de l'activer, l'entreprise doit informer ses employés, fixer une durée de conservation et limiter le nombre de personnes qui peuvent le lire. L'auditeur vérifie les deux côtés : que la trace existe, **et** qu'elle est protégée.
:::

### Trois questions qu'on me pose souvent

**Le formulaire est en HTTP, donc le mot de passe passe en clair entre le poste et le pare-feu ?** Oui, par défaut. `config user setting`, puis `set auth-secure-http enable`, fait basculer le portail en HTTPS. En production, c'est obligatoire.

**Et RADIUS ?** C'est l'autre grand protocole d'authentification, très utilisé pour le Wi-Fi et les accès des administrateurs. On déclare le serveur avec `config user radius`, on le met dans un groupe exactement comme l'annuaire, et le reste du chapitre ne change pas d'une ligne. La correspondance se fait alors sur un nom de groupe que le serveur renvoie dans sa réponse.

**Les employés ont déjà tapé leur mot de passe en ouvrant Windows. Faut-il vraiment recommencer ?** Non : **FSSO** (*Fortinet Single Sign-On*) lit les ouvertures de session dans l'annuaire et remplit le carnet tout seul. Il demande un agent installé côté Windows, que nous n'avons pas ici ; mais les groupes et les politiques, eux, s'écrivent de la même manière.

### Exercices

1. Un guichetier change de service et rejoint les conseillers. Que faut-il modifier sur le FortiGate ?
2. La commande `diagnose test authserver` réussit, mais le portail laisse l'utilisateur dehors. Où cherchez-vous ?
3. Le voisin de Rosalie s'assoit à son poste pendant sa pause et navigue. Sous quel nom apparaît-il ? Citez deux mesures, dont une qui ne touche pas au pare-feu.

::: summary
- Une adresse IP désigne une machine ; pour connaître la **personne**, il faut une authentification.
- Les **comptes locaux** conviennent aux exceptions ; pour les employés, on interroge l'**annuaire** (LDAP, de préférence **LDAPS**) avec un compte de service en lecture seule.
- Un groupe du pare-feu s'appuie sur un groupe de l'annuaire grâce à `config match` ; sans `match`, il contient **tout le monde**.
- `set groups` dans une politique déclenche le **portail captif**, et les journaux deviennent nominatifs.
- **Authentifié** n'est pas **autorisé** : le mot de passe dit qui vous êtes, le groupe dit ce que vous pouvez faire.
- `diagnose test authserver ldap` et `diagnose firewall auth list` sont les deux outils du dépannage.
:::
