## SSH sans question

Inès doit déposer les photos des fromages sur le serveur Web. Elle ouvre une session SSH, et la machine lui pose LA question que tout le monde connaît :

> The authenticity of host 'srv-web' can't be established. Are you sure you want to continue connecting (yes/no)?

Vous avez déjà répondu « non » à cette question ? Moi non plus. Pourtant, elle demande exactement ce que demandait le chapitre 6 : « voici une clé publique, est-ce bien la bonne ? ». Et nous répondons « oui » à un imposteur possible, dix fois par an.

SSH a sa propre réponse, et elle va vous plaire : des certificats, une autorité. Mais **pas** des certificats X.509. Un format à lui, minuscule, sans chaîne ni extensions compliquées. Un bon exercice : retrouver nos idées sous d'autres habits.

### L'état des lieux

Un compte pour Inès, sur les deux machines :

```console
root@srv-web:~/tls# useradd -m -s /bin/bash ines
root@srv-web:~/tls# id ines
uid=1000(ines) gid=1000(ines) groups=1000(ines)
```

```console
root@pc-admin:~/atelier# useradd -m -s /bin/bash ines
root@pc-admin:~/atelier# id ines
uid=1001(ines) gid=1001(ines) groups=1001(ines)
```

Demandons à SSH d'être strict, c'est-à-dire de refuser au lieu de poser la question :

```console
ines@pc-admin:~$ ssh -o StrictHostKeyChecking=yes ines@srv-web.combelune.example hostname
No ED25519 host key is known for srv-web.combelune.example and you have requested strict checking.
Host key verification failed.
```

### Deux autorités

```console
root@srv-ac:~/emettrice# mkdir -m 700 /root/ssh && cd /root/ssh
root@srv-ac:~/ssh# ssh-keygen -q -t ed25519 -N '' -C 'Combelune SSH machines' -f ac_machines
root@srv-ac:~/ssh# ssh-keygen -q -t ed25519 -N '' -C 'Combelune SSH personnes' -f ac_personnes
root@srv-ac:~/ssh# cat *.pub
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBMxGKfyqpeXmTKzpWNTt8dNQIH6oh7AgIEmEBoL+99p Combelune SSH machines
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDAQOQ/E3ejBZKRLsjtLyEJSVmj2ZJ35XrKYI3uCKXln Combelune SSH personnes
```

Une pour les **machines**, une pour les **personnes**. Une « autorité » SSH n'est rien d'autre qu'une paire de clés ordinaire. Pas de certificat racine, pas de registre fourni : la tenue des comptes est à votre charge.

### La carte d'identité du serveur

Le serveur a déjà sa clé. On la porte au guichet :

```console
root@srv-web:~/tls# cat /etc/ssh/ssh_host_ed25519_key.pub
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJHg2kw3iLl7c5YncpyDUjyitN7LFGK+7eewD8TkKgEJ root@Server2
```

```console
root@srv-ac:~/ssh# echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJHg2kw3iLl7c5YncpyDUjyitN7LFGK+7eewD8TkKgEJ root@Server2' > srv-web.pub
root@srv-ac:~/ssh# ssh-keygen -s ac_machines -I srv-web -h -n srv-web.combelune.example -V +52w -z 1 srv-web.pub
Signed host key srv-web-cert.pub: id "srv-web" serial 1 for srv-web.combelune.example valid from 2027-01-05T08:01:00 to 2028-01-04T08:02:06
root@srv-ac:~/ssh# cat srv-web-cert.pub
ssh-ed25519-cert-v01@openssh.com AAAAIHNzaC1lZDI1NTE5LWNlcnQtdjAxQG9wZW5zc2guY29tAAAAICrsTkX1pKbjhkjCkDGq5gF+3qjuRgK6tPk7AOM6xRfvAAAAIJHg2kw3iLl7c5YncpyDUjyitN7LFGK+7eewD8TkKgEJAAAAAAAAAAEAAAACAAAAB3Nydi13ZWIAAAAdAAAAGXNydi13ZWIuY29tYmVsdW5lLmV4YW1wbGUAAAAAazyjPAAAAABtHIV+AAAAAAAAAAAAAAAAAAAAMwAAAAtzc2gtZWQyNTUxOQAAACATMRin8qqXl5kys6VjU7fHTUCB+qIewICBJhAaC/vfaQAAAFMAAAALc3NoLWVkMjU1MTkAAABAg7SeY2IGMaPTKwrmz8CmcMK/AMsnAHZpLT1jf4tDgxm2zDUcHy3v8ZrUVhwGrCjcKQXFOYmVy0nOhMUSGGhVDg== root@Server2
```

