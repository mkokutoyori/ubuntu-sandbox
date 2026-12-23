## TP : la mise en service de Clairval

L'agence ouvre demain. Au moment où vous rangez vos câbles, Rosalie Ménard vous tend une dernière liste, griffonnée sur un coin de guichet : les demandes de la direction. À vous de jouer !

### Les consignes

1. L'espace documentaire (`172.16.60.20`) contient des dossiers de clients. **Seuls les guichets** doivent pouvoir le consulter depuis l'agence : ni les conseillers, ni les visiteurs.
2. La borne des visiteurs doit être protégée des virus, et ne doit pas servir à faire du SSH.
3. Les visiteurs ne sont pas des employés : leur trafic ne doit **pas** être déchiffré, et aucun certificat ne sera installé sur la borne.
4. Prouvez chaque point par un test, **y compris les refus**.

Repartez du point de contrôle `15-clairval-inspection.json`. Quelques indices si vous êtes bloqué :

- la zone `AGENTS` contient les guichets **et** les conseillers : l'interface ne suffira pas à les distinguer ;
- vous avez déjà créé tous les profils nécessaires ;
- relisez la question 3 du chapitre 24.

Je vous laisse chercher. Vraiment !

### Correction

#### L'espace documentaire

Le poste ne fait pas la personne : c'est le **groupe** de l'annuaire qui distingue un guichetier d'un conseiller. Commençons par identifier nos deux cobayes, puisque réimporter un laboratoire vide le carnet des identités :

```console
root@pc-guichet:~# curl -sS -m 5 --data-urlencode "username=rosalie.menard" --data-urlencode "password=Guichet#2026" http://10.60.10.1:1000/fgtauth
<html><head><title>Firewall Authentication</title></head><body><h1>Authentication successful</h1><p>Welcome, rosalie.menard.</p></body></html>
```

```console
root@pc-conseil:~# curl -sS -m 5 --data-urlencode "username=hugo.delmas" --data-urlencode "password=Conseil#2026" http://10.60.40.1:1000/fgtauth
<html><head><title>Firewall Authentication</title></head><body><h1>Authentication successful</h1><p>Welcome, hugo.delmas.</p></body></html>
```

Puis une politique au plus juste : un groupe, une destination, un service.

```fortios
FGT-CLV # config firewall address
FGT-CLV (address) # edit "SRV-DOC"
new entry 'SRV-DOC' added
FGT-CLV (SRV-DOC) # set subnet 172.16.60.20 255.255.255.255
FGT-CLV (SRV-DOC) # next
FGT-CLV (address) # end
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 20
new entry '20' added
FGT-CLV (20) # set name "Guichet-vers-Documents"
FGT-CLV (20) # set srcintf "AGENTS"
FGT-CLV (20) # set dstintf "port2"
FGT-CLV (20) # set srcaddr "all"
FGT-CLV (20) # set dstaddr "SRV-DOC"
FGT-CLV (20) # set service "HTTP"
FGT-CLV (20) # set groups "GRP-Guichet"
FGT-CLV (20) # set schedule "always"
FGT-CLV (20) # set action accept
FGT-CLV (20) # set logtraffic all
FGT-CLV (20) # next
FGT-CLV (policy) # end
```

Rosalie, du guichet :

```console
root@pc-guichet:~# curl -sS -m 5 http://172.16.60.20/
<html><body><h1>Agence de Clairval - espace documentaire</h1></body></html>
```

Hugo, conseiller :

```console
root@pc-conseil:~# curl -sS -m 5 http://172.16.60.20/; echo "[code=$?]"
[code=0]
```

Aucune page : le pare-feu lui propose seulement de s'identifier sous un autre nom. Quant à la borne :

```console
root@pc-visiteur:~# curl -sS -m 5 http://172.16.60.20/; echo "[code=$?]"
curl: (28) Failed to connect to 172.16.60.20 port 80 after 5000 ms: Timeout was reached
[code=28]
```

Le délai s'écoule, sans aucune réponse. Pourquoi cette différence avec Hugo ? Parce que, pour lui, une politique *pourrait* convenir s'il était quelqu'un d'autre : le portail se propose. Pour la borne, aucune politique n'existe, authentifié ou non : c'est le refus implicite, silencieux.

::: info
Avez-vous écrit `set dstaddr "all"` ? Cela fonctionne… et cela ouvre aussi le serveur de rendez-vous et tout ce qu'on ajoutera un jour dans la DMZ. Un objet par serveur, c'est trois lignes de plus et un constat d'audit de moins.
:::

#### La borne des visiteurs

```fortios
FGT-CLV # config firewall policy
FGT-CLV (policy) # edit 2
FGT-CLV (2) # set utm-status enable
FGT-CLV (2) # set inspection-mode proxy
FGT-CLV (2) # set av-profile "AV-Clairval"
FGT-CLV (2) # set application-list "APPLIS-Agents"
FGT-CLV (2) # set ssl-ssh-profile "certificate-inspection"
FGT-CLV (2) # next
FGT-CLV (policy) # end
```

Tout est là : l'antivirus, le contrôle des applications, et `certificate-inspection`, qui lit le nom des sites sans ouvrir les conversations.

