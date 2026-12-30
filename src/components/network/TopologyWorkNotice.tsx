import { Loader2 } from 'lucide-react';
import { useLocale } from '@/i18n/useLocale';

export type TopologyWork = 'opening' | 'writing';

const TOPOLOGY_WORK_TEXT = { opening: 'designer.openingTopology', writing: 'designer.writingTopology' } as const;

export function TopologyWorkNotice({ work }: { work: TopologyWork }) {
  const { t } = useLocale();
  return (
    <div
      role="status"
      className="fixed bottom-14 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-lg border border-white/15 bg-card/95 px-5 py-3 text-sm font-medium shadow-xl"
    >
      <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
      {t(TOPOLOGY_WORK_TEXT[work])}
    </div>
  );
}
