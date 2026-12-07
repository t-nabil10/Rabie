# Rapport de contrôle — v17.13.0 Rapprochement bancaire

- Ajout d'un module de rapprochement bancaire dans le Journal des écritures.
- Import CSV : Date, Libellé, Montant signé ou Débit + Crédit.
- Dates ISO et formats jour/mois/année acceptés.
- Suggestions automatiques sur montant exact (tolérance 0,01 DH) et date ±5 jours.
- Association manuelle, annulation d'association, export CSV.
- Stockage local/synchronisé via le magasin settings : accounting_bank_reconciliations.
- Une écriture ne peut être associée qu'une seule fois ; aucune écriture comptable n'est modifiée/validée.
- Aide utilisateur mise à jour.
- Aucun changement SQL.

Contrôles techniques :
- À exécuter : node --check sur les fichiers JavaScript et contrôle ZIP.
- Pas de test navigateur/Supabase réel effectué dans cette génération.

Limites : les formats bancaires propriétaires non conformes au CSV attendu peuvent nécessiter une adaptation ; les écritures bancaires doivent déjà exister dans le journal BQ pour être proposées. Les frais bancaires ou intérêts non enregistrés restent à saisir séparément dans les journaux comptables.