Décodons : `-s` la clé qui signe, `-I` un nom pour les journaux, `-h` c'est une machine (*host*), `-n` les noms couverts, `-V` la durée, `-z` le numéro de série. Tous nos vieux amis du chapitre 7 sont là.

Retour sur le serveur, avec deux consignes : « présente ce certificat », et « crois les cartes signées par l'autorité des personnes » :

```console
root@srv-web:~/tls# echo 'ssh-ed25519-cert-v01@openssh.com AAAAIHNzaC1lZDI1NTE5LWNlcnQtdjAxQG9wZW5zc2guY29tAAAAICrsTkX1pKbjhkjCkDGq5gF+3qjuRgK6tPk7AOM6xRfvAAAAIJHg2kw3iLl7c5YncpyDUjyitN7LFGK+7eewD8TkKgEJAAAAAAAAAAEAAAACAAAAB3Nydi13ZWIAAAAdAAAAGXNydi13ZWIuY29tYmVsdW5lLmV4YW1wbGUAAAAAazyjPAAAAABtHIV+AAAAAAAAAAAAAAAAAAAAMwAAAAtzc2gtZWQyNTUxOQAAACATMRin8qqXl5kys6VjU7fHTUCB+qIewICBJhAaC/vfaQAAAFMAAAALc3NoLWVkMjU1MTkAAABAg7SeY2IGMaPTKwrmz8CmcMK/AMsnAHZpLT1jf4tDgxm2zDUcHy3v8ZrUVhwGrCjcKQXFOYmVy0nOhMUSGGhVDg== root@Server2' > /etc/ssh/ssh_host_ed25519_key-cert.pub
root@srv-web:~/tls# echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDAQOQ/E3ejBZKRLsjtLyEJSVmj2ZJ35XrKYI3uCKXln Combelune SSH personnes' > /etc/ssh/ac_personnes.pub
root@srv-web:~/tls# cat > /etc/ssh/sshd_config.d/combelune.conf <<'FIN'
HostCertificate /etc/ssh/ssh_host_ed25519_key-cert.pub
TrustedUserCAKeys /etc/ssh/ac_personnes.pub
FIN
root@srv-web:~/tls# chmod 644 /etc/ssh/*.pub
root@srv-web:~/tls# sshd -t && systemctl reload ssh
root@srv-web:~/tls# sshd -T | grep -E 'hostcertificate|trustedusercakeys'
trustedusercakeys /etc/ssh/ac_personnes.pub
hostcertificate /etc/ssh/ssh_host_ed25519_key-cert.pub
```

::: warning
Avant de recharger `sshd`, on teste avec `sshd -t`, et l'on garde **une session ouverte**. Une faute dans ce fichier, et vous êtes enfermé dehors.
:::

### Une ligne pour toute l'entreprise

Sur le poste, on installe non pas la clé du serveur, mais celle de l'autorité :

```console
root@pc-admin:~/atelier# echo '@cert-authority *.combelune.example ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBMxGKfyqpeXmTKzpWNTt8dNQIH6oh7AgIEmEBoL+99p Combelune SSH machines' > /etc/ssh/ssh_known_hosts
root@pc-admin:~/atelier# chmod 644 /etc/ssh/ssh_known_hosts
root@pc-admin:~/atelier# ls -l /etc/ssh/ssh_known_hosts
-rw-r--r-- 1 root root 140 Jan  5 08:02 /etc/ssh/ssh_known_hosts
```

« Pour tout ce qui finit par `.combelune.example`, crois cette autorité. » Une seule ligne, distribuée une seule fois. Le jour où l'on ajoute dix serveurs, personne ne touche aux postes.

