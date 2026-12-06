/*
 * Sonde — le moteur de completion par grammaire (GrammarCompleter), brique commune de SQL*Plus et de RMAN.
 * Une grammaire est une liste de phrases modeles : `[x]` facultatif, `[x]*` repete, `{a|b}` choix, `<slot>` valeur fournie
 * par un fournisseur (`<slot:quoted>` : la valeur est proposee entre apostrophes), `LONG/L` deux orthographes dont la premiere est proposee.
 * Le moteur lit les mots deja tapes, suit toutes les lectures possibles de la grammaire en parallele (un automate sans retour arriere) et propose
 * les mots attendus a la position du curseur.
 *
 * Releve AVANT : il n'existait aucun moteur de ce genre, SQL*Plus completait par listes plates et RMAN ne completait rien ; la sonde fixe le contrat
 * du moteur seul, sans SQL*Plus ni RMAN. Les 12 cas tombent avant (le module n'existe pas) ; le cas « un mot inconnu ne propose rien »
 * est le temoin inverse : il prouverait un moteur qui propose tout.
 */
import { describe, it, expect } from 'vitest';
import { GrammarCompleter, parseGrammarTemplate } from '@/terminal/completion';

const tags = (): string[] => ['WEEKLY', 'DAILY'];

const grammar = new GrammarCompleter([
  'BACKUP [AS COMPRESSED BACKUPSET] {DATABASE|TABLESPACE <tablespace>|ARCHIVELOG ALL} [TAG <tag:quoted>] [PLUS ARCHIVELOG]',
  'LIST {BACKUP|COPY} [OF {DATABASE|TABLESPACE <tablespace>}]',
  'COLUMN/COL <name> [FORMAT <spec>]*',
  'SHOW {ALL|USER}',
], {
  tablespace: () => ['USERS', 'SYSTEM', 'SYSAUX', 'TEMP'],
  tag: tags,
});

const at = (line: string): string[] => grammar.complete(line).candidates;

describe('GrammarCompleter', () => {
  it('proposes the sentence heads at an empty line', () => {
    expect(at('')).toEqual(['BACKUP', 'LIST', 'COLUMN', 'SHOW']);
  });

  it('completes a typed prefix, case-insensitively, always proposing the keyword in upper case', () => {
    expect(at('ba')).toEqual(['BACKUP']);
    expect(at('BA')).toEqual(['BACKUP']);
  });

  it('offers the optional group and the choice that follows it together', () => {
    expect(at('BACKUP ')).toEqual(['AS', 'DATABASE', 'TABLESPACE', 'ARCHIVELOG']);
  });

  it('follows a chosen branch only', () => {
    expect(at('BACKUP DATABASE ')).toEqual(['TAG', 'PLUS']);
    expect(at('BACKUP ARCHIVELOG ')).toEqual(['ALL']);
  });

  it('fills a slot from its provider, filtered by the typed prefix', () => {
    expect(at('BACKUP TABLESPACE ')).toEqual(['USERS', 'SYSTEM', 'SYSAUX', 'TEMP']);
    expect(at('BACKUP TABLESPACE SYS')).toEqual(['SYSTEM', 'SYSAUX']);
  });

  it('proposes a quoted slot value between apostrophes, matching a typed opening quote', () => {
    expect(at('BACKUP DATABASE TAG ')).toEqual(["'WEEKLY'", "'DAILY'"]);
    expect(at("BACKUP DATABASE TAG 'W")).toEqual(["'WEEKLY'"]);
  });

  it('lets an optional clause be skipped to reach what follows it', () => {
    expect(at('BACKUP DATABASE TAG x ')).toEqual(['PLUS']);
    expect(at('BACKUP DATABASE PLUS ')).toEqual(['ARCHIVELOG']);
  });

  it('accepts both spellings of a word but offers the first', () => {
    expect(at('COL ')).toEqual([]);
    expect(at('COL emp ')).toEqual(['FORMAT']);
    expect(at('co')).toEqual(['COL', 'COLUMN']);
  });

  it('repeats a starred group', () => {
    expect(at('COLUMN emp FORMAT a10 ')).toEqual(['FORMAT']);
    expect(at('COLUMN emp FORMAT a10 FORMAT a5 ')).toEqual(['FORMAT']);
  });

  it('reports where the word being typed starts', () => {
    expect(grammar.complete('BACKUP TABLESPACE SYS').start).toBe(18);
    expect(grammar.complete('BACKUP DATABASE TAG ').start).toBe(20);
  });

  it('proposes nothing for a word the grammar does not know', () => {
    expect(at('ZORGLUB ')).toEqual([]);
    expect(at('BACKUP ZORGLUB ')).toEqual([]);
  });

  it('refuses a malformed template at construction', () => {
    expect(() => parseGrammarTemplate('A [B')).toThrow();
    expect(() => parseGrammarTemplate('A {B|C')).toThrow();
    expect(() => parseGrammarTemplate('A ]')).toThrow();
  });
});
