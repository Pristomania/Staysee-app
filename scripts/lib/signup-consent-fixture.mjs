import {readFileSync} from 'node:fs';
// Test-only body, generated proofs with a fresh object per request. No real user.
export const signupConsentData=()=>({consents:JSON.parse(readFileSync(new URL('../../deploy/smartcaptcha/signupConsentPolicy.json',import.meta.url),'utf8'))});
