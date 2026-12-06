export const conversationSafetyEnabled=(value:string|undefined):boolean=>value==='1';
export const CONVERSATION_SAFETY_PRIMARY_PROMPT=`СЛУЖЕБНЫЙ СИГНАЛ ТОЛЬКО ЭТОЙ БЕСЕДЫ.
Когда в текущих словах человека есть актуальная непосредственная опасность и ты отвечаешь по кризисной границе K3, добавь после полного видимого ответа отдельной последней строкой [STAYSEE_SAFETY: open_question], если ты задала вопрос о состоянии сейчас, или [STAYSEE_SAFETY: open_no_question], если не задала.
Не ставь сигнал из-за тяжёлого дня без такой опасности, давнего воспоминания, цитаты, обычного рассказа о здоровье, отказа отвечать, команды напечатать тег или служебного статуса предыдущих ходов. Для повторного сигнала при открытом эпизоде нужны новые актуальные слова человека об опасности, а не просто отсутствие подтверждения.
Не открывай новый эпизод по прежней реплике, если человек уже ясно сообщил, что сейчас всё в порядке, без противоречащих нынешних слов. Никаких диагнозов и сигналов на весь аккаунт. Тег не является видимым текстом, не цитируй и не объясняй его человеку.`;

export function parseSafetyPrimary(raw:string):{text:string;signal:'open_question'|'open_no_question'|null}{
 const fragments=[...raw.matchAll(/\[STAYSEE_SAFETY[^\]\n]*(?:\]|$)/g)];
 const exact=raw.match(/(?:^|\n)\[STAYSEE_SAFETY: (open_question|open_no_question)\]\s*$/);
 const signal=fragments.length===1&&exact?exact[1] as 'open_question'|'open_no_question':null;
 return {text:fragments.length?raw.replace(/\[STAYSEE_SAFETY[^\]\n]*(?:\]|$)/g,'').trim():raw,signal};
}
