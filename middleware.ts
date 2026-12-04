import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getSupabaseConfig } from "@/utils/supabase/config";

const protectedRoutes = ["/dashboard", "/planner", "/ipam", "/practice", "/progress", "/settings"];

function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/dashboard";
  const path = value.split("?")[0];
  return protectedRoutes.some((route) => path === route || path.startsWith(route + "/")) ? value : "/dashboard";
}

export async function middleware(req: NextRequest) {
  let response = NextResponse.next({ request: req });
  const path = req.nextUrl.pathname;
  const isProtected = protectedRoutes.some((route) => path === route || path.startsWith(route + "/"));
  const isAuth = path === "/" || ["/login", "/signup"].includes(path);

  try {
    const { url, key } = getSupabaseConfig();
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll(values) {
          values.forEach(({ name, value }) => req.cookies.set(name, value));
          response = NextResponse.next({ request: req });
          values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    });

    // Validate the session with Supabase. Never trust the cookie payload alone.
    const { data: { user }, error } = await supabase.auth.getUser();
    // Google OAuth verifies identity and email with the provider. Do not route
    // verified Google sessions through the local-password/email-OTP gates:
    // begin_email_otp_challenge intentionally requires a password AMR.
    const linkedProviders = Array.isArray(user?.app_metadata?.providers)
      ? user.app_metadata.providers
      : [];
    const isGoogleUser = Boolean(
      user &&
      (user.app_metadata?.provider === "google" || linkedProviders.includes("google")) &&
      user.email_confirmed_at
    );
    if (isProtected && (error || !user)) {
      const target = new URL("/login", req.url);
      target.searchParams.set("next", path + req.nextUrl.search);
      const redirect = NextResponse.redirect(target);
      response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
      redirect.headers.set("Cache-Control", "private, no-store");
      return redirect;
    }
    if (isProtected && user && !isGoogleUser) {
      const { data: securityProfile, error: securityProfileError } = await supabase
        .from("profiles")
        .select("password_configured_at")
        .eq("id", user.id)
        .maybeSingle();
      if (securityProfileError || !securityProfile?.password_configured_at) {
        const target = new URL("/google-password", req.url);
        target.searchParams.set("next", path + req.nextUrl.search);
        const redirect = NextResponse.redirect(target);
        response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
        redirect.headers.set("Cache-Control", "private, no-store");
        return redirect;
      }
    }
    if (isProtected && user && !isGoogleUser) {
      const { data: emailOtpVerified, error: emailOtpError } = await supabase.rpc("is_email_otp_session_verified");
      if (emailOtpError || !emailOtpVerified) {
        const target = new URL("/verify-email", req.url);
        target.searchParams.set("next", path + req.nextUrl.search);
        const redirect = NextResponse.redirect(target);
        response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
        redirect.headers.set("Cache-Control", "private, no-store");
        return redirect;
      }
    }
    if (isAuth && user) {
      const destination = path === "/" ? "/dashboard" : safeNext(req.nextUrl.searchParams.get("next"));
      const redirect = NextResponse.redirect(new URL(destination, req.url));
      response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
      redirect.headers.set("Cache-Control", "private, no-store");
      return redirect;
    }
    if (isProtected) response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    if (isProtected) return NextResponse.redirect(new URL("/login?error=auth_unavailable", req.url));
    return response;
  }
}

export const config = {
  matcher: ["/", "/dashboard/:path*", "/planner/:path*", "/ipam/:path*", "/practice/:path*", "/progress/:path*", "/settings/:path*", "/login", "/signup"],
};
