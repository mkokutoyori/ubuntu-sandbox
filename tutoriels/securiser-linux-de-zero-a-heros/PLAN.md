# Sécuriser un serveur Linux, de zéro à héros : le plan

Livre au format des cours du Site du Zéro (« Apprenez à programmer en C », « Administrez vos bases de données avec MySQL »,
« Apprenez le fonctionnement des réseaux TCP/IP ») : on part de zéro, on explique tout au moment où ça sert, un fil rouge
(la Clinique vétérinaire des Tilleuls), un « En résumé » par chapitre, un TP par partie. Environ 400 pages.

Chaque commande est tapée dans le simulateur sur un lab importé (`labs/*.json`) et chaque sortie imprimée est celle du simulateur :
les sources (`sources/*.md`) nomment les étapes par `{{step:id}}`, le test `src/__tests__/unit/labs/linux-security-zero-to-hero.test.ts`
les rejoue et écrit `rendu/*.md`, que `scripts/tutorial-pdf/build.ts` met en page.

## Le laboratoire : la Clinique vétérinaire des Tilleuls

| Machine | Type | Adresse | Rôle |
|---------|------|---------|------|
| R-TILLEULS | routeur Cisco | 192.168.10.1, 192.168.20.1, 203.0.113.1 | relie les postes, les serveurs et Internet |
| SW-POSTES | commutateur Cisco | 192.168.10.2 | réseau des postes |
| SW-SERVEURS | commutateur Cisco | 192.168.20.2 | réseau des serveurs |
| PC-ADMIN | Linux | 192.168.10.10 | votre poste d'administration |
| PC-ACCUEIL | Windows 11 | 192.168.10.20 | le poste de l'accueil |
| SRV-TILLEULS | serveur Linux | 192.168.20.10 | LE serveur à sécuriser : dossiers des patients, site web, SSH, FTP |
| SRV-SAUVEGARDE | serveur Linux | 192.168.20.20 | sauvegardes et journaux |
| PC-PIRATE | Linux | 203.0.113.66 | l'attaquant, « sur Internet » |

Au départ, SRV-TILLEULS est volontairement mal tenu : root accessible en SSH avec un mot de passe faible, un compte de stagiaire
oublié, un FTP en clair, un fichier de patients lisible et modifiable par tous, aucun pare-feu.

## Partie 1 : Comprendre avant de protéger
1. Pourquoi sécuriser un serveur ?
2. Le laboratoire de la clinique
3. Survivre dans le terminal
4. Le premier état des lieux (TP : l'audit de départ)

## Partie 2 : Les comptes et les droits
5. Utilisateurs et groupes
6. Les mots de passe
7. Les droits sur les fichiers
8. sudo, ou l'art de prêter ses clés
9. TP : le grand ménage des comptes

## Partie 3 : SSH, la porte d'entrée
10. Comment fonctionne SSH
11. Les clés SSH
12. Durcir le serveur SSH
13. Fail2ban contre la force brute
14. TP : une porte blindée

## Partie 4 : Le pare-feu
15. Comprendre le filtrage
16. iptables pas à pas
17. UFW, le pare-feu simplifié
18. Le routeur Cisco en première ligne
19. TP : verrouiller la clinique

## Partie 5 : Réduire la surface d'attaque
20. Les services
21. Les mises à jour
22. Le noyau et sysctl
23. Les systèmes de fichiers

## Partie 6 : Chiffrer
24. La cryptographie sans les maths
25. HTTPS pour la clinique

## Partie 7 : Surveiller et réagir
26. Lire les journaux de sécurité
27. auditd, la boîte noire
28. Sauvegarder
29. TP : l'incident du vendredi soir

## Partie 8 : Aller plus loin
30. Un VPN pour Camille (WireGuard ; le lab gagne `PORTABLE-CAMILLE`, 203.0.113.50, et `SW-INTERNET`)
31. Le bastion et la cage (ProxyJump, SFTP en `ChrootDirectory`)
32. Un code en plus de la clé (TOTP, `AuthenticationMethods`)
33. Mettre les services en cage (`systemd-analyze security`, minuteries)
34. Une clôture autour de chaque programme (AppArmor)
35. Qui a touché à mes fichiers ? (AIDE)
36. TP final : le portable volé

## Annexes
A. La liste de contrôle du serveur sûr
B. Aide-mémoire des commandes
C. Glossaire
