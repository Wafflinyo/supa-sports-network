# Username-only league account recovery (draft)

The proposed implementation for issue #140 adds a commissioner recovery-code issuer and an account-holder recovery screen. Both server and website are disabled by default. It does not change existing accounts or passwords until an authorized administrator explicitly issues a code and the account holder redeems it.

## Flow
1. The designated recovery administrator signs in and activates their commissioner session, privately verifies the GM's identity, and completes a fresh authenticator-app challenge.
2. The Edge Function independently verifies the user's Auth identity and signed MFA claims, checks the live commissioner session, checks the owner-managed administrator and target allowlists, and applies existing database-backed throttles. It uses native Supabase Auth recovery generation, not a direct password update.
3. The administrator shares the one-time code privately with the verified account holder. The holder enters the username, code, and matching new password in Forgot Password. Auth verifies and consumes the recovery proof; the client changes only the verified account's password and requests global session revocation.
4. The holder signs in normally again with their existing GM access code. Account UUID, team ownership and records are not modified by this feature.

## Owner configuration and deployment gates
- Review the implementation and configure a dedicated test project first. Never test using existing production GM accounts.
- Before enabling, designate recovery administrator UUIDs and nonprivileged eligible GM account UUIDs independently of shared commissioner codes. Ensure administrators already have a verified TOTP factor enrolled through an owner-approved process; enrollment is not provided by this draft. Exclude privileged accounts from the target list.
- Set server-only environment variables LEAGUE_RECOVERY_ADMIN_IDS and LEAGUE_RECOVERY_ELIGIBLE_IDS (comma-separated UUIDs), and LEAGUE_RECOVERY_ORIGIN (exact HTTPS origin, no path or trailing slash). Empty or malformed lists deny access. Do not put these in Vite configuration.
- Confirm the native Auth recovery OTP lifetime is at most 15 minutes (the throttle allows one issuance per target per 15-minute window). Validate that this setting is appropriate for all other authentication flows before changing it. Confirm native single-use, invalidation, rate limiting and session revocation behavior in staging. The endpoint logs only actor/target UUID and issuance event; keep audit logs access-restricted.
- Deploy the reviewed function to staging with its JWT verification settings and server-side configuration. Only after owner approval set LEAGUE_RECOVERY_ENABLED=true there. Enable VITE_LEAGUE_RECOVERY_ENABLED=true in the staging build, never expose server secrets in the frontend.
- Test fresh MFA, shared commissioner code denial, unapproved account denial, valid/wrong/expired/replayed recovery proof, concurrency, throttles, failed operations, password match, revoked sessions and unchanged UUID/team/roster/history. Verify existing sign-in, signup, remember-me, GM codes, commissioner codes, and mobile layout. Verify the MFA upgrade preserves the active commissioner session. Test normal signup/login after any Auth configuration change.
- Run npm ci, npm run test:recovery, npm run test:access, npm run build, and npm run test:season. The six pure authorization tests passed against exact committed sources. Full integration/build/staging tests are outstanding.
- After successful staging verification and explicit project-owner configuration, repeat reviewed configuration in production. No live endpoint, account change, feature flag or production deployment is made by this pull request.

References: https://supabase.com/docs/reference/javascript/auth-admin-generatelink ; https://supabase.com/docs/reference/javascript/auth-verifyotp ; https://supabase.com/docs/reference/javascript/auth-updateuser ; https://supabase.com/docs/guides/auth/auth-mfa/totp.
