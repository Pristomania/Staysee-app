import {useTheme} from '../../context/ThemeContext';
import {billingSupportHref,CHECKOUT_CHECKING_TEXT} from '../../lib/billingRecovery';
/** Always visible;20minutes is advice, not a delayed rendering timer. */
export function PaymentCheckingNotice({orderId}:{orderId?:string}){
 const {theme}=useTheme();const [before,after]=CHECKOUT_CHECKING_TEXT.split('напишите в поддержку');
 return <p role="status" className={`text-sm leading-relaxed ${theme.textSecondary}`}>{before}<a data-usage-id="PaymentCheckingNotice.a.1" className={`underline underline-offset-4 ${theme.textPrimary}`} href={billingSupportHref(orderId)}>напишите в поддержку</a>{after}</p>;
}
