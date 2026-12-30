## Distribuer la confiance

Notre autorité fonctionne, elle est en règle, elle a une vitrine. Et **personne ne la croit**. Aucune machine au monde n'a jamais entendu parler de `Combelune Racine R1`.

Chaque système possède un **magasin de confiance** : une liste de racines qu'il croit d'avance. Celles des grandes autorités publiques y sont à la livraison, un peu plus de cent. Pour que nos machines croient notre racine, il faut l'y ajouter. C'est le seul moment de l'histoire où la confiance ne vient pas des mathématiques, mais d'un être humain qui décide.

::: remember
Un magasin de confiance ne contient que des **racines**. Pas l'émettrice, pas la boutique. L'émettrice, ce sont les serveurs qui la présentent (chapitre 18).
:::

### Sur Linux

Sur `PC-ADMIN` :

```console
root@pc-admin:~/atelier# curl -s -o /usr/local/share/ca-certificates/combelune-r1.der http://pki.combelune.example/racine-r1.crt
root@pc-admin:~/atelier# cd /usr/local/share/ca-certificates
root@pc-admin:/usr/local/share/ca-certificates# openssl x509 -inform DER -in combelune-r1.der -out combelune-r1.crt
root@pc-admin:/usr/local/share/ca-certificates# rm combelune-r1.der
root@pc-admin:/usr/local/share/ca-certificates# openssl x509 -in combelune-r1.crt -noout -fingerprint -sha256
sha256 Fingerprint=BA:11:B0:5B:F9:E9:47:40:3D:53:7D:CF:F9:A8:B1:39:60:74:94:5A:EE:24:A9:2B:09:13:FC:F3:14:D7:3D:85
```

Et maintenant, le geste que presque personne ne fait : **sortez le procès-verbal**, et comparez l'empreinte. Celle-ci vient d'arriver par le réseau, en HTTP, sans aucune protection. L'autre est sur du papier, écrite dans la cave. Elles sont égales, on peut installer.

```console
root@pc-admin:/usr/local/share/ca-certificates# update-ca-certificates
Updating certificates in /etc/ssl/certs...
1 added, 0 removed; done.
Running hooks in /etc/ca-certificates/update.d...
done.
rehash: warning: skipping ca-certificates.crt,it does not contain exactly one certificate or CRL
root@pc-admin:/usr/local/share/ca-certificates# ls -l /etc/ssl/certs | grep -i combelune
lrwxrwxrwx 1 root root  16 Jan  5 08:00 45bf1ee6.0 -> combelune-r1.pem
lrwxrwxrwx 1 root root  49 Jan  5 08:00 combelune-r1.pem -> /usr/local/share/ca-certificates/combelune-r1.crt
```

`1 added`. Le dossier `/usr/local/share/ca-certificates/` est l'endroit prévu pour nos ajouts, à deux conditions : du **PEM**, et l'extension **`.crt`**. Un fichier `.pem` y serait ignoré sans un mot. La commande a fabriqué deux liens, dont un au nom étrange, `45bf1ee6.0` : c'est l'empreinte du **nom** de la racine, qui permet à `openssl` de la retrouver sans parcourir tout le dossier.

L'avertissement de `rehash` au sujet de `ca-certificates.crt` est habituel : ce fichier-là contient toutes les racines collées, on peut l'ignorer.

```console
root@pc-admin:/usr/local/share/ca-certificates# cd /root/atelier
root@pc-admin:~/atelier# scp root@srv-ac:/root/emettrice/boutique.crt root@srv-ac:/root/emettrice/emettrice.crt .
boutique.crt                                 100% 1176     1.2KB/s   00:00
emettrice.crt                                100% 1021     1.0KB/s   00:00
root@pc-admin:~/atelier# openssl verify -untrusted emettrice.crt boutique.crt
boutique.crt: OK
```

Plus besoin de `-CAfile` : la machine connaît la racine.

### Partout ailleurs

Les deux serveurs aussi auront à vérifier des certificats. On ne va pas le faire à la main deux fois :

```console
root@pc-admin:~/atelier# for serveur in srv-ac srv-web; do
  scp /usr/local/share/ca-certificates/combelune-r1.crt root@$serveur:/usr/local/share/ca-certificates/
  ssh root@$serveur update-ca-certificates
done
combelune-r1.crt                             100%  786     0.8KB/s   00:00
Updating certificates in /etc/ssl/certs...
1 added, 0 removed; done.
Running hooks in /etc/ca-certificates/update.d...
done.
rehash: warning: skipping ca-certificates.crt,it does not contain exactly one certificate or CRL
combelune-r1.crt                             100%  786     0.8KB/s   00:00
Updating certificates in /etc/ssl/certs...
1 added, 0 removed; done.
Running hooks in /etc/ca-certificates/update.d...
done.
rehash: warning: skipping ca-certificates.crt,it does not contain exactly one certificate or CRL
```

