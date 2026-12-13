/**
 * @vitest-environment jsdom
 *
 * Le choix de la largeur des colonnes SQL*Plus (realiste comme 19c, ou compact comme avant) se fait dans la section « Oracle »
 * de la fenetre Settings : deux boutons radio, le realiste coche par defaut, et un clic change le mode lu par le rendu.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { OracleSettings } from '@/components/settings/sections/OracleSettings';
import { getSqlPlusColumnWidthMode, setSqlPlusColumnWidthMode } from '@/database/oracle/commands/SqlPlusColumnWidthMode';

afterEach(() => { cleanup(); setSqlPlusColumnWidthMode('realistic'); });

describe('Oracle settings: SQL*Plus column width', () => {
  it('offers the two modes with the realistic one checked', () => {
    render(<OracleSettings />);
    expect((screen.getByTestId('sqlplus-column-width-realistic') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId('sqlplus-column-width-compact') as HTMLInputElement).checked).toBe(false);
  });

  it('a click on compact changes the mode and back', () => {
    render(<OracleSettings />);
    fireEvent.click(screen.getByTestId('sqlplus-column-width-compact'));
    expect(getSqlPlusColumnWidthMode()).toBe('compact');
    expect((screen.getByTestId('sqlplus-column-width-compact') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByTestId('sqlplus-column-width-realistic'));
    expect(getSqlPlusColumnWidthMode()).toBe('realistic');
  });
});
