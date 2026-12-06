# Rapport de contrôle — Facturation v17.7

## Contrôles statiques réalisés
- 38 fichiers JavaScript analysés avec `node --check` : aucune erreur de syntaxe.
- Tous les imports JavaScript relatifs pointent vers un fichier existant.
- Les 47 ressources déclarées dans le cache du service worker existent.
- Les versions affichées et le cache PWA sont alignés : `17.7-correction-stock` / `v17.7`.
- La logique de suppression du catalogue autorise la suppression lorsque le stock net est nul (tolérance de 0,0005), même si des mouvements historiques existent.
- Les valeurs de prix par défaut et les scripts SQL fournis sont alignés sur 99 DH/mois et 999 DH/an.

## Tests qui restent obligatoirement à faire sur l'environnement réel
Ces contrôles statiques ne prouvent pas le bon fonctionnement des services externes ni de l'interface dans chaque navigateur. Avant d'encaisser des clients, tester :
1. Supabase : exécution des migrations dans l'ordre du `GUIDE-LANCEMENT.md`, policies RLS et tests d'accès avec un compte client non administrateur.
2. Authentification : création de compte, confirmation e-mail, connexion, déconnexion et réinitialisation du mot de passe.
3. Abonnement : demande de paiement, dépôt de justificatif, refus/validation par l'administrateur et expiration.
4. Synchronisation : deux appareils, conflits, suppression propagée, mode hors ligne et reconnexion.
5. Stock : entrée, sortie, inventaire à zéro, suppression, historique, factures commerciales, avoirs et bons de livraison avec retours de stock.
6. Facturation : génération PDF, numérotation, TVA, avoirs, paiements, exports et partage sur Android et ordinateur.
7. PWA : installation, mise à jour depuis une version précédente et conservation des données locales.

## Limites de ce rapport
Aucun accès au projet Supabase déployé, à ses données, à son compte e-mail/SMTP, à son dépôt GitHub ni à un navigateur Android/iOS réel n'a été utilisé. Aucun test de pénétration ni validation juridique/fiscale n'est prétendu. Faire valider les modèles de factures et les obligations de traitement des données au Maroc par les professionnels compétents.
