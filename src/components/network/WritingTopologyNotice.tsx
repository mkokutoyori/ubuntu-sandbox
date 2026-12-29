import { Loader2 } from 'lucide-react';
import { useLocale } from '@/i18n/useLocale';

export function WritingTopologyNotice() {
  const { t } = useLocale();
  return (
    <div
      role="status"
      className="fixed bottom-14 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-md border border-white/10 bg-card/95 px-4 py-2 text-sm shadow-lg"
    >
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {t('designer.writingTopology')}
    </div>
  );
}