Deux machines, une boucle. Pour deux cents, on prendra un outil de gestion de parc. Mais la question à se poser est la même : *qui a vérifié l'empreinte, et quand ?* Ici, vous, il y a cinq minutes, avant de copier.

Le client d'Internet, lui, a téléchargé la racine tout seul au chapitre précédent :

```console
root@pc-client:~/achats# openssl x509 -inform DER -in racine-r1.crt -out /usr/local/share/ca-certificates/combelune-r1.crt
root@pc-client:~/achats# openssl x509 -in /usr/local/share/ca-certificates/combelune-r1.crt -noout -fingerprint -sha256
sha256 Fingerprint=BA:11:B0:5B:F9:E9:47:40:3D:53:7D:CF:F9:A8:B1:39:60:74:94:5A:EE:24:A9:2B:09:13:FC:F3:14:D7:3D:85
root@pc-client:~/achats# update-ca-certificates
Updating certificates in /etc/ssl/certs...
1 added, 0 removed; done.
Running hooks in /etc/ca-certificates/update.d...
done.
rehash: warning: skipping ca-certificates.crt,it does not contain exactly one certificate or CRL
```

::: question
Comment un vrai client, à l'autre bout de la France, comparerait-il l'empreinte avec un papier rangé dans une cave du Jura ?
:::

Il ne le ferait pas. Et vous venez de toucher la limite des autorités **privées**. Elles sont parfaites quand on maîtrise les machines qui doivent y croire : postes, serveurs, imprimantes, routeurs. Pour le grand public, on achète (ou l'on obtient gratuitement) un certificat auprès d'une autorité que tout le monde a **déjà** dans son magasin. C'est l'objet du chapitre 39. Dans le laboratoire, notre client a appelé Blanche, qui lui a lu l'empreinte au téléphone, chiffre par chiffre. C'est une cliente de longue date.

### Sur Windows

Le poste de Blanche a son propre magasin, et PowerShell sait y entrer. Sur `PC-BLANCHE`, ouvrez-le **en administrateur**, car ce magasin concerne toute la machine :

```powershell
PS C:\Users\Administrator> Invoke-WebRequest http://pki.combelune.example/racine-r1.crt -OutFile racine-r1.crt
PS C:\Users\Administrator> (Get-FileHash racine-r1.crt).Hash
BA11B05BF9E947403D537DCFF9A8B1396074945AEE24A92B0913FCF314D73D85
PS C:\Users\Administrator> Import-Certificate -FilePath racine-r1.crt -CertStoreLocation Cert:\LocalMachine\Root
   PSParentPath: Microsoft.PowerShell.Security\Certificate::LocalMachine\Root

Thumbprint                                Subject              EnhancedKeyUsageList
----------                                -------              --------------------
887CF7FD7A2F73C173CC4A2BFDBD63AF6A55634D  CN=Combelune Racine…
```

`Cert:\LocalMachine\Root` : le magasin des racines, **pour toute la machine**. Il existe aussi `Cert:\CurrentUser\Root`, qui ne vaut que pour la personne connectée, source de très longues soirées quand un service ne croit pas un certificat que « pourtant, chez moi, ça marche ».

```powershell
PS C:\Users\Administrator> Get-ChildItem Cert:\LocalMachine\Root | Where-Object Subject -match 'Combelune' | Format-List Subject, NotAfter, Thumbprint
Subject    : CN=Combelune Racine R1, O=Fruitiere de Combelune, C=FR
NotAfter   : 12/31/2046 8:00:03 AM
Thumbprint : 887CF7FD7A2F73C173CC4A2BFDBD63AF6A55634D
```

::: warning
Le `Thumbprint` de Windows est une empreinte **SHA-1** : elle ne ressemble donc pas à celle du procès-verbal, qui est en SHA-256. Ne les comparez pas entre elles. `Get-FileHash` calcule bien du SHA-256, et comme notre fichier est en DER, c'est exactement l'empreinte du certificat, celle du papier.
:::

### Ce que l'on vient de faire, et le risque qui va avec

Relisez la commande d'installation en pensant à ceci : désormais, quiconque possède la clé de notre racine peut fabriquer un certificat pour **n'importe quel** site, et ces machines le croiront. La banque de Blanche comprise.

C'est pour cela que la clé est dans une cave. Et c'est pour cela qu'il faut se méfier du jour où un logiciel, un prestataire ou un hôtel vous demande « d'installer un petit certificat ». Au chapitre 28, nous verrons comment une autorité peut se mettre elle-même en laisse.

::: summary
- Chaque machine a un **magasin de confiance** : des racines, et rien d'autre.
- On compare l'**empreinte** avec le papier *avant* d'installer. C'est l'étape qui fonde tout.
- Linux (Debian, Ubuntu) : un `.crt` en PEM dans `/usr/local/share/ca-certificates/`, puis `update-ca-certificates`.
- Windows : `Import-Certificate … -CertStoreLocation Cert:\LocalMachine\Root`.
- Installer une racine, c'est donner à son propriétaire le pouvoir de se faire passer pour n'importe qui auprès de cette machine.
:::
