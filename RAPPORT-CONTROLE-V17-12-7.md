# Rapport de contrôle — v17.12.7

## Correctifs
- Navigation supérieure : fermeture des autres groupes lorsqu'un menu est ouvert, fermeture après navigation, clic à l'extérieur ou touche Échap.
- Achats & fournisseurs : historique des règlements permet de modifier et supprimer les paiements non validés, y compris le règlement initial.
- Validation du montant modifié : le total des règlements ne peut pas dépasser le TTC de la pièce.
- Les opérations de modification/suppression ajoutent une trace dans `auditTrail`.
- Le brouillon comptable automatique est recalculé ou retiré au prochain rafraîchissement du Journal des écritures.
- Les règlements avec écriture déjà validée restent protégés et nécessitent une écriture de correction.
- Aide mise à jour.

## Contrôles réalisés
- Vérification syntaxique JavaScript (`node --check`) sur les fichiers JS.
- Vérification de l'intégrité de l'archive ZIP.
- Pas de test E2E navigateur ni de test Supabase réel.
- Aucune migration SQL ; aucune table ni donnée n'est supprimée.
