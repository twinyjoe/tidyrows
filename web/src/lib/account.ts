export const MIN_PASSWORD_LENGTH = 8;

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