```console
ines@pc-admin:~$ ssh -o StrictHostKeyChecking=yes -o BatchMode=yes ines@srv-web.combelune.example hostname
ines@srv-web.combelune.example: Permission denied (publickey,password).
```

Plus de question, même en mode strict ! Le serveur est reconnu. Reste `Permission denied` : c'est maintenant Inès qui est inconnue.

### La carte d'Inès

```console
ines@pc-admin:~$ ssh-keygen -q -t ed25519 -N '' -C ines -f ~/.ssh/id_ed25519
ines@pc-admin:~$ cat ~/.ssh/id_ed25519.pub
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAc/36hGzuW3wCZu2sFDM/Z/jjgnYHYeLbssK3I6qfc6 ines
```

```console
root@srv-ac:~/ssh# echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAc/36hGzuW3wCZu2sFDM/Z/jjgnYHYeLbssK3I6qfc6 ines' > ines.pub
root@srv-ac:~/ssh# ssh-keygen -s ac_personnes -I ines -n ines -V +8h -z 1 ines.pub
Signed user key ines-cert.pub: id "ines" serial 1 for ines valid from 2027-01-05T08:01:00 to 2027-01-05T16:02:06
root@srv-ac:~/ssh# ssh-keygen -L -f ines-cert.pub
ines-cert.pub:
        Type: ssh-ed25519-cert-v01@openssh.com user certificate
        Public key: ED25519-CERT SHA256:1yiePV1DIXK24rZXirZ7oWL5Vu5nJExMzRPk7+tNuLQ
        Signing CA: ED25519 SHA256:ABcWc3SqAEmaXfWsgikpQz3KO73+I9OflD/c2FKAhdM (using ssh-ed25519)
        Key ID: "ines"
        Serial: 1
        Valid: from 2027-01-05T08:01:00 to 2027-01-05T16:02:06
        Principals:
                ines
        Critical Options: (none)
        Extensions:
                permit-X11-forwarding
                permit-agent-forwarding
                permit-port-forwarding
                permit-pty
                permit-user-rc
root@srv-ac:~/ssh# cat ines-cert.pub
ssh-ed25519-cert-v01@openssh.com AAAAIHNzaC1lZDI1NTE5LWNlcnQtdjAxQG9wZW5zc2guY29tAAAAIHJYUUXUQICSEGrcmDYzqnqq3zuJ6DO8uYmVuuim3FM2AAAAIAc/36hGzuW3wCZu2sFDM/Z/jjgnYHYeLbssK3I6qfc6AAAAAAAAAAEAAAABAAAABGluZXMAAAAIAAAABGluZXMAAAAAazyjPAAAAABrPRP+AAAAAAAAAIIAAAAVcGVybWl0LVgxMS1mb3J3YXJkaW5nAAAAAAAAABdwZXJtaXQtYWdlbnQtZm9yd2FyZGluZwAAAAAAAAAWcGVybWl0LXBvcnQtZm9yd2FyZGluZwAAAAAAAAAKcGVybWl0LXB0eQAAAAAAAAAOcGVybWl0LXVzZXItcmMAAAAAAAAAAAAAADMAAAALc3NoLWVkMjU1MTkAAAAgMBA5D8Td6MFkpEuyO0vIQlJWaPZknflespgje4IpeWcAAABTAAAAC3NzaC1lZDI1NTE5AAAAQCc4whoWFLkOFycwXgakvelbNYAio/2f+2Ok97bgMQvPyFpxwGtfjmWifMLV4bnANlQ9YyU0xe2/74GBodua/wc= ines
```

Huit heures. Une journée de travail. `Principals` est la liste des comptes où elle peut entrer : `ines`, et rien d'autre.

