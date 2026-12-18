import { isOrganizerSignupEnabled } from "@/lib/request-auth";
import { SignupForm } from "./signup-form";

export default function SignupPage() {
  const allowOrganizerSignup = isOrganizerSignupEnabled();

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-12 dark:bg-black">
      <SignupForm allowOrganizerSignup={allowOrganizerSignup} />
    </main>
  );
}
