export type LiveCheckoutConfig = {enabled:boolean;merchantLogin:string;password1:string;testPasswords?:readonly string[];returnOrigin?:string};
export type LiveCheckout = {action:string;method:'POST';fields:Record<string,string>};
import {buildAccessReceipt} from './robokassaAccessReceipt.ts';
import {isInvoiceId} from './robokassaTestProtocol.ts';
const validAmount=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0&&n<=1_000_000_000;
export async function buildLiveCheckout(snapshot:Record<string,unknown>,config:LiveCheckoutConfig,email:string,now=Date.now(),parentInvoice?:string):Promise<LiveCheckout>{
 if(!config.enabled||config.merchantLogin!=='StaySee_AI'||!config.password1?.trim()||config.password1.length>256||/[\r\n:]/.test(config.password1)||(config.testPasswords??[]).includes(config.password1)) throw Error('payments_disabled');
 if(!/^[^\s@<>,;"\r\n]{1,64}@[^\s@<>,;"\r\n]{1,190}\.[A-Za-z]{2,24}$/.test(email)) throw Error('invalid_email');
 const invoice=String(snapshot.invoice_id),phase=snapshot.phase,product=snapshot.product_id;
 if(snapshot.merchant_login!==config.merchantLogin||snapshot.mode!=='live'||snapshot.status!=='pending'||!isInvoiceId(invoice)
  ||!['basic','premium','pack100','voice60'].includes(String(product))||!['initial','renewal'].includes(String(phase))
  ||!validAmount(snapshot.amount_kopecks)||!validAmount(snapshot.base_amount_kopecks)||typeof snapshot.add_voice!=='boolean'
  ||typeof snapshot.product_name!=='string'||typeof snapshot.receipt_json!=='string'||snapshot.receipt_json.length>4096) throw Error('invalid_order_snapshot');
 const isPlan=product==='basic'||product==='premium';
 if(snapshot.add_voice&&!isPlan) throw Error('invalid_order_snapshot');
 if(phase==='renewal'&&(!isPlan||snapshot.add_voice||!isInvoiceId(parentInvoice)||parentInvoice===invoice)) throw Error('invalid_parent_invoice');
 if(phase==='initial'&&(parentInvoice!==undefined||!Number.isFinite(Date.parse(String(snapshot.expires_at)))||Date.parse(String(snapshot.expires_at))<=now)) throw Error('expired_order');
 const voice=snapshot.voice_amount_kopecks;
 if((snapshot.add_voice&&!validAmount(voice))||(!snapshot.add_voice&&voice!==0)||snapshot.base_amount_kopecks+(voice as number)!==snapshot.amount_kopecks) throw Error('invalid_receipt_snapshot');
 const saved=JSON.parse(snapshot.receipt_json);
 if(!saved||Object.keys(saved).sort().join(',')!=='items,sno'||saved.sno!=='usn_income'||!Array.isArray(saved.items)||saved.items.length!==(snapshot.add_voice?2:1)) throw Error('invalid_receipt_snapshot');
 const items=saved.items.map((item:Record<string,unknown>,index:number)=>{
  const amount=index===0?snapshot.base_amount_kopecks:voice;
  if(!item||Object.keys(item).sort().join(',')!=='name,payment_method,payment_object,quantity,sum,tax'||item.quantity!==1||item.sum!==(amount as number)/100||item.payment_method!=='full_payment'||item.payment_object!=='service'||item.tax!=='none'||(index===0&&item.name!==snapshot.product_name)) throw Error('invalid_receipt_snapshot');
  return {name:item.name as string,amountKopecks:amount as number};
 });
 buildAccessReceipt(items,snapshot.amount_kopecks); // Validation only: never replace saved JSON bytes for signing.
 const amount=(snapshot.amount_kopecks/100).toFixed(2),receipt=encodeURIComponent(snapshot.receipt_json);
 const returnUrl=phase==='initial'&&config.returnOrigin?config.returnOrigin+'/':null;
 if(returnUrl&&!['https://staysee.ru/','https://app.stayseeai.online/'].includes(returnUrl))throw Error('invalid_return_origin');
 // Sign the same ReturnURL values the provider receives after POST decoding.
 // The browser applies transport encoding; encoding URLs only in the hash
 // causes error29. Receipt remains its explicitly encoded saved field.
 const destinations=returnUrl?`:${returnUrl}:GET:${returnUrl}:GET`:'';
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`${config.merchantLogin}:${amount}:${invoice}:${receipt}${destinations}:${config.password1}:Shp_mode=live:Shp_shop=${config.merchantLogin}`));
 const fields:Record<string,string>={MerchantLogin:config.merchantLogin,InvoiceID:invoice,OutSum:amount,Description:snapshot.product_name,
  Receipt:receipt,Email:email,Culture:'ru',Encoding:'utf-8',Shp_mode:'live',Shp_shop:config.merchantLogin,
  SignatureValue:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')};
 if(phase==='renewal') fields.PreviousInvoiceID=parentInvoice!;
 else {fields.ExpirationDate=new Date(String(snapshot.expires_at)).toISOString();if(isPlan)fields.Recurring='true';
  if(returnUrl)Object.assign(fields,{SuccessUrl2:returnUrl,SuccessUrl2Method:'GET',FailUrl2:returnUrl,FailUrl2Method:'GET'});
 }
 return {action:phase==='renewal'?'https://auth.robokassa.ru/Merchant/Recurring':'https://auth.robokassa.ru/Merchant/Index.aspx',method:'POST',fields};
}
