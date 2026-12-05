# Renewal recipient and compact recovery actions

Approved: Настя requested fixing the ordinary-renewal blocker and placing recovery actions compactly on one row. Earlier instruction permits finishing preparation autonomously; no new charges are authorised.

## Approaches
Do not broaden auth.users RLS or add BYPASSRLS. Use a worker-only SECURITY DEFINER function returning one email by subscription ID, only for a due active/auto subscription backed by an applied initial payment and the matching purchased entitlement. Existing preparation/authorization still own price, cancellation and exactly-once safety. A general email lookup or blanket SELECT would expose unrelated accounts and is rejected.

## Scope
Keep auth column permissions and leased-mail policy unchanged. No passwords, conversation data, prices, dates, auto-renew flags, bank requests or registration changes. Preserve closed promo behaviour. Android return routing belongs to Claude, outside scope.

Recovery buttons retain full labels, equal columns, same height, compact padding, at least 44 CSS px touch height. Test 360/390/1280 widths, all themes and enlarged font without overflow or overlap. Checking-only states must not gain a pay action.

Final clarification from Настя supersedes the interim gold request: keep the selected theme palette (theme.btnText). Deep is gold, Mist grey-blue, Light dark text. She mistook the Mist preview for her own theme. Do not impose gold on other themes; change only geometry.
