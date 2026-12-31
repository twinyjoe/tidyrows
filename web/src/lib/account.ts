export const MIN_PASSWORD_LENGTH = 8;

export const PROVIDER_NAMES = { google: "Google", github: "GitHub" } as const;
export type LoginProvider = keyof typeof PROVIDER_NAMES;

/** Turns Better Auth's error into words that say what to do next. */
export function accountErrorText(error: { code?: string; status?: number }) {
  if (error.status === 429) {
    return "Too many tries. Wait a minute, then try again.";
  }
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      // It must not say which one is wrong, or strangers could test addresses.
      return "The email or password is wrong.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "This email already has an account. Log in instead.";
    case "INVALID_EMAIL":
      return "Enter a full email address, such as ana@example.com.";
    case "PASSWORD_TOO_SHORT":
      return `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`;
    case "PASSWORD_TOO_LONG":
      return "Use at most 128 characters for the password.";
    default:
      return "That did not work. Wait a moment, then try again.";
  }
}

/** The same for a Google or GitHub login that came back with "?error=". */
export function providerErrorText(code: string, emailLogin: boolean) {
  switch (code) {
    case "access_denied":
      return "The login was cancelled.";
    case "account_not_linked":
      // Never joined by itself: whoever made the first account may not own the
      // address, because emails are not confirmed.
      return "This email already has an account. Log in the way you did when you created it.";
    case "email_not_found":
      return `No email address was shared, so an account cannot be created. ${
        emailLogin
          ? "Sign up with an email and password instead."
          : "Try the other button instead."
      }`;
    default:
      return "That login did not work. Try again.";
  }
}
