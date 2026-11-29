-- A Supabase-verified email OTP is itself proof of email ownership.
-- This includes the initial signup confirmation OTP, whose JWT AMR is "otp".
-- Password-only sessions still require a separate email OTP challenge.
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
        where a->>'method' in ('email/signup', 'otp')
      )
    );
$function$;

revoke all on function public.is_email_otp_session_verified() from public, anon;
grant execute on function public.is_email_otp_session_verified() to authenticated;
