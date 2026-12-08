# Username-only league account recovery (draft)

This branch adds the account-holder side of issue #140. The feature is **disabled by default**. Do not enable it on the live website yet.

The login dialog's Forgot Password screen accepts a Supabase-issued, one-time recovery code for the user's existing synthetic account address. The browser verifies the code with Supabase Auth in a separate nonpersistent session, and only the verified account holder can choose a new password. No new account is created, no Auth tables are modified directly, and no privileged keys are used.

## Deployment gates

- The project owner must establish a verified recovery-administrator process separate from shared GM and commissioner codes. Configure an owner-controlled issuer with short expiry, issuance/redeem throttling, private delivery, single use, and auditability. No issuer or privileged endpoint is included in this draft.
- Confirm the supported Supabase recovery code type, token lifetime, session revocation semantics, and site authentication settings in staging. Never send a recovery code to someone solely because they know a username.
- Verify valid and invalid code, wrong username, expiry, replay, mismatched password, throttling, concurrent requests, successful password change, and previous-session revocation using dedicated staging accounts. Verify unchanged account UUID and linked team, statistics and history.
- Verify existing sign-in, signup, remember-me, GM codes, commissioner codes, and mobile modal behavior. Run npm ci, npm run test:access, npm run build and npm run test:season.
- Only after security review and staging tests pass, set VITE_LEAGUE_RECOVERY_ENABLED=true in the approved build environment.

References: https://supabase.com/docs/reference/javascript/auth-verifyotp and https://supabase.com/docs/reference/javascript/auth-updateuser.

No live accounts were reset and no production deployment has been made by this branch.
