import {useTheme} from '../../context/ThemeContext';
import {PublicDocumentLink} from '../legal/PublicLegalLinks';

/** Only the verified current tariff owns this footer, never its history. */
export function CurrentTariffTerms({current}:{current:boolean}){
 const {theme}=useTheme();
 if(!current)return null;
 return <div className="-mt-2 px-1"><PublicDocumentLink document="terms" pinned className={`inline-flex min-h-11 items-center text-xs underline underline-offset-4 ${theme.textSecondary}`}>Условия подписки и возврата</PublicDocumentLink></div>;
}
