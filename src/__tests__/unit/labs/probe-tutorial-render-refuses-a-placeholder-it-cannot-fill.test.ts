/**
 * Sonde : un repere `{{var:…}}` ou `{{step:…}}` qu'un chapitre ecrit est soit
 * rempli, soit refuse ; il ne passe jamais tel quel dans le livre imprime.
 *
 * Mesure avant le correctif : le chapitre 6 du livre Syslog nommait la
 * variable `RFC5424STAMP`. L'etape la capturait, mais `renderTutorial` ne
 * reconnaissait que les noms `[A-Z]+` : le repere ne correspondait a rien,
 * aucune erreur n'etait levee, et la ligne `{{var:RFC5424STAMP}}` arrivait
 * dans `rendu/06-…md` et dans le PDF, test du livre au vert. La meme
 * grammaire tronquait `$NOM` dans une commande au premier chiffre.
 *
 * Discrimination (`git stash`) : 4 des 5 cas tombent avant le correctif.
 * Passe des deux cotes : le TEMOIN, un nom en lettres seules capture puis
 * rendu, et un nom jamais capture refuse, qui prouvent que la sonde lit le
 * vrai chemin de rendu.
 */
import { describe, it, expect } from 'vitest';
import { renderTutorial } from '@/labs/tutorial/render';
import type { TutorialRecord, TutorialRun } from '@/labs/tutorial/engine';

const shellRecord: TutorialRecord = {
  step: { id: 'echo-stamp', device: 'SRV-A', kind: 'shell', input: 'echo $STAMP2', expects: [] },
  command: 'echo $STAMP2',
  output: 'x',
  parts: [{ command: 'echo $STAMP2', prompt: 'root@srv-a:~# ', output: 'x' }],
  missing: [],
  forbidden: [],
};

const run: TutorialRun = { records: [shellRecord], variables: { STAMP: 'lettres', STAMP2: '2026-12-19T08:54:24' } };

describe('renderTutorial fills every placeholder or refuses it', () => {
  it('witness: a name made of letters is filled, and a name no step captured is refused', () => {
    expect(renderTutorial('a {{var:STAMP}} b', run)).toBe('a lettres b');
    expect(() => renderTutorial('{{var:NOTHING}}', run)).toThrow(/NOTHING, which no step captured/);
  });

  it('fills a variable whose name carries a digit', () => {
    expect(renderTutorial('le {{var:STAMP2}}', run)).toBe('le 2026-12-19T08:54:24');
  });

  it('substitutes a variable whose name carries a digit inside a shell command', () => {
    expect(renderTutorial('{{step:echo-stamp}}', run)).toContain('root@srv-a:~# echo 2026-12-19T08:54:24');
  });

  it('refuses a variable placeholder outside the name grammar instead of printing it', () => {
    expect(() => renderTutorial('voir {{var:Stamp}}', run)).toThrow(/\{\{var:Stamp\}\}/);
  });

  it('refuses a step placeholder outside the id grammar instead of printing it', () => {
    expect(() => renderTutorial('{{step:Echo_Stamp}}', run)).toThrow(/\{\{step:Echo_Stamp\}\}/);
  });
});
