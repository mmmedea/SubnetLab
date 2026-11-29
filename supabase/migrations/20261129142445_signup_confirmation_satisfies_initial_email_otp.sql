-- Treat a confirmed email signup as the initial email factor for that new session.
-- Subsequent password sign-ins still require a fresh email OTP challenge.
create or replace function public.is_email_otp_session_verified()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$
  select
    exists (
      select 1
      from public.email_otp_verified_sessions s
      where s.user_id = (select auth.uid())
        and s.session_id = nullif((select auth.jwt()->>'session_id'), '')::uuid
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
        from jsonb_array_elements(coalesce((select auth.jwt()->'amr'), '[]'::jsonb)) a
        where a->>'method' = 'email/signup'
      )
    );
$function$;

revoke all on function public.is_email_otp_session_verified() from public, anon;
grant execute on function public.is_email_otp_session_verified() to authenticated;
