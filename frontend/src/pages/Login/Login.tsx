import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Building2, UserRound } from "lucide-react";
import { BrandLockup } from "@/components/BrandLockup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import type { AuthIdentifyRes } from "@/model/auth";
import { useCustomerSession } from "@/pages/Login/customer-session";
import { normalizePhone } from "@/pages/Login/phone";
import { authService } from "@/services/auth.service";
import { AppVersionLabel } from "@/components/AppVersionLabel";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher";
import { useT } from "@/i18n/LanguageContext";
import { normalizeWorkspaceRole, workspaceHomePath } from "@/session";
import { persistTenantOrg, useTenant } from "@/tenant";
import { apiErrorMessage } from "@/utils/api-error";
import { cleanEmail, cleanIdentifier, cleanOtp, cleanPassword } from "@/utils/credentials";
import type { UserLoginRes } from "@/model/users";

type Step = "identify" | "org-password" | "org-change-password" | "customer-password" | "customer-setup";

function workspaceLoginEmail(profile: AuthIdentifyRes | null, identifier: string): string {
  const fromProfile = cleanEmail(profile?.email || "");
  if (fromProfile) return fromProfile;
  const raw = cleanIdentifier(identifier);
  return raw.includes("@") ? cleanEmail(raw) : "";
}

function workspaceLoginPhone(profile: AuthIdentifyRes | null, identifier: string): string {
  const fromProfile = profile?.phone ? normalizePhone(profile.phone) : "";
  if (fromProfile) return fromProfile;
  const raw = cleanIdentifier(identifier);
  return raw.includes("@") ? "" : normalizePhone(raw);
}

