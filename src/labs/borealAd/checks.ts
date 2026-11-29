import type { Equipment } from '@/network';
import { runChecks, type LabCheck, type LabCheckResult } from '../LabChecks';
import { EMPLOYEES, OU_ROOT, PARIS } from './plan';

const COMPTA = EMPLOYEES[0];
const RH = EMPLOYEES[1];

export const BOREAL_CHECKS: readonly LabCheck[] = [
  {
    id: 'forest-root-domain', device: 'DC1', shell: 'powershell', command: 'Get-ADDomain',
    expects: [/DNSRoot\s*:\s*boreal\.local/, /NetBIOSName\s*:\s*BOREAL/, /PDCEmulator\s*:\s*DC1\.boreal\.local/],
    lesson: 'DC1 a cree la foret boreal.local : il porte les cinq roles FSMO tant qu\'on ne les deplace pas.',
  },
  {
    id: 'two-controllers-two-sites', device: 'DC1', shell: 'powershell', command: 'Get-ADDomainController -Filter *',
    expects: [/Name\s*:\s*DC1[\s\S]*Site\s*:\s*Default-First-Site-Name/, /Name\s*:\s*DC2[\s\S]*Site\s*:\s*LYON/],
    lesson: 'DC2 a ete promu directement dans le site de Lyon : le site existait deja, avec son sous-reseau, avant la promotion.',
  },
  {
    id: 'subnets-bind-sites', device: 'DC1', shell: 'powershell', command: 'Get-ADReplicationSubnet -Filter *',
    expects: [/10\.30\.10\.0\/24.*Default-First-Site-Name/, /10\.30\.20\.0\/24.*LYON/],
    lesson: 'Chaque sous-reseau est rattache a un site : c\'est ce qui permet a un poste de trouver le controleur le plus proche.',
  },
  {
    id: 'site-link-pace', device: 'DC1', shell: 'powershell', command: 'Get-ADReplicationSiteLink -Filter *',
    expects: [/Name\s*:\s*PARIS-LYON[\s\S]*ReplicationFrequencyInMinutes\s*:\s*15/],
    lesson: 'Le lien de site PARIS-LYON fixe a 15 minutes le rythme de la replication entre les deux sites.',
  },
  {
    id: 'replication-partner-known', device: 'DC2', shell: 'powershell', command: 'repadmin /showrepl',
    expects: [/Default-First-Site-Name\\DC1 via RPC/, /was successful/],
    lesson: 'DC2 se voit un partenaire de replication entrant : DC1, lu dans le journal de replication de la machine.',
  },
  {
    id: 'user-created-on-dc1-seen-on-dc2', device: 'DC2', shell: 'powershell', command: `Get-ADUser -Identity ${COMPTA.sam}`,
    expects: [/UserPrincipalName\s*:\s*acompta@boreal\.local/],
    lesson: 'Un compte cree sur DC1 est lisible sur DC2 : la replication a transporte l\'annuaire entre les deux machines.',
  },
  {
    id: 'organizational-units-hold-users', device: 'DC1', shell: 'powershell', command: `Get-ADUser -Filter * -SearchBase "OU=Utilisateurs,${OU_ROOT}"`,
    expects: [/SamAccountName\s*:\s*acompta/, /SamAccountName\s*:\s*rrh/, /SamAccountName\s*:\s*tit/],
    lesson: 'Les comptes vivent dans l\'unite d\'organisation Utilisateurs ; -SearchBase borne la recherche a cette branche.',
  },
  {
    id: 'global-group-membership', device: 'DC1', shell: 'powershell', command: 'Get-ADGroupMember -Identity GG-Compta',
    expects: [/acompta\s+Awa Compta/],
    lesson: 'Le groupe global GG-Compta rassemble les comptables ; on donne les droits au groupe, jamais a la personne.',
  },
  {
    id: 'password-policy', device: 'DC1', shell: 'powershell', command: 'Get-ADDefaultDomainPasswordPolicy',
    expects: [/MinPasswordLength\s*:\s*12/, /LockoutThreshold\s*:\s*5/, /ComplexityEnabled\s*:\s*True/],
    lesson: 'La politique de mots de passe du domaine impose 12 caracteres, la complexite et un verrouillage au bout de 5 echecs.',
  },
  {
    id: 'clients-in-postes-ou', device: 'DC1', shell: 'powershell', command: `Get-ADComputer -Filter * -SearchBase "OU=Postes,${OU_ROOT}"`,
    expects: [/Name\s*:\s*WS1/, /Name\s*:\s*WS2/],
    lesson: 'Les deux postes de travail ont ete deplaces dans l\'unite Postes, ou une strategie de groupe pourra les atteindre.',
  },
  {
    id: 'dhcp-relay-serves-lyon', device: 'WS2', shell: 'powershell', command: 'ipconfig',
    expects: [/IPv4 Address[ .]*: 10\.30\.20\.1\d\d/, /Default Gateway[ .]*: 10\.30\.20\.1/],
    lesson: 'Lyon n\'a pas de serveur DHCP : le routeur relaie la demande de WS2 vers DC1 (ip helper-address) et le bail vient de l\'etendue LYON.',
  },
  {
    id: 'member-secure-channel', device: 'FS1', shell: 'powershell', command: 'Test-ComputerSecureChannel',
    expects: [/True/],
    lesson: 'FS1 est membre du domaine : son canal securise avec le controleur est etabli.',
  },
  {
    id: 'share-access-follows-group', device: 'FS1', shell: 'powershell', command: 'Get-SmbShareAccess -Name Compta',
    expects: [/AccountName\s*:\s*BOREAL\\GG-Compta/, /AccessRight\s*:\s*Change/],
    lesson: 'Le partage Compta donne le droit Modification au groupe GG-Compta, et a personne d\'autre.',
  },
  {
    id: 'accountant-opens-accounting-share', device: 'WS1', shell: 'powershell',
    command: `net use Z: \\\\${PARIS.fs1}\\Compta /user:BOREAL\\${COMPTA.sam} ${COMPTA.password}; net use Z: /delete`,
    expects: [/The command completed successfully/, /Z: was deleted successfully/],
    lesson: 'Une comptable ouvre le partage Compta avec son compte de domaine : l\'authentification Kerberos passe par le controleur.',
  },
  {
    id: 'hr-officer-refused-on-accounting-share', device: 'WS1', shell: 'powershell',
    command: `net use Y: \\\\${PARIS.fs1}\\Compta /user:BOREAL\\${RH.sam} ${RH.password}`,
    expects: [/System error 5 has occurred/, /Access is denied/],
    lesson: 'Le compte est valide mais n\'appartient pas a GG-Compta : l\'authentification reussit, l\'autorisation du partage refuse.',
  },
];

export async function runBorealChecks(devices: ReadonlyMap<string, Equipment>): Promise<LabCheckResult[]> {
  return runChecks(BOREAL_CHECKS, devices);
}
