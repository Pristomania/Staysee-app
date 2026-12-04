/** Fixed service texts only. Never copy conversation, email, credentials or provider bodies. */
export function billingNotificationText(row:Record<string,unknown>):string{
 const order=typeof row.order_id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(row.order_id)?row.order_id:null;
 const reference=order?` Номер заказа: ${order}.`:'';
 if(row.event==='checkout_reminder'){
  if(!order)throw Error('invalid_billing_notice');
  return `Вы начали оформление покупки в StaySee, но подтверждение оплаты пока не получено.\nЕсли хотите продолжить, откройте покупку в кабинете:\nhttps://app.stayseeai.online/?billing_order=${order}\nЕсли деньги уже списаны, повторно платить не нужно. Если статус не обновится в течение 20 минут, напишите на staysee_ai@mail.ru, указав номер заказа.${reference}\nЕсли вы передумали, ничего делать не нужно. Отключить новостные и рекламные письма можно в настройках кабинета.`;
 }
 if(row.event==='bonus_reconsent')return 'StaySee: изменились условия расчёта баллов для следующего продления. Списание приостановлено, прежний резерв сохранён. Откройте «Тарифы», снимите прежний выбор баллов и подтвердите актуальную сумму. До этого повторного автоматического списания не будет.\nhttps://app.stayseeai.online';
 if(row.event==='paid_unfulfilled')return `StaySee: оплата получена, но доступ не выдан.${reference}\nПроверьте заказ и организуйте выдачу или возврат. Повторно списывать оплату нельзя.`;
 if(row.event==='renewal_unknown')return `StaySee: результат оплаты пока не подтверждён.${reference}\nНовая попытка списания заблокирована. Нужна сверка с Робокассой; при состоянии100 — повтор подписанного ResultURL.`;
 if(row.event==='renewal_failed')return 'StaySee: продление подписки не удалось. Новый период не включён, повторного автосписания за этот период не будет. Оплаченный ранее доступ сохранён до конца своего срока.\nПроверить подписку и при желании оформить её заново: https://app.stayseeai.online';
 if(!['price_change','renewal_reminder'].includes(String(row.event))||typeof row.amount_kopecks!=='number'||!Number.isSafeInteger(row.amount_kopecks)||row.amount_kopecks<=0||row.amount_kopecks>1_000_000_000)throw Error('invalid_billing_notice');
 const bonus=row.event==='renewal_reminder'?(row.referral_bonus_kopecks??0):0;
 if(typeof bonus!=='number'||!Number.isSafeInteger(bonus)||bonus<0||bonus>Math.floor(row.amount_kopecks*30/100))throw Error('invalid_billing_notice');
 const price=((row.amount_kopecks-bonus)/100).toFixed(2);
 if(row.event==='price_change')return `StaySee: новая цена вашей подписки — ${price} ₽ за 30 дней. По новой цене автоматическое списание возможно не ранее чем через 10 дней после этого уведомления. Отключить автопродление можно в кабинете, оплаченный период сохранится.\nhttps://app.stayseeai.online`;
 const target=row.target_due_at instanceof Date?row.target_due_at:typeof row.target_due_at==='string'?new Date(row.target_due_at):null;
 if(!target||!Number.isFinite(target.getTime()))throw Error('invalid_billing_notice');
 const due=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(target);
 return `StaySee: срок подписки скоро заканчивается. Планируется автопродление на 30 дней, сумма ${price} ₽.${bonus>0?` Будет применено ${(bonus/100).toFixed(2)} баллов; выбор действует только на это продление.`:''} Плановая дата — ${due} по Москве. Если новая цена ещё не была сообщена за 10 дней, списание будет отложено. Отключить автопродление можно в кабинете, текущий оплаченный период сохранится.\nhttps://app.stayseeai.online`;
}
