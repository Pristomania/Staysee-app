import {useTheme} from '../context/ThemeContext';
import {SummaryText} from './SummaryText';
/** Same typography and themed surface as the end-of-acquaintance report. */
export function ChatReportCard({title,content}:{title:string;content:string}){
 const {theme}=useTheme();
 return <section data-chat-report className={`rounded-2xl border px-4 py-4 ${theme.surface} ${theme.border}`}>
  <h2 className={`${theme.textPrimary} text-base font-light`}>{title}</h2>
  <div className="mt-2"><SummaryText content={content}/></div>
 </section>;
}
