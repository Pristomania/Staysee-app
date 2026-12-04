/** Remove owner postal contact details from archived public HTML, not processor addresses. */
export function redactOwnerAddress(html,owner={inn:'332709365323',ogrnip:'321332800043821'}){
 if(!/^\d+$/.test(owner.inn)||!/^\d+$/.test(owner.ogrnip))throw Error('owner_identity_required');
 const owned=part=>part.includes(owner.inn)&&part.includes(owner.ogrnip);
 return html
  .replace(/<table\b[^>]*>[^]*?<\/table>/gu,table=>owned(table)
    ? table.replace(/<tr>\s*<td>(?:<strong>)?(?:Адрес|Почтовый адрес)(?:<\/strong>)?<\/td>\s*<td>[^]*?<\/td>\s*<\/tr>/gu,'')
    : table)
  .replace(/(<p>ИНН[^<]*ОГРНИП[^<]*<\/p>)\s*<p>\s*\d{6}\b[^<]*<\/p>/gu,(whole,ids)=>owned(ids)?ids:whole)
  .replace(/<p>[^]*?<\/p>/gu,p=>owned(p)&&p.includes('Оператор персональных данных:')
    ? p.replace(/,\s*адрес:\s*<strong>[^<]*<\/strong>/gu,'')
    : p);
}
