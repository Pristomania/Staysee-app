# Recovery request confirmation

Approved in conversation: successful recovery requests replace the form with “Проверьте почту”, a neutral account-existence-safe explanation, back-to-login, and retry after 60 seconds. Captcha must be absent until the user explicitly returns to the form. Failure retains the form and requests a fresh token. Existing theme, redirect and backend validation stay intact.

Approach: conditional confirmation within PasswordRecoveryScreen; a separate route is unnecessary for this transient state. Use an absolute deadline so background-tab timer throttling does not prolong the wait. The cooldown is UX only; server protections remain authoritative.