export function LoginPage() {
  const { signIn } = useAuth();
  const { setOrgId } = useTenant();
  const { signIn: signInCustomer } = useCustomerSession();
  const navigate = useNavigate();
  const t = useT();

  const [step, setStep] = useState<Step>("identify");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [name, setName] = useState("");
  const [profile, setProfile] = useState<AuthIdentifyRes | null>(null);
  const [otpHint, setOtpHint] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleIdentify(e: React.FormEvent) {
    e.preventDefault();
    const raw = cleanIdentifier(identifier);
    if (!raw) return void toast.error("Enter your mobile number or business email");

    setBusy(true);
    try {
      const res = await authService.identify({ identifier: raw });
      if (!res) {
        toast.error("Could not look up this account");
        return;
      }
      setProfile(res);

      if (res?.accountType === "organization") {
        if (!res.hasPassword) {
          toast.error("This workspace account has no password yet. Contact your admin.");
          return;
        }
        setStep("org-password");
        return;
      }

      if (res?.accountType === "customer") {
        setName(res.name || "");
        if (res.hasPassword) {
          setStep("customer-password");
        } else {
          await sendOtp(res.phone || normalizePhone(raw));
          setStep("customer-setup");
        }
        return;
      }

      setName("");
      await sendOtp(normalizePhone(raw));
      setStep("customer-setup");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not look up this number"));
    } finally {
      setBusy(false);
    }
  }

  function forgotPasswordHref() {
    const raw = cleanIdentifier(identifier) || cleanEmail(profile?.email || "") || profile?.phone || "";
    return raw ? `/forgot-password?identifier=${encodeURIComponent(raw)}` : "/forgot-password";
  }

  async function sendOtp(phone: string) {
    const res = await authService.sendOtp({
      identifier: cleanIdentifier(identifier) || phone,
      phone,
      email: cleanEmail(profile?.email || ""),
    });
    setOtpHint(res.hint || "Check your email for the verification code.");
    toast.success("Verification code sent", {
      description: res.maskedEmail || res.maskedPhone || maskHint(phone),
    });
  }

  function maskHint(phone: string) {
    const n = normalizePhone(phone);
    return n.length >= 4 ? `******${n.slice(-4)}` : phone;
  }

  async function loginOrganization(e: React.FormEvent) {
    e.preventDefault();
    const email = workspaceLoginEmail(profile, identifier);
    const phone = workspaceLoginPhone(profile, identifier);
    const pwd = cleanPassword(password);
    if (!email && !phone) return void toast.error("Could not resolve this workspace account. Try your business email.");
    if (pwd.length < 4) return void toast.error("Enter your password");

    setBusy(true);
    try {
      const res = await authService.loginOrganization({ email, phone, password: pwd });
      if (res.mustChangePassword) {
        setStep("org-change-password");
        setConfirmPassword("");
        toast.message("Create a new password to continue");
        setBusy(false);
        return;
      }
      finishOrgSession(res);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Invalid email or password"));
      setBusy(false);
    }
  }

  async function changeOrgPassword(e: React.FormEvent) {
    e.preventDefault();
    const email = workspaceLoginEmail(profile, identifier);
    const currentPwd = cleanPassword(password);
    const newPwd = cleanPassword(confirmPassword);
    if (!email) return void toast.error("Missing workspace email");
    if (newPwd.length < 6) return void toast.error("New password must be at least 6 characters");
    if (newPwd === currentPwd) return void toast.error("Choose a different password from the one you were given");

    setBusy(true);
    try {
      const res = await authService.changePassword({
        email,
        currentPassword: currentPwd,
        newPassword: newPwd,
      });
      finishOrgSession(res);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not change password"));
      setBusy(false);
    }
  }

  function finishOrgSession(res: UserLoginRes) {
    const apiRole = normalizeWorkspaceRole(res.role);
    const isSuperAdmin = apiRole === "SUPER_ADMIN";
    const orgId = Number(res.orgId || res.organizationId) || 0;
    const orgName = String(res.organizationName ?? "").trim();
    signIn(res.email, apiRole, {
      id: res.userId,
      name: res.name,
      phone: profile?.phone,
      orgId: isSuperAdmin ? null : orgId || null,
      locationId: res.locationId,
      language: res.language,
      roleName: isSuperAdmin ? "Super Admin" : res.roleName || undefined,
      viewPaths: isSuperAdmin ? "all" : res.viewPaths,
      editPaths: isSuperAdmin ? "all" : res.editPaths,
    });
    if (!isSuperAdmin && orgId > 0) {
      persistTenantOrg(orgId, orgName || undefined);
      setOrgId(orgId, orgName || undefined);
    }
    toast.success(`Signed in as ${res.name}`, {
      description: isSuperAdmin ? "Super Admin · platform" : orgName || undefined,
    });
    navigate({ to: workspaceHomePath(apiRole, isSuperAdmin ? "all" : res.viewPaths) as "/dashboard" });
  }

  async function loginCustomer(e: React.FormEvent) {
    e.preventDefault();
    const phone = profile?.phone || normalizePhone(cleanIdentifier(identifier));
    const pwd = cleanPassword(password);
    if (pwd.length < 4) return void toast.error("Enter your password");

    setBusy(true);
    try {
      const res = await authService.loginCustomer({ phone, password: pwd });
      finishCustomerSession(res.name, phone, res.userId);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Invalid mobile or password"));
    } finally {
      setBusy(false);
    }
  }

  async function setupCustomerPassword(e: React.FormEvent) {
    e.preventDefault();
    const phone = profile?.phone || normalizePhone(cleanIdentifier(identifier));
    const code = cleanOtp(otp);
    const pwd = cleanPassword(password);
    const confirmPwd = cleanPassword(confirmPassword);
    if (code.length < 6) return void toast.error("Enter the 6-digit code");
    if (pwd.length < 6) return void toast.error("Password must be at least 6 characters");
    if (pwd !== confirmPwd) return void toast.error("Passwords do not match");
    const displayName = name.trim() || profile?.name?.trim() || "Customer";

    setBusy(true);
    try {
      const res = await authService.setupCustomerPassword({
        phone,
        otp: code,
        password: pwd,
        name: displayName,
      });
      finishCustomerSession(res.name || displayName, phone, res.userId);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not verify and create password"));
    } finally {
      setBusy(false);
    }
  }

  function finishCustomerSession(displayName: string, phone: string, userId?: number) {
    signInCustomer(displayName, phone, userId);
    toast.success(`Welcome, ${displayName}`);
    navigate({ to: "/nearby" });
  }

  function goBack() {
    setStep("identify");
    setPassword("");
    setConfirmPassword("");
    setOtp("");
  }

  const isOrg = step === "org-password";
  const isOrgChange = step === "org-change-password";
  const isCustomerPassword = step === "customer-password";
  const isCustomerSetup = step === "customer-setup";

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-3 py-8 sm:px-4 sm:py-12">
      <div className="w-full max-w-lg">
        <div className="mb-4 flex justify-end">
          <LanguageSwitcher compact />
        </div>
        <BrandLockup className="mb-8 justify-center" />

        <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
          {step === "identify" ? (
            <>
              <h1 className="font-display text-2xl tracking-tight">{t("Sign in")}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Enter your mobile number. We&apos;ll detect whether you&apos;re a salon team member or a customer.
              </p>
              <form className="mt-6 space-y-4" onSubmit={handleIdentify}>
                <div className="space-y-1.5">
                  <Label htmlFor="login-id" className="text-xs tracking-wide text-muted-foreground uppercase">
                    Mobile number or business email
                  </Label>
                  <Input
                    id="login-id"
                    value={identifier}
                    onChange={(e) => setIdentifier(cleanIdentifier(e.target.value))}
                    placeholder="98765 43210 or you@salon.com"
                    autoComplete="username"
                    inputMode="email"
                  />
                </div>
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? t("Saving…") : t("Continue")}
                </Button>
                <Button type="button" variant="ghost" className="w-full" disabled={busy} asChild>
                  <a href={forgotPasswordHref()}>Forgot password?</a>
                </Button>
              </form>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={goBack}
                className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="size-4" />
                Change number
              </button>

              {isOrg && (
                <>
                  <h1 className="font-display text-2xl tracking-tight">Enter password</h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Sign in to your salon workspace
                    {profile?.maskedPhone ? ` · ${profile.maskedPhone}` : ""}
                  </p>
                  <form className="mt-6 space-y-4" onSubmit={loginOrganization}>
                    <div className="space-y-1.5">
                      <Label htmlFor="org-password">Password</Label>
                      <PasswordInput
                        id="org-password"
                        value={password}
                        onChange={(e) => setPassword(cleanPassword(e.target.value))}
                        autoComplete="current-password"
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={busy}>
                      {busy ? "Signing in…" : "Sign in to workspace"}
                    </Button>
                    <Button type="button" variant="ghost" className="w-full" disabled={busy} asChild>
                      <a href={forgotPasswordHref()}>Forgot password?</a>
                    </Button>
                  </form>
                </>
              )}

              {isOrgChange && (
                <>
                  <h1 className="font-display text-2xl tracking-tight">Choose your password</h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Replace the password your admin set. You will use this one next time.
                  </p>
                  <form className="mt-6 space-y-4" onSubmit={changeOrgPassword}>
                    <div className="space-y-1.5">
                      <Label htmlFor="org-new-password">New password</Label>
                      <PasswordInput
                        id="org-new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(cleanPassword(e.target.value))}
                        autoComplete="new-password"
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={busy}>
                      {busy ? "Saving…" : "Save password & continue"}
                    </Button>
                  </form>
                </>
              )}

              {isCustomerPassword && (
                <>
                  <div className="mb-4 flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-3">
                    <UserRound className="mt-0.5 size-5 shrink-0 text-primary" />
                    <div>
                      <p className="font-medium">Customer account</p>
                      <p className="text-sm text-muted-foreground">
                        {profile?.name} · {profile?.maskedPhone || maskHint(profile?.phone || identifier)}
                      </p>
                    </div>
                  </div>
                  <h1 className="font-display text-2xl tracking-tight">Enter password</h1>
                  <form className="mt-6 space-y-4" onSubmit={loginCustomer}>
                    <div className="space-y-1.5">
                      <Label htmlFor="customer-password">Password</Label>
                      <PasswordInput
                        id="customer-password"
                        value={password}
                        onChange={(e) => setPassword(cleanPassword(e.target.value))}
                        autoComplete="current-password"
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={busy}>
                      {busy ? "Signing in…" : "Sign in"}
                    </Button>
                    <Button type="button" variant="ghost" className="w-full" disabled={busy} asChild>
                      <a href={forgotPasswordHref()}>Forgot password?</a>
                    </Button>
                  </form>
                </>
              )}

              {isCustomerSetup && (
                <>
                  <div className="mb-4 flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-3">
                    <UserRound className="mt-0.5 size-5 shrink-0 text-primary" />
                    <div>
                      <p className="font-medium">
                        {profile?.accountType === "unknown" ? "Create your account" : "Set up your password"}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {profile?.name ? `${profile.name} · ` : ""}
                        {profile?.maskedPhone || maskHint(profile?.phone || identifier)}
                      </p>
                    </div>
                  </div>
                  <h1 className="font-display text-2xl tracking-tight">Verify &amp; create password</h1>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {otpHint || "We sent a verification code."}
                  </p>
                  <form className="mt-6 space-y-4" onSubmit={setupCustomerPassword}>
                    {!profile?.name && (
                      <div className="space-y-1.5">
                        <Label htmlFor="setup-name">Your name</Label>
                        <Input
                          id="setup-name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Full name"
                        />
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <Label htmlFor="setup-otp">Verification code</Label>
                      <Input
                        id="setup-otp"
                        value={otp}
                        onChange={(e) => setOtp(cleanOtp(e.target.value))}
                        placeholder="123456"
                        inputMode="numeric"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="setup-password">New password</Label>
                      <PasswordInput
                        id="setup-password"
                        value={password}
                        onChange={(e) => setPassword(cleanPassword(e.target.value))}
                        autoComplete="new-password"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="setup-confirm">Confirm password</Label>
                      <PasswordInput
                        id="setup-confirm"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(cleanPassword(e.target.value))}
                        autoComplete="new-password"
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={busy}>
                      {busy ? "Saving…" : "Create password & sign in"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={busy}
                      onClick={async () => {
                        const phone = profile?.phone || normalizePhone(identifier);
                        setBusy(true);
                        try {
                          await sendOtp(phone);
                        } catch (err) {
                          toast.error(apiErrorMessage(err, "Could not resend code"));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Resend code
                    </Button>
                  </form>
                </>
              )}
            </>
          )}

          <p className="mt-6 text-center text-sm text-muted-foreground">
            New salon business?{" "}
            <Link to="/register" className="text-primary hover:underline">
              Register your organisation
            </Link>
          </p>
          <p className="mt-3 text-center text-xs text-muted-foreground">
            <Link to="/privacy" className="hover:text-foreground hover:underline">
              Privacy Policy
            </Link>
            <span className="mx-2">·</span>
            <Link to="/child-safety" className="hover:text-foreground hover:underline">
              Child safety
            </Link>
          </p>
          <AppVersionLabel className="mt-3 text-center" />
        </div>
      </div>
    </div>
  );
}
