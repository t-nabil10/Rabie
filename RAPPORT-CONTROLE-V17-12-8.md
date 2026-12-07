# Rapport de contrôle — v17.12.8

## Nouveautés
- Historique : suppression unitaire ou multiple des factures et avoirs avec motif obligatoire (5 caractères minimum).
- Un avoir lié doit être supprimé avec la facture concernée ; les devis et factures d'acompte restent protégés.
- Les brouillons comptables automatiques liés aux pièces supprimées sont retirés.
- Si une écriture liée est déjà validée, elle reste conservée et une contre-écriture inverse en brouillon est créée avec le motif. Elle doit être contrôlée puis validée par l'utilisateur / son comptable.
- Si la facture a généré une sortie de stock, la remise en stock est obligatoire avant suppression.
- Bon de livraison : suppression avec motif obligatoire, bloquée s'il a déjà été facturé ; remise en stock obligatoire lorsqu'il a généré une sortie.
- Journal interne `document_deletion_log` conserve le motif, la référence et un instantané sommaire de la pièce supprimée.
- Aide mise à jour.
- Inclut les correctifs v17.12.7 : navigation à menu unique et modification/suppression des règlements fournisseurs non validés, y compris le règlement initial.

## Contrôles réalisés
- `node --check` sur tous les fichiers JavaScript.
- Vérification de l'intégrité ZIP.
- Vérification des fichiers de version et du cache Service Worker.
- Pas de test E2E navigateur ni de test Supabase réel.
- Aucune migration SQL ; aucune table métier ni donnée existante n'est supprimée.

## Limites / précautions
- Les contre-écritures générées sont des brouillons et ne sont pas validées automatiquement.
- Les pièces issues d'un devis et les acomptes restent protégés afin de ne pas casser la chaîne commerciale.
- Une suppression n'annule pas une facture auprès du client ou de l'administration : si une correction officielle est nécessaire, utiliser la procédure d'avoir appropriée.
