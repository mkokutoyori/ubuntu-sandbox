# Administrer et sécuriser une base Oracle, de zéro à héros : le plan

Livre au format des cours du Site du Zéro (« Apprenez à programmer en C », « Administrez vos bases de données avec MySQL »,
« Apprenez le fonctionnement des réseaux TCP/IP »), comme les livres RMAN et Linux de ce dossier : on part de zéro, on explique tout au
moment où ça sert, un fil rouge (l'Hôtel des Trois Sapins), des questions de lecteur, un « En résumé » par chapitre, un TP par partie.

Chaque commande est tapée dans le simulateur sur un lab importé (`labs/*.json`) et chaque sortie imprimée est celle du simulateur :
les sources (`sources/*.md`) nomment les étapes par `{{step:id}}`, le test `src/__tests__/unit/labs/oracle-admin-zero-to-hero.test.ts`
les rejoue et écrit `rendu/*.md`, que `scripts/tutorial-pdf/build.ts` met en page. Ce que le livre affirme est vérifié sur une 19.3 réelle.

## Le laboratoire : l'Hôtel des Trois Sapins

| Machine | Type | Adresse | Rôle |
|---------|------|---------|------|
| SRV-ORA | serveur Linux | 192.168.60.10 | la base Oracle 19c de l'hôtel |
| SRV-APPLI | serveur Linux | 192.168.60.20 | l'application de réservation, cliente de la base |
| SRV-COFFRE | serveur Linux | 192.168.60.30 | exports et journaux d'audit mis à l'abri |
| PC-ADMIN | Linux | 192.168.60.100 | votre poste d'administration |
| PC-VISITEUR | Linux | 192.168.60.66 | le portable d'un « client » trop curieux, branché sur le réseau de l'hôtel |
| SW-HOTEL | commutateur | | relie tout le monde |

La base contient le schéma `HOTEL` : chambres, clients (avec numéro de carte), réservations, factures, employés (avec salaire).
Au départ elle est volontairement mal tenue : l'application se connecte en propriétaire du schéma, un compte de stagiaire oublié a le rôle
DBA, un mot de passe est égal au nom du compte, rien n'est audité, rien n'est chiffré.

Les personnages : Mme Sapin (la directrice), Karim (la réception), Lucie (la comptabilité), Tom (le stagiaire parti l'été dernier).

## Partie 1 : Faire connaissance
1. À quoi sert un administrateur de bases de données ?
2. Le laboratoire de l'hôtel
3. L'instance et la base (mémoire, processus, fichiers ; V$INSTANCE, V$SGA, V$PROCESS, V$DATABASE)
4. SQL*Plus sans douleur (SET, COLUMN, scripts, SPOOL, variables)
5. Le dictionnaire de données (USER_, ALL_, DBA_, V$, DICTIONARY)
6. Démarrer et arrêter la base
7. TP : l'état des lieux

## Partie 2 : Administrer au quotidien
8. Les paramètres d'initialisation (SPFILE, PFILE, SCOPE, V$PARAMETER, V$SPPARAMETER)
9. Les tablespaces et leurs fichiers
10. Segments, extents, blocs : où passe la place ?
11. Le UNDO, le TEMP et les journaux
12. Le listener et Oracle Net (tnsnames, services, connexion depuis une autre machine)
13. Sessions, verrous et blocages (V$SESSION, V$LOCK, KILL SESSION)
14. Le journal d'alerte et le dossier de diagnostic
15. Automatiser avec DBMS_SCHEDULER
16. TP : l'hôtel ouvre une annexe

## Partie 3 : Veiller à la santé de la base
17. Les index et les plans d'exécution
18. Les statistiques de l'optimiseur
19. AWR : mesurer avant de juger
20. Exporter et importer avec Data Pump
21. Partager les ressources (Resource Manager)
22. TP : la base est lente

## Partie 4 : Qui a le droit de quoi ?
23. Penser comme un attaquant
24. Les comptes utilisateurs
25. Les profils et les mots de passe
26. Les privilèges système et objet
27. Les rôles
28. Les comptes d'administration (SYSDBA, SYSOPER, SYSBACKUP, fichier de mots de passe, authentification par le système)
29. Le moindre privilège en pratique (DBMS_PRIVILEGE_CAPTURE, vues, procédures à droits du créateur ou de l'appelant)
30. TP : le grand ménage des comptes

## Partie 5 : Protéger les données elles-mêmes
31. Une vue par métier
32. Chacun ses lignes : la base de données privée virtuelle (DBMS_RLS, contextes)
33. Masquer sans modifier : Data Redaction
34. Chiffrer les fichiers : TDE, le portefeuille et ses clés
35. L'injection SQL, vue depuis la base
36. TP : la carte bancaire de Mme Dupin

## Partie 6 : Fermer les portes du réseau
37. Durcir le listener (nœuds invités, services, valid node checking)
38. Chiffrer les échanges (chiffrement natif, TCPS)
39. Les sorties : ACL réseau, UTL_HTTP, liens de base de données
40. Le système autour de la base (droits sur les fichiers, groupes, pare-feu)

## Partie 7 : Surveiller et réagir
41. L'audit unifié
42. L'audit fin (DBMS_FGA)
43. Faire vivre la piste d'audit (rétention, purge, envoi ailleurs)
44. Corriger : versions, correctifs, vulnérabilités
45. TP final : la nuit où quelqu'un a lu les cartes

## Annexes
A. La liste de contrôle d'une base sûre
B. Quelle vue pour quelle question ?
C. Les messages d'erreur que vous rencontrerez
D. Glossaire
