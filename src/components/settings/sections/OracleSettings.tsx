import { useSyncExternalStore } from 'react';
import { SettingsCard } from '../SettingsLayout';
import { useLocale } from '@/i18n/useLocale';
import {
  SQLPLUS_COLUMN_WIDTH_MODES, getSqlPlusColumnWidthMode, setSqlPlusColumnWidthMode, subscribeSqlPlusColumnWidthMode,
} from '@/database/oracle/commands/SqlPlusColumnWidthMode';

export function OracleSettings() {
  const { t } = useLocale();
  const mode = useSyncExternalStore(subscribeSqlPlusColumnWidthMode, getSqlPlusColumnWidthMode);
  return (
    <div className="space-y-4">
      <SettingsCard title={t('settings.oracle.columnWidth.title')} description={t('settings.oracle.columnWidth.description')}>
        <div className="space-y-2" role="radiogroup" aria-label={t('settings.oracle.columnWidth.title')}>
          {SQLPLUS_COLUMN_WIDTH_MODES.map(option => (
            <label key={option} className="flex items-start gap-3 text-sm text-foreground/90 cursor-pointer">
              <input
                type="radio"
                name="sqlplus-column-width"
                value={option}
                checked={mode === option}
                onChange={() => setSqlPlusColumnWidthMode(option)}
                data-testid={`sqlplus-column-width-${option}`}
                className="mt-1"
              />
              <span>{t(`settings.oracle.columnWidth.${option}`)}</span>
            </label>
          ))}
        </div>
      </SettingsCard>
    </div>
  );
}