```console
ines@pc-admin:~$ echo 'ssh-ed25519-cert-v01@openssh.com AAAAIHNzaC1lZDI1NTE5LWNlcnQtdjAxQG9wZW5zc2guY29tAAAAIHJYUUXUQICSEGrcmDYzqnqq3zuJ6DO8uYmVuuim3FM2AAAAIAc/36hGzuW3wCZu2sFDM/Z/jjgnYHYeLbssK3I6qfc6AAAAAAAAAAEAAAABAAAABGluZXMAAAAIAAAABGluZXMAAAAAazyjPAAAAABrPRP+AAAAAAAAAIIAAAAVcGVybWl0LVgxMS1mb3J3YXJkaW5nAAAAAAAAABdwZXJtaXQtYWdlbnQtZm9yd2FyZGluZwAAAAAAAAAWcGVybWl0LXBvcnQtZm9yd2FyZGluZwAAAAAAAAAKcGVybWl0LXB0eQAAAAAAAAAOcGVybWl0LXVzZXItcmMAAAAAAAAAAAAAADMAAAALc3NoLWVkMjU1MTkAAAAgMBA5D8Td6MFkpEuyO0vIQlJWaPZknflespgje4IpeWcAAABTAAAAC3NzaC1lZDI1NTE5AAAAQCc4whoWFLkOFycwXgakvelbNYAio/2f+2Ok97bgMQvPyFpxwGtfjmWifMLV4bnANlQ9YyU0xe2/74GBodua/wc= ines' > ~/.ssh/id_ed25519-cert.pub
ines@pc-admin:~$ ssh -o BatchMode=yes ines@srv-web.combelune.example whoami
ines
ines@pc-admin:~$ ssh -o BatchMode=yes root@srv-web.combelune.example whoami
root@srv-web.combelune.example: Permission denied (publickey,password).
```

Elle entre comme `ines`, et pas comme `root`. Et nous n'avons **rien** déposé dans son compte : pas de `authorized_keys`. C'est l'intérêt principal. Dans une entreprise ordinaire, les fichiers `authorized_keys` sont pleins de clés de gens partis depuis des années, et personne n'ose les effacer.

```console
root@srv-web:~/tls# grep "Accepted publickey for ines" /var/log/auth.log | tail -n 1
Jan  5 08:02:06 srv-web sshd[714]: Accepted publickey for ines from 192.168.50.10 port 38538 ssh2: ED25519-CERT SHA256:1yiePV1DIXK24rZXirZ7oWL5Vu5nJExMzRPk7+tNuLQ ID ines (serial 1) CA ED25519 SHA256:ABcWc3SqAEmaXfWsgikpQz3KO73+I9OflD/c2FKAhdM
```

Le journal dit **qui** (`ID ines`), avec quel numéro, et sous quelle autorité.

### Demain matin

Neuf heures plus tard :

```console
ines@pc-admin:~$ ssh -o BatchMode=yes ines@srv-web.combelune.example whoami
ines@srv-web.combelune.example: Permission denied (publickey,password).
```

Rien à révoquer, rien à nettoyer. La carte s'est éteinte toute seule. C'est l'idée du chapitre 25, *mourir jeune*, poussée jusqu'au bout. De grandes entreprises délivrent ainsi, chaque matin, un certificat SSH à chaque personne, après une connexion au portail avec un second facteur.

| Idée | X.509 | SSH |
| --- | --- | --- |
| Le nom | SAN | *principals* |
| Le métier | `extendedKeyUsage` | certificat de machine ou de personne |
| La durée | `notBefore`, `notAfter` | `-V` |
| La chaîne | racine, intermédiaires | un seul étage |
| L'ancre | magasin de confiance | `@cert-authority`, `TrustedUserCAKeys` |
| La révocation | CRL, OCSP | un fichier local, `RevokedKeys` |

::: warning
Notre autorité des personnes n'a pas de phrase secrète, et vit sur `SRV-AC`. Celui qui vole ce petit fichier entre partout, sous tous les noms. En vrai : une phrase secrète au moins, un matériel dédié au mieux.
:::

::: summary
- SSH a ses propres certificats, plus simples, sans chaîne.
- Un certificat de **machine** supprime la question « are you sure ? » ; une ligne `@cert-authority` suffit par poste.
- Un certificat de **personne** remplace les `authorized_keys`, avec un nom, des comptes et une durée.
- Quelques heures de validité valent mieux que la meilleure des révocations.
:::
