import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: emailOtpVerified, error: emailOtpError } = await supabase.rpc("is_email_otp_session_verified");
  if (emailOtpError || !emailOtpVerified) return NextResponse.json({ error: "Verify your email with the six-digit OTP before continuing." }, { status: 403 });

  const { data: securityProfile, error: securityProfileError } = await supabase
    .from("profiles")
    .select("password_configured_at")
    .eq("id", user.id)
    .maybeSingle();
  if (securityProfileError || !securityProfile?.password_configured_at) {
    return NextResponse.json({ error: "Set your SubnetLab password before continuing." }, { status: 403 });
  }

  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid profile" }, { status: 400 });
  }

  const value = body as Record<string, unknown>;
  const update: Record<string, unknown> = {};

  if ("username" in value) {
    if (typeof value.username !== "string") return NextResponse.json({ error: "Enter a valid username." }, { status: 400 });
    const username = value.username.trim().toLowerCase();
    if (username && !/^[a-z0-9_]{3,32}$/.test(username)) {
      return NextResponse.json({ error: "Username must be 3–32 characters using letters, numbers, or underscores." }, { status: 400 });
    }
    update.username = username || null;
  }

  if ("displayName" in value) {
    if (typeof value.displayName !== "string" || value.displayName.trim().length > 60) {
      return NextResponse.json({ error: "Display name must be 60 characters or fewer." }, { status: 400 });
    }
    update.display_name = value.displayName.trim() || null;
  }

  if ("bio" in value) {
    if (typeof value.bio !== "string" || value.bio.trim().length > 160) {
      return NextResponse.json({ error: "Study focus must be 160 characters or fewer." }, { status: 400 });
    }
    update.bio = value.bio.trim() || null;
  }

  if ("avatarUrl" in value) {
    if (value.avatarUrl === null) {
      update.avatar_url = null;
    } else if (typeof value.avatarUrl === "string" && value.avatarUrl.length <= 2048) {
      const expectedBase = new URL(supabase.storage.from("avatars").getPublicUrl(`${user.id}/`).data.publicUrl);
      let candidate: URL;
      try { candidate = new URL(value.avatarUrl); }
      catch { return NextResponse.json({ error: "Invalid profile image URL." }, { status: 400 }); }
      const expectedPath = expectedBase.pathname.endsWith("/") ? expectedBase.pathname : expectedBase.pathname + "/";
      if (candidate.origin !== expectedBase.origin || !candidate.pathname.startsWith(expectedPath)) {
        return NextResponse.json({ error: "Choose a profile image stored in your own avatar folder." }, { status: 400 });
      }
      update.avatar_url = candidate.toString();
    } else {
      return NextResponse.json({ error: "Invalid profile image URL." }, { status: 400 });
    }
  }

  if (!Object.keys(update).length) {
    return NextResponse.json({ error: "No supported profile changes supplied." }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq("id", user.id)
    .select("username,display_name,bio,avatar_url")
    .single();

  if (error) {
    if (error.code === "23505") return NextResponse.json({ error: "That username is already taken." }, { status: 409 });
    if (error.code === "PGRST116") return NextResponse.json({ error: "Your profile could not be found. Please sign out and sign in again." }, { status: 404 });
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ profile: data });
}