```console
root@pc-visiteur:~# curl -sS -m 5 http://actualites.example.com/facture.txt
<html><head><title>High Security Alert</title></head><body><h1>High Security Alert</h1><p>You are not permitted to download the file because it is infected with the virus "EICAR_TEST_FILE".</p></body></html>
```

Le virus est arrêté en HTTP. Vérifions que nous n'avons pas déchiffré ce visiteur à son insu :

```console
root@pc-visiteur:~# curl -sSv -m 5 https://actualites.example.com/ 2>&1 | grep -E "subject:|issuer:|problem|<h1>"
*  subject: CN=actualites.example.com
*  issuer: CN=Autorite Publique de Test
<html><body><h1>Le Journal du Port</h1></body></html>
```

L'émetteur est l'autorité d'origine : le trafic HTTPS passe **intact**.

::: question
Mais alors, un virus en HTTPS atteindrait la borne ?
:::

Oui. C'est un **choix**, et un auditeur le relèvera : il faut savoir l'expliquer. Déchiffrer les communications de clients qui n'ont rien signé serait bien plus grave que le risque couvert. On compense autrement : la borne est isolée dans son VLAN, elle ne joint rien d'interne, et l'on y installe un antivirus local et une remise à zéro quotidienne. Une mesure qui compense une faiblesse assumée s'appelle un **contrôle compensatoire** ; gardez l'expression, elle vous servira en partie 8, au moment de l'audit.

#### Le bilan

```fortios
FGT-CLV # show firewall policy
config firewall policy
    edit 1
        set name "Agents-vers-Internet"
        set uuid 425951d8-8f9d-7513-924b-f97c3c22a186
        set srcintf "AGENTS"
        set dstintf "wan1"
        set srcaddr "all"
        set dstaddr "all"
        set service "HTTP" "HTTPS"
        set schedule "always"
        set action accept
        set nat enable
        set ippool enable
        set poolname "SORTIE-AGENTS"
        set logtraffic all
        set groups "GRP-Guichet" "GRP-Conseil" "GRP-Stagiaires"
        set utm-status enable
        set av-profile "AV-Clairval"
        set application-list "APPLIS-Agents"
        set ssl-ssh-profile "INSPECTION-Clairval"
        set inspection-mode proxy
    next
    edit 2
        set name "Visiteurs-vers-Internet"
        set uuid 45595691-89ee-97dd-1dc5-4ed4f70ef0b3
        set srcintf "VLAN-VISITEURS"
        set dstintf "wan1"
        set srcaddr "all"
        set dstaddr "all"
        set service "HTTP" "HTTPS"
        set schedule "always"
        set action accept
        set nat enable
        set logtraffic all
        set utm-status enable
        set av-profile "AV-Clairval"
        set application-list "APPLIS-Agents"
        set ssl-ssh-profile "certificate-inspection"
        set inspection-mode proxy
    next
    edit 10
        set name "Internet-vers-DMZ"
        set uuid 5a9bf038-abf1-d979-6474-ae0fcafcbcfa
        set srcintf "wan1"
        set dstintf "port2"
        set srcaddr "all"
        set dstaddr "SERVICES-PUBLIES"
        set service "HTTP"
        set schedule "always"
        set action accept
        set logtraffic all
        set utm-status enable
        set ips-sensor "IPS-Publication"
        set inspection-mode flow
    next
    edit 11
        set name "Agents-vers-site-public"
        set uuid 5b9bf1cb-2f01-1791-12a7-0242978d1350
        set srcintf "AGENTS"
        set dstintf "port2"
        set srcaddr "all"
        set dstaddr "VIP-RDV"
        set service "HTTP"
        set schedule "always"
        set action accept
        set logtraffic all
    next
    edit 20
        set name "Guichet-vers-Documents"
        set uuid cca35f73-9c5f-85bd-808e-9bcc6396242b
        set srcintf "AGENTS"
        set dstintf "port2"
        set srcaddr "all"
        set dstaddr "SRV-DOC"
        set service "HTTP"
        set schedule "always"
        set action accept
        set logtraffic all
        set groups "GRP-Guichet"
    next
end
```

Lisez cette liste comme le ferait un auditeur, politique par politique : d'où, vers où, qui, quoi, avec quelles protections, avec quels journaux ? Chacune a un nom qui dit ce qu'elle fait, et chacune peut être justifiée en une phrase. C'est le signe d'une configuration saine.

### Pour aller plus loin

- La politique 11 permet aux agents d'ouvrir le site public. Elle n'a pas de groupe : est-ce un oubli, ou est-ce volontaire ?
- Un conseiller promu responsable doit accéder à l'espace documentaire. Comment faire **sans toucher au pare-feu** ?
- La politique 20 n'a aucun profil de sécurité. Lequel ajouteriez-vous en premier, et pourquoi ?

Le point de contrôle `16-clairval-tp.json` contient la correction complète.

::: summary
- Le **groupe** distingue des personnes qui partagent un réseau.
- Un refus **avec portail** signifie qu'une politique existe pour quelqu'un d'autre ; un refus **silencieux** signifie qu'il n'en existe aucune.
- On ne déchiffre pas le trafic de personnes qui n'ont pas été informées : on **isole** et on compense.
- Une bonne politique se justifie en une phrase.
:::
