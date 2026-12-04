export type ReferralSharePort = {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
};
export type ReferralShareResult = 'shared' | 'cancelled' | 'unsupported' | 'failed';

export function buildReferralInvitation(code: string) {
  if (typeof code !== 'string' || !/^[a-f0-9]{32}$/.test(code)) throw Error('invalid_referral_code');
  const url = 'https://app.stayseeai.online/?ref=' + code;
  const text = 'Приглашаю тебя попробовать Стэйси. Здесь можно поговорить о том, что волнует, и разобраться в своих мыслях и чувствах. По моей ссылке у тебя будет скидка 5% на первую покупку.';
  return { title: 'Стэйси', text, url, clipboardText: text + '\n\n' + url };
}

/** Called directly from a click: no asynchronous work before invoking the native menu. */
export async function shareReferralInvitation(code: string, port: ReferralSharePort): Promise<ReferralShareResult> {
  const { title, text, url } = buildReferralInvitation(code);
  const data = { title, text, url };
  if (typeof port.share !== 'function') return 'unsupported';
  try {
    if (port.canShare && !port.canShare(data)) return 'unsupported';
  } catch { return 'unsupported'; }
  try {
    await port.share(data);
    return 'shared';
  } catch (error) {
    return error && typeof error === 'object' && 'name' in error && error.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}
