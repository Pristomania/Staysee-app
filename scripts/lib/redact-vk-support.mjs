/** Remove the unfinished social support page, retaining the separate Mail.ru processor disclosure. */
export function redactVkSupport(html){
 const anchor=String.raw`<a\b[^>]*href=["']https://vk\.com/staysee_ai[^"']*["'][^>]*>[^]*?</a>`;
 return html
  .replace(new RegExp(String.raw`^[\t ]*<p>\s*${anchor}\s*</p>[\t ]*$`,'gimu'),'')
  .replace(new RegExp(String.raw`<p>\s*${anchor}\s*</p>`,'giu'),'')
  .replace(/<tr>\s*<td>(?:<strong>)?ВКонтакте(?:<\/strong>)?<\/td>\s*<td>[^]*?<\/td>\s*<\/tr>/giu,'')
  .replace(/<div>ВКонтакте<\/div>\s*<div>[^]*?<\/div>/giu,'')
  .replace(new RegExp(String.raw`,\s*во ВКонтакте\s*${anchor}`,'giu'),'')
  .replace(/по почте, во ВКонтакте и в Telegram/gu,'по почте и в Telegram')
  .replace(/электронной почты, социальной сети или мессенджера/gu,'электронной почты или мессенджера')
  .replace(new RegExp(anchor,'giu'),'');
}
