import { createModule, iceError } from './crud.js';
const n = s => String(s ?? '').trim().toLowerCase();
export const renderEntrepreneurs = createModule({
  store: 'entrepreneurs', singular: 'une entreprise', csv: true,
  sample: { nom: 'BENALI', prenom: 'Youssef', ice: '001234567000089', telephone: '0612345678', email: 'youssef@exemple.ma', adresse: '12 RUE IBN SINA MAARIF CASABLANCA', identifiantFiscal: '12345678', registreCommerce: 'RC 12345', taxeProfessionnelle: 'TP 12345678', numeroAE: '', typeEntreprise: 'entreprise', cin: 'AB123456', rib: '' },
  sortOf: r => `${r.nom} ${r.prenom}`.trim(),
  searchKeys: ['nom', 'prenom', 'ice', 'email', 'telephone'],
  fields: [
    { key: 'typeEntreprise', label: 'Statut juridique', required: true, list: true, def: 'entreprise', options: async () => [{v:'entreprise',l:'Entreprise'}, {v:'auto-entrepreneur',l:'Auto-entrepreneur'}] },
    { key: 'nom', label: 'Nom ou raison sociale', required: true, list: true },
    { key: 'prenom', label: 'Prénom (vide pour une société)', list: true },
    { key: 'ice', label: 'ICE', required: true, list: true, validate: iceError, pad: 15 },
    { key: 'telephone', label: 'Téléphone', list: true, type: 'tel', pad: 10 },
    { key: 'email', label: 'Email', type: 'email', list: true },
    { key: 'adresse', label: 'Adresse', full: true },
    { key: 'identifiantFiscal', label: 'Identifiant fiscal (IF)' },
    { key: 'registreCommerce', label: 'Registre de commerce (RC)' },
    { key: 'taxeProfessionnelle', label: 'Taxe professionnelle (TP / Patente)' },
    { key: 'numeroAE', label: "N° carte auto-entrepreneur" },
    { key: 'cin', label: 'CNIE' },
    { key: 'rib', label: 'RIB' },
  ],
  dupCheck: (d, cur, all) => all.some(r => r.id !== cur?.id && r.ice === d.ice) ? 'Doublon : une entreprise avec cet ICE existe déjà.' : '',
  beforeDelete: async () => '', // lot 2 : refusera la suppression si des factures existent
});
