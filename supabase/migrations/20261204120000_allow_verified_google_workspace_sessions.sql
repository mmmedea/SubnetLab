-- Allow provider-verified Google OAuth sessions to access workspace data
-- without a local password or a redundant email OTP. Email/password sessions
-- remain gated by the existing password + email OTP verification rules.

create or replace function public.is_email_otp_session_verified()
returns boolean
language sql
stable
set search_path to ''
as $function$
  select
    (
      coalesce((select auth.jwt() -> 'app_metadata' ->> 'provider'), '') = 'google'
      or coalesce((select auth.jwt() -> 'app_metadata' -> 'providers'), '[]'::jsonb) ? 'google'
    )
    or exists (
      select 1
      from public.email_otp_verified_sessions s
      where s.user_id = (select auth.uid())
        and s.session_id = nullif((select auth.jwt() ->> 'session_id'), '')::uuid
        and s.expires_at > now()
    )
    or (
      exists (
        select 1
        from public.profiles p
        where p.id = (select auth.uid())
          and p.password_configured_at is not null
      )
      and exists (
        select 1
        from jsonb_array_elements(coalesce((select auth.jwt() -> 'amr'), '[]'::jsonb)) a
        where a ->> 'method' in ('email/signup', 'otp')
      )
    );
$function$;

-- Keep row ownership checks and the verified-session check. The function above
-- handles the provider-verified Google exception; email OTP challenge policies
-- intentionally remain password-session-only.
alter policy "allocations owner" on public.allocations
using ((select auth.uid()) = user_id and (select public.is_email_otp_session_verified()))
with check ((select auth.uid()) = user_id and (select public.is_email_otp_session_verified()));

alter policy "assignments owner" on public.ip_assignments
using ((select auth.uid()) = user_id and (select public.is_email_otp_session_verified()))
with check ((select auth.uid()) = user_id and (select public.is_email_otp_session_verified()));

alter policy "network plans owner" on public.network_plans
using ((select auth.uid()) = user_id and (select public.is_email_otp_session_verified()))
with check ((select auth.uid()) = user_id and (select public.is_email_otp_session_verified()));

alter policy "attempts owner" on public.practice_attempts
using ((select auth.uid()) = user_id and (select public.is_email_otp_session_verified()))
with check ((select auth.uid()) = user_id and (select public.is_email_otp_session_verified()));

alter policy "audit owner insert" on public.auth_audit_log
with check ((select auth.uid()) = user_id and (select public.is_email_otp_session_verified()));

alter policy "audit owner read" on public.auth_audit_log
using ((select auth.uid()) = user_id and (select public.is_email_otp_session_verified()));
