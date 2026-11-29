import { useTheme } from '../context/ThemeContext';
import { summaryBlocks } from '../lib/monthSummaryView';

/** The text of a look back: headings, list items and bold words. */
export function SummaryText({ content }: { content: string }) {
  const { theme } = useTheme();
  return (
    <div className="space-y-1.5">
      {summaryBlocks(content).map((block, index) => {
        const words = block.parts.map((part, at) => (part.bold ? <strong key={at} className="font-medium">{part.text}</strong> : <span key={at}>{part.text}</span>));
        if (block.kind === 'heading') return <p key={index} className={`${theme.textPrimary} pt-2 text-sm font-normal`}>{words}</p>;
        if (block.kind === 'item') return <p key={index} className={`${theme.textSecondary} relative pl-3.5 text-sm font-light leading-relaxed`}><span className="absolute left-0">•</span>{words}</p>;
        return <p key={index} className={`${theme.textSecondary} text-sm font-light leading-relaxed`}>{words}</p>;
      })}
    </div>
  );
}
