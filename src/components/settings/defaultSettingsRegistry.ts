import { SettingsRegistry } from './settingsRegistry';
import { simulationSettingsSection } from './sections/simulationSection';
import { oracleSettingsSection } from './sections/oracleSection';

export const defaultSettingsRegistry = new SettingsRegistry().register(simulationSettingsSection).register(oracleSettingsSection);
