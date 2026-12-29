## Les noms

Inès arrive avec un problème. Le site d'essai fonctionne parfaitement quand elle tape `https://boutique.combelune.example`, et affiche une alerte rouge quand elle tape `https://192.168.60.20`. « Pourtant, c'est la même machine ! »

Oui. Mais ce n'est pas le même **nom**. Et un certificat ne parle pas des machines, il parle des noms.

### La question du client

Quand un navigateur se connecte, il connaît une chose : **ce que vous avez tapé**. Il reçoit un certificat, et il cherche ce nom dedans. À la lettre. S'il ne le trouve pas, il refuse, même si tout le reste est parfait.

`openssl` sait poser la même question. Reprenons le certificat de l'étal, qui contient `etal.combelune.example`, `*.marches.combelune.example` et `192.168.50.10` :

```console
root@pc-admin:~/atelier# openssl x509 -in etal.crt -noout -checkhost etal.combelune.example
Hostname etal.combelune.example does match certificate
root@pc-admin:~/atelier# openssl x509 -in etal.crt -noout -checkhost lons.marches.combelune.example
Hostname lons.marches.combelune.example does match certificate
root@pc-admin:~/atelier# openssl x509 -in etal.crt -noout -checkhost marches.combelune.example
Hostname marches.combelune.example does NOT match certificate
root@pc-admin:~/atelier# openssl x509 -in etal.crt -noout -checkhost place.lons.marches.combelune.example
Hostname place.lons.marches.combelune.example does NOT match certificate
root@pc-admin:~/atelier# openssl x509 -in etal.crt -noout -checkip 192.168.50.10
IP 192.168.50.10 does match certificate
```

Les deux premières réponses sont sans surprise. Les suivantes méritent que l'on s'y arrête.

### L'étoile remplace un étage, et un seul

`*.marches.combelune.example` est un certificat **générique** (*wildcard*). L'étoile vaut pour **exactement un** morceau de nom :

| Nom demandé | Couvert ? | Pourquoi |
| --- | --- | --- |
| `lons.marches.combelune.example` | oui | l'étoile vaut `lons` |
| `marches.combelune.example` | **non** | l'étoile ne vaut pas « rien » |
| `place.lons.marches.combelune.example` | **non** | l'étoile ne vaut pas deux étages |

Celui qui veut couvrir aussi le nom nu doit l'ajouter en toutes lettres à la liste.

::: question
Alors pourquoi ne pas prendre une étoile partout, et n'avoir qu'un seul certificat ?
:::

Parce qu'un seul certificat, c'est une seule clé privée, copiée sur dix serveurs. Le jour où le plus négligé des dix se fait voler sa clé, le voleur peut se faire passer pour les neuf autres. Un certificat générique se justifie quand les noms se créent à la volée. Pour trois serveurs connus, faites trois certificats : ils ne coûtent rien, c'est vous l'autorité.

### Les adresses sont une autre boîte

`IP:192.168.50.10` n'est pas un nom, c'est une **adresse**, et elle est rangée dans une case à part. Écrire l'adresse dans la case des noms (`DNS:192.168.50.10`) ne fonctionne pas : le client cherche au bon endroit, ou pas du tout. Voilà l'explication du problème d'Inès : son certificat n'avait aucune case `IP`.

La liste s'appelle `subjectAltName`, abrégée **SAN** dans toutes les conversations. Elle accepte quatre sortes d'entrées utiles :

- `DNS:` un nom de machine ;
- `IP:` une adresse ;
- `email:` une adresse de courrier ;
- `URI:` une adresse complète, utilisée entre logiciels.

### Le common name est mort (mais il bouge encore)

Pendant longtemps, le nom du serveur s'écrivait dans le `CN` du titulaire. C'était bancal : un `CN` est un nom usuel, fait pour les humains, et il n'y en a qu'un. La liste SAN l'a remplacé.

Regardez bien ce qui suit. Le premier certificat n'a qu'un `CN`. Le second a le même `CN`, **plus** une liste SAN qui dit autre chose :

```console
root@pc-admin:~/atelier# openssl req -x509 -key etal.key -out ancien.crt -subj '/CN=etal.combelune.example'
root@pc-admin:~/atelier# openssl req -x509 -key etal.key -out trompeur.crt -subj '/CN=etal.combelune.example' -addext 'subjectAltName=DNS:autre.combelune.example'
root@pc-admin:~/atelier# openssl x509 -in ancien.crt -noout -checkhost etal.combelune.example
Hostname etal.combelune.example does match certificate
root@pc-admin:~/atelier# openssl x509 -in trompeur.crt -noout -checkhost etal.combelune.example
Hostname etal.combelune.example does NOT match certificate
```

Vous avez vu ?

- Sans liste SAN, `openssl` se rabat sur le `CN`, par nostalgie. Votre navigateur, lui, ne le fait plus : Chrome a arrêté en 2017, les autres ont suivi.
- Dès qu'une liste SAN existe, le `CN` est **ignoré**, même s'il est juste.

::: remember
Mettez **tous** les noms dans `subjectAltName`, y compris celui que vous avez déjà mis dans le `CN`. Le `CN` est une étiquette pour les humains.
:::

::: warning
Un certificat est public. Ceux des autorités publiques sont même publiés dans des registres que n'importe qui peut fouiller (chapitre 39). `projet-rachat-du-voisin.combelune.example` est donc un très mauvais nom de serveur, si le rachat est secret.
:::

::: summary
- Le client compare le nom **qu'il a demandé** à la liste `subjectAltName` du certificat. Pas à l'adresse de la machine.
- L'étoile vaut exactement un étage. Elle partage une clé entre plusieurs machines : à utiliser avec parcimonie.
- Un nom va dans `DNS:`, une adresse dans `IP:`.
- Le `CN` n'est plus lu par les navigateurs. Dès qu'une liste SAN existe, elle seule compte.
- `openssl x509 -checkhost` et `-checkip` posent la question sans navigateur.
:::
