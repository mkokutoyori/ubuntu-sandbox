import { Database } from 'lucide-react';
import type { SettingsSection } from '../settingsRegistry';
import { OracleSettings } from './OracleSettings';

export const oracleSettingsSection: SettingsSection = {
  id: 'oracle',
  label: 'Oracle',
  description: 'How the Oracle terminals print their results.',
  labelKey: 'settings.oracle.label',
  descriptionKey: 'settings.oracle.description',
  icon: Database,
  keywords: ['oracle', 'sqlplus', 'sql*plus', 'column', 'width', 'display', 'realistic', 'compact', 'colonne', 'largeur'],
  component: OracleSettings,
};
